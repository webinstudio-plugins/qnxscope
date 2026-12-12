#!/usr/bin/env node
/** QNXScope v2.0 host CLI. No npm runtime dependencies or target tools required. */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { generateToolchainBundle, summarize, fixSummary } from '../core/index.js';
import { resultsOf, scoreOf } from '../core/fixer.js';
import { formatReport } from '../core/reporters.js';
import { loadPlans, writePlans } from './files.mjs';

const usage = `QNXScope 8.0 · v2.0.0 · deterministic host tools

  qnxscope audit <directory|file>           Scan supported files recursively
  qnxscope migrate <file.build> [--write <out>]  Preview or export an mkifs migration
  qnxscope secpol <file.secpol>             Inspect policy grants and compile command
  qnxscope trace <file.csv|trace|txt>       Profile scheduling and IPC
  qnxscope port <file.c|cpp|h|mk>           Report QNX 7.1 → 8.0 porting issues
  qnxscope fix <target> [--dry-run | --write | --restore] [--json]
  qnxscope toolchain [--arch aarch64le|x86_64] [--name <project>] [--out <dir>] [--json]

Analysis commands support --format text|json|sarif|junit|markdown, --json and --fail-on-critical.
fix defaults to a preview. Redirect stdout for an apply-ready patch. Scores go to stderr.
--write creates *.qnxscope.bak files. --restore refuses to replace subsequent edits.
Exit codes: 0 success, 1 input/usage error, 2 blocked by --fail-on-critical.`;

const kinds = { audit: null, migrate: 'buildfile', secpol: 'secpol', trace: 'trace', port: 'source' };
const keys = { buildfile: 'buildReport', secpol: 'secpolReport', trace: 'traceReport', source: 'portReport' };
const labels = { buildfile: 'mkifs Buildfile', secpol: 'Security Policy', trace: 'SAT RTOS Trace', source: 'C/C++ Porting' };
const string = { type: 'string' }, bool = { type: 'boolean' };

function projectJSON(target, plans) {
  const name = path.basename(path.resolve(target));
  const reports = Object.fromEntries(Object.values(keys).map(key => [key, null]));
  const files = [];
  for (const { kind, filename, before: report } of plans) {
    reports[keys[kind]] ??= report;
    files.push({ filename, kind, score: scoreOf(report), grade: report.grade, findings: resultsOf(report) });
  }
  const meta = reports.buildReport?.metadata;
  const toolchain = generateToolchainBundle({
    arch: meta?.architecture.includes('x86') ? 'x86_64' : 'aarch64le',
    projectName: name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'qnx8_app',
    instrumented: meta?.isInstrumentedKernel ?? true,
  });
  return { name, ...summarize(plans), ...reports, files, toolchain };
}

function printAnalysis(plans, command) {
  const { overallScore, verdict, totals } = summarize(plans);
  console.log(`QNXScope 8.0 · ${command} · ${plans.length} file(s)`);
  console.log(`Verdict: ${verdict}  |  Overall Score: ${overallScore}/100  |  Critical: ${totals.critical}  |  High: ${totals.high}`);
  for (const { kind, filename, before: r, diff } of plans) {
    console.log(`\n${labels[kind]} · ${filename} · ${scoreOf(r)}/100 (${r.grade})`);
    if (r.metadata) console.log(`Target: ${r.metadata.architecture}  |  Stack: ${r.metadata.networkStack}  |  Changed lines: ${diff.changedLines}`);
    if (r.compileCommand) console.log(`Types: ${r.declaredTypes.join(', ') || '—'}\nHost compile: ${r.compileCommand}`);
    if (r.summary) {
      const s = r.summary;
      console.log(`${r.eventCount} events · ${r.cpuCount} CPU(s) · ${r.windowUs} us window · ${s.priorityInversions} inversion(s)`);
      const dispatch = s.dispatchSamples ? `p50=${s.p50LatencyUs}us p95=${s.p95LatencyUs}us p99=${s.p99LatencyUs}us max=${s.maxLatencyUs}us` : 'no complete samples';
      console.log(`Dispatch: ${dispatch} | IPC ${r.ipcStats.count ? 'p95=' + r.ipcStats.p95Us + 'us' : 'no complete samples'}`);
    }
    const findings = resultsOf(r);
    if (!findings.length) console.log('  No findings.');
    for (const f of findings) {
      const where = [f.line && 'L' + f.line, f.timeUs != null && `t=${f.timeUs}us`].filter(Boolean).join(', ');
      console.log(`  [${f.severity.toUpperCase()}] ${f.id} (${where}) — ${f.title}`);
      if (f.message) console.log('    ' + f.message);
      if (f.remediation) console.log('    ' + f.remediation);
    }
    if (command === 'migrate' && diff.changedLines) process.stdout.write('\n' + diff.unifiedText);
  }
}

function toolchain(opts, format) {
  const bundle = generateToolchainBundle({ arch: opts.arch, projectName: opts.name });
  if (opts.out) {
    fs.mkdirSync(opts.out, { recursive: true });
    for (const [name, text] of [[bundle.cmakeFilename, bundle.cmakeToolchain], [bundle.qemuFilename, bundle.qemuScript]]) {
      const file = path.join(opts.out, name);
      fs.writeFileSync(file, text, 'utf8');
      if (format === 'text') console.log('Generated ' + file);
    }
  }
  if (format === 'json') console.log(JSON.stringify(bundle, null, 2));
  else if (!opts.out) console.log(`=== ${bundle.cmakeFilename} ===\n${bundle.cmakeToolchain}\n=== ${bundle.qemuFilename} ===\n${bundle.qemuScript}\n=== Host build recipe ===\n${bundle.mkifsSnippet}`);
}

function main([command, ...args]) {
  if (!command || ['--help','-h'].includes(command) || args.includes('--help')) return console.log(usage);
  if (command === '--version') return console.log('2.0.0');
  const analysis = Object.hasOwn(kinds, command);
  if (!analysis && !['fix','toolchain'].includes(command)) throw new Error(`Unknown command: ${command}`);
  const { values: opts, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      format: string, json: bool,
      ...(command === 'toolchain' ? { arch: string, name: string, out: string } : { 'fail-on-critical': bool }),
      ...(command === 'migrate' ? { write: string } : {}),
      ...(command === 'fix' ? { write: bool, 'dry-run': bool, restore: bool } : {}),
    },
  });
  const format = opts.format ?? (opts.json ? 'json' : 'text');
  const allowed = analysis ? ['text','json','sarif','junit','markdown'] : ['text','json'];
  if (!allowed.includes(format) || (opts.json && format !== 'json')) throw new Error(`Choose one format: ${allowed.join(', ')}`);
  if (positionals.length !== (command === 'toolchain' ? 0 : 1)) throw new Error('Check the number of inputs with --help.');
  if (command === 'toolchain') return toolchain(opts, format);
  if ([opts.write, opts.restore, opts['dry-run']].filter(Boolean).length > 1) throw new Error('Choose only one of --write, --dry-run or --restore.');
  const [target] = positionals;
  const plans = loadPlans(target, kinds[command], opts.restore);
  let gate = summarize(plans);
  if (command === 'fix') {
    const summary = fixSummary(plans);
    const mode = opts.write ? 'write' : opts.restore ? 'restore' : 'dry-run';
    if (opts.write || opts.restore) writePlans(plans, opts.restore);
    const { before, after, changedFiles } = summary;
    gate = after;
    if (format === 'json') console.log(JSON.stringify({ mode, ...summary }, null, 2));
    else {
      process.stdout.write(summary.unifiedDiff);
      console.error(`QNXScope ${mode} · ${changedFiles} changed file(s) · Readiness: ${before.overallScore}/100 -> ${after.overallScore}/100 · Critical: ${before.totals.critical} -> ${after.totals.critical}`);
      for (const f of summary.files) {
        for (const issue of f.remainingCritical) console.error(`  Review ${f.filename}:${issue.line ?? 1} · ${issue.id}`);
      }
      if (opts.write && changedFiles) console.error('Originals retained as *.qnxscope.bak. Use fix <target> --restore to undo.');
    }
  } else {
    if (command === 'migrate' && opts.write) {
      if (fs.existsSync(opts.write)) {
        const output = fs.lstatSync(opts.write);
        const input = fs.statSync(target);
        if (!output.isFile() || output.nlink !== 1 || (output.dev === input.dev && output.ino === input.ino)) {
          throw new Error('Choose a separate regular output file. Use fix --write for in-place edits.');
        }
      }
      fs.writeFileSync(opts.write, plans[0].fixedSource, 'utf8');
    }
    if (format === 'json') console.log(JSON.stringify(command === 'audit' ? projectJSON(target, plans) : plans[0].before, null, 2));
    else if (format === 'text') printAnalysis(plans, command);
    else console.log(formatReport(plans, format));
  }
  // Set exitCode after emitting the report so piped stdout cannot be truncated by process.exit().
  if (opts['fail-on-critical'] && gate.totals.critical) process.exitCode = 2;
}

try { main(process.argv.slice(2)); }
catch (error) { console.error('QNXScope error: ' + error.message); process.exitCode = 1; }
