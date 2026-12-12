import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeBuildfile,
  analyzeSecpol,
  analyzeTrace,
  scanPortingSource,
  generateToolchainBundle,
  analyzeProjectBundle,
} from '../core/index.js';
import { SAMPLE_BUNDLES } from '../core/presets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'qnxscope.mjs');

test('Buildfile analyzer detects legacy QNX 7.1 io-pkt, 32-bit target, deprecated sysctl flags, and emits clean unified diff', () => {
  const adas = SAMPLE_BUNDLES.find((b) => b.id === 'automotive-adas-71-to-80');
  const res = analyzeBuildfile(adas.buildfile, adas.buildfileName);

  const ids = new Set(res.findings.map((f) => f.id));
  assert.ok(ids.has('QNX8_ARCH_32BIT'));
  assert.ok(ids.has('QNX8_IOPKT_REMOVED'));
  assert.ok(ids.has('QNX8_IOSOCK_DEPRECATED_FLAG'));
  assert.ok(ids.has('QNX8_LIBSOCKET_STATIC'));
  assert.ok(ids.has('QNX8_SECPOLGENERATE_IN_BOOT'));
  assert.ok(ids.has('QNX8_BOOT_RACE_SLOG'));
  assert.ok(ids.has('QNX8_BOOT_RACE_SOCKET'));
  assert.ok(ids.has('QNX8_INSTRUMENTED_KERNEL_TRACE'));
  assert.equal(res.grade, 'BLOCKED');

  assert.match(res.migratedSource, /\[virtual=aarch64le,raw\]/);
  assert.match(res.migratedSource, /io-sock -m pci/);
  assert.match(res.migratedSource, /sysctl -w qnx\.priority=24/);
  assert.match(res.migratedSource, /sysctl -w net\.isr\.maxthreads=4/);
  assert.match(res.migratedSource, /waitfor \/dev\/slog 4/);
  assert.match(res.migratedSource, /waitfor \/dev\/socket 5/);
  assert.match(res.migratedSource, /mods-pci\.so/);
  assert.ok(res.diff.changedLines > 5);
});

test('Secpol analyzer flags discontinued QNX 8.0 interruptevent, wildcards, and undeclared types', () => {
  const adas = SAMPLE_BUNDLES.find((b) => b.id === 'automotive-adas-71-to-80');
  const res = analyzeSecpol(adas.secpol, adas.secpolName);

  const ids = new Set(res.findings.map((f) => f.id));
  assert.ok(ids.has('SECPOL_INTERRUPTEVENT_DISCONTINUED'));
  assert.ok(ids.has('SECPOL_WILDCARD_ABILITY'));
  assert.ok(ids.has('SECPOL_UNSCOPED_ATTACH'));
  assert.ok(ids.has('SECPOL_MISSING_TYPE_DECLARATION'));
  assert.equal(res.grade, 'NON_COMPLIANT');
  assert.doesNotMatch(res.fixedSource, /\binterruptevent\b/);
  assert.equal(res.compileCommand, 'secpolcompile -o secpol.bin adas-gateway.secpol');
});

test('SAT Trace analyzer detects RTOS priority inversion and IRQ storm on medical infusion pump trace', () => {
  const med = SAMPLE_BUNDLES.find((b) => b.id === 'medical-infusion-rtos');
  const res = analyzeTrace(med.trace, med.traceName);

  const anomalyIds = new Set(res.anomalies.map((a) => a.id));
  assert.ok(anomalyIds.has('RTOS_PRIORITY_INVERSION'));
  assert.ok(anomalyIds.has('RTOS_IRQ_STORM'));
  assert.ok(res.summary.priorityInversions >= 1);
  assert.ok(res.summary.maxLatencyUs >= 800);
  assert.equal(res.grade, 'DEADLINE_RISK');
  assert.ok(res.intervals.length > 5);
});

test('Port scanner flags int rcvid, PROCMGR_AID_INTERRUPTEVENT, missing <net/if.h>, and legacy io-sock flags', () => {
  const adas = SAMPLE_BUNDLES.find((b) => b.id === 'automotive-adas-71-to-80');
  const res = scanPortingSource(adas.source, adas.sourceName);

  const ids = new Set(res.findings.map((f) => f.id));
  assert.ok(ids.has('PORT_RCVID_INT_TYPE'));
  assert.ok(ids.has('PORT_PROCMGR_INTERRUPTEVENT'));
  assert.ok(ids.has('PORT_IOSOCK_LEAN_HEADERS'));
  assert.ok(ids.has('PORT_STATIC_LIBSOCKET'));
  assert.ok(ids.has('PORT_LEGACY_IOSOCK_VPATH'));
  assert.ok(ids.has('PORT_LEGACY_SLOGF'));
  assert.equal(res.grade, 'BREAKING_CHANGES');
});

test('Clean QNX 8.0 reference robotics sensor bundle scores 100/100 QNX8_VERIFIED', () => {
  const ref = SAMPLE_BUNDLES.find((b) => b.id === 'qnx8-sensor-resmgr');
  const report = analyzeProjectBundle(ref);

  assert.equal(report.verdict, 'QNX8_VERIFIED');
  assert.equal(report.overallScore, 100);
  assert.equal(report.totals.critical, 0);
  assert.equal(report.totals.high, 0);
  assert.ok(report.traceReport.summary.maxLatencyUs <= 25);
});

test('Toolchain generator emits valid QNX SDP 8.0 aarch64le and x86_64 CMake toolchains', () => {
  const arm = generateToolchainBundle({ arch: 'aarch64le', projectName: 'sensor_node' });
  assert.match(arm.cmakeToolchain, /gcc_ntoaarch64le/);
  assert.match(arm.qemuScript, /qemu-system-aarch64/);

  const x64 = generateToolchainBundle({ arch: 'x86_64', projectName: 'gateway' });
  assert.match(x64.cmakeToolchain, /gcc_ntox86_64/);
  assert.match(x64.qemuScript, /qemu-system-x86_64/);
});

test('CLI integration: audit returns exit 2 with --fail-on-critical on legacy ADAS and exit 0 on clean QNX 8.0 reference', () => {
  const refOut = execFileSync(process.execPath, [CLI, 'audit', path.join(ROOT, 'samples', 'qnx8-sensor-resmgr'), '--json', '--fail-on-critical'], {
    encoding: 'utf8',
  });
  const refJson = JSON.parse(refOut);
  assert.equal(refJson.verdict, 'QNX8_VERIFIED');
  assert.equal(refJson.overallScore, 100);

  let exitCode = 0;
  try {
    execFileSync(process.execPath, [CLI, 'audit', path.join(ROOT, 'samples', 'automotive-adas-71-to-80'), '--fail-on-critical'], {
      encoding: 'utf8',
    });
  } catch (err) {
    exitCode = err.status;
  }
  assert.equal(exitCode, 2);
});

/* v2.0 integration coverage. All temporary writes stay in the project. */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import Ajv from 'ajv-draft-04';
import addFormats from 'ajv-formats';
import { SaxesParser } from 'saxes';
import { parse as readYaml } from 'yaml';
import {
  buildUnifiedDiff, defaultApsConfig, compareAps, simulateAps, exportApsConfig,
  parseTraceLog, planFix, fixSummary, toSarif, toJUnit, toMarkdown, SCENARIOS,
} from '../core/index.js';
import { verifyLab, CODELAB_MODULES } from '../core/codelab.js';
import { loadPlans, writePlans } from '../bin/files.mjs';

const [adas, pump, sensor] = SAMPLE_BUNDLES;
const fixture = b => 'samples/' + b.id;
const scratch = path.join(ROOT, '.qnxscope-local', 'test');
const read = name => fs.readFileSync(path.resolve(ROOT, name), 'utf8');
const plansFor = b => loadPlans(path.join(ROOT, fixture(b)));
const environment = { ...process.env, CUDA_VISIBLE_DEVICES: '', GIT_OPTIONAL_LOCKS: '0' };

function inTemp(t) {
  fs.mkdirSync(scratch, { recursive: true });
  const dir = fs.mkdtempSync(path.join(scratch, 'v2-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(scratch));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}
function copyFixture(t, bundle) {
  const dir = inTemp(t);
  const src = path.join(ROOT, fixture(bundle));
  // Copy exactly the four audited inputs, without pulling in any local build
  // products or backups. This also works on Node 22 in Unicode Windows paths.
  for (const field of ['buildfileName','secpolName','traceName','sourceName']) {
    fs.copyFileSync(path.join(src,bundle[field]), path.join(dir,bundle[field]));
  }
  return dir;
}
function run(args, expected = 0) {
  const proc = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT, encoding: 'utf8', env: environment, maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(proc.status, expected, proc.error?.message ?? proc.stderr + proc.stdout.slice(0, 300));
  return proc;
}
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
const validate = ajv.compile(JSON.parse(read('tests/fixtures/sarif-schema-2.1.0.json')));
function validateSARIF(report) {
  assert.ok(validate(report), ajv.errorsText(validate.errors));
  const [scan] = report.runs;
  const rules = scan.tool.driver.rules;
  assert.equal(rules.length, new Set(rules.map(rule => rule.id)).size);
  for (const result of scan.results) {
    assert.equal(result.ruleId, rules[result.ruleIndex].id);
    assert.ok(['error','warning','note'].includes(result.level));
    const { artifactLocation: { uri }, region: { startLine } } = result.locations[0].physicalLocation;
    assert.ok(startLine > 0 && !/^(?:[A-Z]:|\/)|[ #\\]/i.test(uri));
  }
  return scan;
}
function readXml(xml) {
  const tags = [];
  const parser = new SaxesParser();
  parser.on('opentag', tag => tags.push(tag));
  parser.write(xml).close();
  return name => tags.filter(t => t.name === name).map(t => t.attributes);
}

test('All sample buffers match the CLI files, including the complete sensor C program', () => {
  for (const b of SAMPLE_BUNDLES) {
    const plans = plansFor(b);
    assert.equal(plans.length, 4);
    for (const p of plans) assert.equal(p.source.replace(/\r\n/g,'\n'), b[p.kind]);
    const browser = analyzeProjectBundle(b);
    const cli = JSON.parse(run(['audit', fixture(b), '--format', 'json']).stdout);
    assert.deepEqual(cli.totals, browser.totals);
    assert.equal(cli.overallScore, browser.overallScore);
    assert.equal(cli.verdict, b.expectedState);
  }
});

test('CLI blocked SARIF is complete and schema-valid before exit 2', () => {
  const out = run(['audit', fixture(adas), '--format', 'sarif', '--fail-on-critical'], 2);
  assert.equal(out.stderr, '');
  const scan = validateSARIF(JSON.parse(out.stdout));
  assert.deepEqual(scan, toSarif(plansFor(adas)).runs[0]);
  const find = id => scan.results.find(r => r.ruleId === id);
  const arch = find('QNX8_ARCH_32BIT');
  assert.equal(arch.level, 'error');
  assert.equal(arch.locations[0].physicalLocation.artifactLocation.uri, fixture(adas) + '/' + adas.buildfileName);
  assert.equal(arch.locations[0].physicalLocation.region.startLine, 1);
  assert.equal(find('RTOS_PRIORITY_INVERSION').locations[0].physicalLocation.region.startLine, 6);
  assert.equal(find('RTOS_PRIORITY_INVERSION').fixes, undefined);
  assert.equal(find('PORT_INTERRUPT_ATTACH_ISR').fixes, undefined);
  assert.ok(arch.fixes[0].artifactChanges[0].replacements.length >= 2);
});

test('Clean CLI SARIF has no alerts and blocked line zero fails the official schema', () => {
  const out = run(['audit', fixture(sensor), '--format=sarif','--fail-on-critical']);
  assert.equal(validateSARIF(JSON.parse(out.stdout)).results.length, 0);
  const tampered = toSarif(plansFor(adas));
  tampered.runs[0].results[0].locations[0].physicalLocation.region.startLine = 0;
  assert.equal(validate(tampered), false);
});

test('Each SARIF fix reconstructs the exact corresponding migration bytes', () => {
  const plans = [...plansFor(adas), planFix('/* 🚗 */\r\nint rcvid;','한 글/#100% control.c')];
  const scan = validateSARIF(toSarif(plans));
  const patched = new Set();
  for (const result of scan.results.filter(r => r.fixes)) {
    const { artifactLocation, replacements } = result.fixes[0].artifactChanges[0];
    const p = plans.find(item => item.filename === decodeURIComponent(artifactLocation.uri));
    assert.ok(p);
    const offset = (line, column) => p.source.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
    let text = p.source;
    for (const { deletedRegion: r, insertedContent } of [...replacements].reverse()) {
      text = text.slice(0, offset(r.startLine,r.startColumn)) + insertedContent.text + text.slice(offset(r.endLine,r.endColumn));
    }
    assert.equal(text, p.fixedSource);
    patched.add(p.filename);
  }
  assert.equal(patched.size, 4);
});

test('All four single-file commands return valid SARIF with accurate input locations', () => {
  for (const [cmd, name] of [['migrate',adas.buildfileName],['secpol',adas.secpolName],['trace',adas.traceName],['port',adas.sourceName]]) {
    const input = fixture(adas) + '/' + name;
    const report = JSON.parse(run([cmd,input,'--format','sarif','--fail-on-critical'],2).stdout);
    const scan = validateSARIF(report);
    assert.ok(scan.results.length > 0);
    for (const r of scan.results) assert.equal(r.locations[0].physicalLocation.artifactLocation.uri, input);
  }
});

test('JUnit XML is well-formed with unique case names and counts for passing and failing suites', () => {
  for (const b of [adas, sensor]) {
    const out = run(['audit',fixture(b),'--format','junit','--fail-on-critical'], b === sensor ? 0 : 2);
    const xml = readXml(out.stdout);
    const [suite] = xml('testsuite'), cases = xml('testcase');
    assert.equal(+suite.tests, cases.length);
    assert.equal(+suite.failures, xml('failure').length);
    assert.equal(+suite.failures, analyzeProjectBundle(b).totals.critical);
    assert.equal(cases.length, new Set(cases.map(c => c.name)).size);
    assert.ok(cases.every(c => c.file && c.classname));
    if (b === sensor) assert.equal(cases.length, 4);
  }
});

test('JUnit escapes user-controlled paths, XML 1.0 controls, angle brackets and Unicode', () => {
  const plan = planFix('int rcvid;', 'x & <"demo"> 🚥.c');
  plan.before.findings[0].message = 'control\u000b \u0001 \uFFFE 🚥 & </testcase>';
  const output = toJUnit([plan]);
  assert.equal(readXml(output)('testcase')[0].file, plan.filename);
  assert.match(output, /&lt;\/testcase&gt;/);
  assert.doesNotMatch(output, /[\u0001\u000b\ufffe]/);
});

test('Markdown summary focuses on critical results and escapes table separators and mentions', () => {
  const report = run(['audit',fixture(adas),'--format','markdown']).stdout;
  assert.match(report,/BLOCK_RELEASE/);
  assert.match(report,/QNX8_ARCH_32BIT/);
  assert.match(report,/Showing 10 of/);
  assert.doesNotMatch(report,/\x1b/);
  const unusual = toMarkdown([planFix('int rcvid;', 'a|@team<script>.c')]);
  assert.doesNotMatch(unusual, /<script>|@team|a\|/);
});

test('Nested audits include late blockers and ignore unrelated readme, license and build trees', t => {
  const dir = inTemp(t);
  fs.mkdirSync(path.join(dir,'src'));
  fs.mkdirSync(path.join(dir,'node_modules'));
  fs.writeFileSync(path.join(dir,'node_modules','sample.c'),'int rcvid;');
  fs.writeFileSync(path.join(dir,'README.txt'),'hello');
  fs.writeFileSync(path.join(dir,'a.c'),'int clean;');
  fs.writeFileSync(path.join(dir,'src','b.c'),'int rcvid;');
  const result = JSON.parse(run(['audit',dir,'--json','--fail-on-critical'],2).stdout);
  assert.equal(result.totals.critical,1);
  assert.equal(result.files.length,2);
  assert.match(result.files[1].filename,/\/src\/b\.c$/);
});

test('Bad inputs fail closed, including unsupported flags, empty scans, binaries and malformed traces', t => {
  const dir = inTemp(t);
  run(['audit',dir],1);
  run(['audit',fixture(adas),'--format','html'],1);
  run(['audit',fixture(adas),'--format','sarif','--json'],1);
  run(['fix',dir,'--write','--dry-run'],1);
  run(['toolchain','--arch','armv7'],1);
  run(['toolchain','--name','bad;id'],1);
  const bad = path.join(dir,'bad.csv');
  fs.writeFileSync(bad, 'time_us,event\n0,BOGUS\n');
  run(['trace',bad,'--fail-on-critical'],1);
  fs.writeFileSync(bad, Buffer.from([0,1,2]));
  run(['audit',dir],1);
});

test('Composite Action parses, uses a quoted target and generates CI reports before enforcing exit 2', t => {
  const action = readYaml(read('action.yml'));
  const workflow = readYaml(read('docs/examples/qnxscope-ci.yml'));
  assert.equal(action.runs.using,'composite');
  assert.equal(action.inputs['fail-on-critical'].default,'true');
  assert.equal(action.inputs['upload-sarif'].default,'false');
  assert.match(action.runs.steps.find(s => s.id === 'audit').run,/GITHUB_ACTION_PATH/);
  assert.match(action.runs.steps.at(-1).run,/exit 2/);
  assert.equal(workflow.jobs.qnx.steps[1].uses,'./');
  for (const b of [adas,sensor]) {
    const dir = inTemp(t);
    const output = path.join(dir,'outputs'), summary = path.join(dir,'summary');
    execFileSync(process.execPath, ['bin/ci.mjs'], { cwd: ROOT, env: {
      ...environment, RUNNER_TEMP: dir, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, QNXSCOPE_TARGET: fixture(b),
    }});
    const files = Object.fromEntries(read(output).trim().split(/\r?\n/).map(l => {
      const i = l.indexOf('=');
      return [l.slice(0,i), l.slice(i+1)];
    }));
    assert.equal(files['exit-code'], b === sensor ? '0' : '2');
    assert.equal(read(summary), read(files.markdown));
    validateSARIF(JSON.parse(read(files.sarif)));
    assert.equal(readXml(read(files.junit))('failure').length,analyzeProjectBundle(b).totals.critical);
  }
});

function gitApply(patch, ...args) {
  const proc = spawnSync('git', ['-c','core.autocrlf=false','apply','--whitespace=nowarn',...args,'-'],
    { cwd: ROOT, input: patch, encoding:'utf8', env:environment });
  assert.equal(proc.status, 0, proc.stderr ?? proc.error?.message);
}

test('ADAS dry run, git apply, write, repeat and restore agree byte for byte', t => {
  const dir = copyFixture(t,adas);
  const original = loadPlans(dir);
  const preview = run(['fix',dir,'--dry-run']);
  const report = JSON.parse(run(['fix',dir,'--json']).stdout);
  assert.equal(report.mode,'dry-run');
  assert.equal(report.changedFiles,3);
  assert.equal(report.unifiedDiff,preview.stdout);
  assert.match(preview.stdout, /^@@ -\d+,\d+ \+\d+,\d+ @@/m);
  assert.ok(report.after.overallScore > report.before.overallScore);
  assert.match(preview.stderr,new RegExp('Readiness: ' + report.before.overallScore + '/100 -> ' + report.after.overallScore + '/100'));
  assert.equal(report.after.totals.critical,2);
  assert.deepEqual(report.files.flatMap(f => f.remainingCritical.map(i => i.id)).sort(), ['PORT_INTERRUPT_ATTACH_ISR','RTOS_PRIORITY_INVERSION']);
  assert.equal(fs.readdirSync(dir).length,4);
  for (const p of original) assert.equal(read(p.file),p.source);

  gitApply(preview.stdout,'--check');
  gitApply(preview.stdout);
  for (const p of original) assert.equal(read(p.file),p.fixedSource);
  gitApply(preview.stdout,'--reverse');
  const applied = run(['fix',dir,'--write']);
  assert.equal(applied.stdout,preview.stdout);
  for (const p of original) {
    assert.equal(read(p.file),p.fixedSource);
    if (p.changed) assert.equal(read(p.file+'.qnxscope.bak'),p.source);
    else assert.equal(fs.existsSync(p.file+'.qnxscope.bak'),false);
  }
  const after = loadPlans(dir);
  assert.equal(after.some(p => p.changed),false);
  for (const p of after) assert.equal((p.before.findings ?? []).filter(f => f.fixable && f.severity === 'critical').length,0);
  const verified = JSON.parse(run(['audit',dir,'--json','--fail-on-critical'],2).stdout);
  assert.equal(verified.overallScore,report.after.overallScore);
  assert.deepEqual(verified.totals,report.after.totals);
  assert.equal(run(['fix',dir,'--write']).stdout,'');
  run(['fix',dir,'--restore']);
  for (const p of original) assert.equal(read(p.file),p.source);
  assert.equal(fs.readdirSync(dir).length,4);
});

test('Fix preserves BOM, CRLF, no final newline, filenames with spaces and the untouched original', t => {
  const dir = inTemp(t);
  const file = path.join(dir,'legacy sensor.c');
  const original = '\uFEFF// old\r\nint rcvid;\r\nconst char *value = "int rcvid;";';
  fs.writeFileSync(file,original);
  const diff = run(['fix',file]).stdout;
  assert.match(diff,/\\ No newline at end of file/);
  gitApply(diff,'--check');
  run(['fix',file,'--write']);
  assert.equal(read(file),'\uFEFF#include <sys/neutrino.h>\r\n// old\r\nrcvid_t rcvid;\r\nconst char *value = "int rcvid;";');
  assert.equal(read(file+'.qnxscope.bak'),original);
});

test('Batch preflight preserves every file if one backup already exists', t => {
  const dir = inTemp(t);
  const a = path.join(dir,'a.c'), b = path.join(dir,'b.c');
  for (const file of [a,b]) fs.writeFileSync(file,'int rcvid;\n');
  fs.writeFileSync(b+'.qnxscope.bak','keep');
  assert.throws(() => writePlans(loadPlans(dir)),/Backup already exists/);
  assert.equal(read(a),'int rcvid;\n');
  assert.equal(read(b),'int rcvid;\n');
  assert.equal(read(b+'.qnxscope.bak'),'keep');
  assert.equal(fs.readdirSync(dir).length,3);
});

test('A stale fix plan or restore after user edits cannot overwrite those edits', t => {
  const file = path.join(inTemp(t),'a.c');
  fs.writeFileSync(file,'int rcvid;');
  const stale = loadPlans(file);
  fs.appendFileSync(file,' // edit');
  assert.throws(() => writePlans(stale),/changed during fix/);
  assert.equal(read(file),'int rcvid; // edit');
  writePlans(loadPlans(file));
  fs.appendFileSync(file,' // preserve');
  assert.throws(() => loadPlans(file,null,true),/later edits/);
  assert.ok(read(file).endsWith('// preserve'));
});

test('Hard links and mixed line endings are refused for writes', t => {
  const dir = inTemp(t);
  const file = path.join(dir,'mixed.c');
  fs.writeFileSync(file,'int rcvid;\r\nint foo;\n');
  assert.throws(() => writePlans(loadPlans(file)),/mixed line endings/);
  const second = path.join(dir,'other.c');
  fs.linkSync(file, second);
  assert.throws(() => writePlans(loadPlans(file)),/Unsafe link/);
});

test('Unified diffs handle empty inputs, separated hunks, trailing newline edits and large middles', () => {
  assert.equal(buildUnifiedDiff('same','same').unifiedText,'');
  assert.match(buildUnifiedDiff('','x\n').unifiedText,/@@ -0,0 \+1,1 @@/);
  assert.match(buildUnifiedDiff('x\n','').unifiedText,/@@ -1,1 \+0,0 @@/);
  assert.match(buildUnifiedDiff('x','x\n').unifiedText,/\\ No newline at end of file/);
  const middle = 'a\n'.repeat(30);
  assert.equal(buildUnifiedDiff('x\n'+middle+'q','y\n'+middle+'z').unifiedText.match(/^@@ /gm).length,2);
  assert.equal(buildUnifiedDiff('a\n'.repeat(5000),'b\n'.repeat(5000)).changedLines,10000);
});

test('Build migration consolidates equivalent launches and prioritizes startup tunables', () => {
  const { fixedSource:s, after } = planFix(adas.buildfile,adas.buildfileName);
  assert.equal([...s.matchAll(/^\s*io-sock\s+-m pci/gm)].length,1);
  assert.match(s,/^io-sock$/m);
  assert.match(s,/^devs-em\.so$/m);
  assert.match(s,/config=\/proc\/boot\/qnxscope-io-sock\.cfg/);
  assert.match(s,/^qnx\.priority="24"$/m);
  assert.match(s,/^net\.isr\.maxthreads="4"$/m);
  assert.match(s,/REVIEW.*taskq_pulse_prio=22/);
  assert.doesNotMatch(s,/^\s*sysctl -w (?:qnx\.priority|net\.isr\.maxthreads)/m);
  assert.doesNotMatch(s,/io-pkt|libsocket\.a/);
  assert.equal(after.counts.critical,0);
  assert.equal(after.diff.changedLines,0);
});

test('Build migration preserves wrappers, other options, comments and driver-specific modules', () => {
  const input = `# [virtual=armv7,raw] io-pkt
[virtual=x86,raw] .bootstrap = {
    procnto-smp
}
[+script] .script = {
    display_msg "io-pkt-v6-hc"
    on -T guest_t -u 10:10 io-pkt-v6-hc -d virtio & # NIC
    ifconfig vtnet0 up
}
io-pkt-v6-hc
libsocket.a
libsocket.so
`;
  const r = planFix(input,'guest.build');
  assert.match(r.fixedSource,/^\[virtual=x86_64,raw\]/m);
  assert.match(r.fixedSource,/on -T guest_t -u 10:10 io-sock -m pci -d vtnet_pci & # NIC/);
  assert.match(r.fixedSource,/^devs-vtnet_pci\.so$/m);
  assert.match(r.fixedSource,/display_msg "io-pkt-v6-hc"/);
  assert.equal(r.fixedSource.match(/^libsocket\.so$/gm).length,1);
  assert.equal(r.after.counts.critical,0);
  const fdt = '[+script] .script = {\n  io-sock -m fdt -m phy -o prefix=/alt,netisr_threads=3 -d dwceqos\n}';
  const out = planFix(fdt,'soc.build').fixedSource;
  assert.match(out,/-o prefix=\/alt/);
  assert.doesNotMatch(out,/-m pci|waitfor \/dev\/socket/);
});

test('Unknown legacy driver options are flagged without losing configuration', () => {
  const input = '[+script] .script = {\n    io-pkt-v6-hc -d vendor,unit=3 -ptcpip\n}';
  const plan = planFix(input,'custom.build');
  assert.equal(plan.fixedSource,input);
  assert.equal(plan.after.counts.critical,1);
  assert.equal(plan.before.findings[0].fixable,false);
});

test('A late wait is diagnosed and an APS-only buildfile blocks the 8.0 gate', () => {
  const r = analyzeBuildfile('[+script] .script = {\n io-sock -m pci -d em\n ifconfig em0 up\n waitfor /dev/socket\n sched_aps test 30 2\n}');
  assert.ok(r.findings.some(f => f.id === 'QNX8_BOOT_RACE_SOCKET'));
  assert.ok(r.findings.some(f => f.id === 'QNX8_APS_DISCONTINUED' && f.severity === 'critical'));
  assert.ok(r.migratedSource.indexOf('waitfor /dev/socket') < r.migratedSource.indexOf('ifconfig'));
});

test('Multiline policy checks point to exact ability lines and preserve IRQ ranges and comments', () => {
  const input = `type can_t;
allow can_t self:ability {
   nonroot
   interruptevent:48 # retain this comment
   *
};
allow_attach can_t /dev/can;
allow unknown_t can_t:channel connect;`;
  const p = planFix(input,'demo.secpol');
  assert.equal(p.before.findings.find(f => f.id === 'SECPOL_INTERRUPTEVENT_DISCONTINUED').line,4);
  assert.equal(p.before.findings.find(f => f.id === 'SECPOL_WILDCARD_ABILITY').line,5);
  assert.match(p.fixedSource,/^type unknown_t;/);
  assert.match(p.fixedSource,/interrupt:48 # retain this comment/);
  assert.deepEqual(p.after.matrix.find(t => t.type === 'can_t').abilities,['nonroot','interrupt:48']);
  assert.equal(p.after.counts.critical,0);
  assert.equal(p.after.fixedSource,p.fixedSource);
});

test('Replacing a wildcard never creates a new active ability or invented attachment', () => {
  const p = planFix(adas.secpol,adas.secpolName);
  assert.match(p.fixedSource,/# TODO QNXScope: review allow telemetry_t/);
  assert.doesNotMatch(p.fixedSource.replace(/#.*/g,''),/REPLACE_WITH|REQUIRED_ABILITIES|\*/);
  assert.deepEqual(p.after.matrix.find(t => t.type === 'telemetry_t').abilities,[]);
  assert.equal(p.after.matrix.find(t => t.type === 'adas_can_t').abilities.filter(a => a === 'interrupt').length,1);
  assert.equal(p.after.counts.critical,0);
  assert.equal(p.after.verifyCommand,'secpolcompile adas-gateway.secpol');
});

test('A nonroot modifier does not narrow sensitive abilities and attributes are not missing types', () => {
  const r = analyzeSecpol('attribute control; type t, control; allow control self:ability { nonroot setuid };',"a b's.secpol");
  assert.deepEqual(r.findings.map(f => f.id),['SECPOL_ROOT_ABILITY_BROAD']);
  assert.equal(r.compileCommand, "secpolcompile -o secpol.bin 'a b'\\''s.secpol'");
});

test('C++ fixes preserve strings, raw strings, comments, macro bodies and return status values', () => {
  const src = `/* int rcvid;
PROCMGR_AID_INTERRUPTEVENT */
const char *s = R"doc(ifreq IFF_UP
int rcvid;)doc";
#define OLD PROCMGR_AID_INTERRUPTEVENT
int status = MsgReceivePulse(chid, &p, sizeof(p), 0);
int rcvid = MsgReceive(chid, &msg, sizeof(msg), NULL);
int flags = IFF_PROMISC; // PROCMGR_AID_INTERRUPTEVENT
slogf(1, 0, "rcvid");
`;
  const p = planFix(src,'example.cpp');
  assert.match(p.fixedSource,/rcvid_t rcvid = MsgReceive\(/);
  assert.match(p.fixedSource,/int status = MsgReceivePulse/);
  assert.match(p.fixedSource,/#define OLD PROCMGR_AID_INTERRUPTEVENT/);
  assert.match(p.fixedSource,/int rcvid;\)doc"/);
  assert.match(p.fixedSource,/#include <net\/if\.h>/);
  assert.match(p.fixedSource,/register a slog2 buffer/);
  assert.match(p.fixedSource,/slogf\(1/);
  assert.equal(p.after.fixedSource,p.fixedSource);
});

test('The QNX mutex default is not flagged as disabling inheritance', () => {
  assert.equal(scanPortingSource('pthread_mutex_init(&m, NULL);').counts.total,0);
  assert.equal(scanPortingSource(pump.source).findings[0].id,'PORT_MUTEX_NO_PRIO_INHERIT');
});

test('Medical trace distinguishes observed mutex blocking, dispatch latency, IRQ time and IPC', () => {
  const r = analyzeTrace('# source\n\n'+pump.trace);
  const finding = r.anomalies.find(a => a.id === 'RTOS_PRIORITY_INVERSION');
  const blocked = r.intervals.find(i => i.state === 'BLOCKED_MUTEX');
  assert.deepEqual([blocked.startUs,blocked.endUs,blocked.durationUs],[150,1110,960]);
  assert.deepEqual([finding.line,finding.blockedUs,finding.timeUs],[8,960,165]);
  assert.equal(r.summary.p99LatencyUs,870);
  assert.equal(r.ipcStats.p95Us,35);
  assert.equal(r.intervals.filter(i => i.state === 'IRQ').reduce((n,i) => n+i.durationUs,0),160);
  assert.equal(r.threads.find(t => t.name === 'ui_waveform_render').runUs,765);
  assert.equal(r.anomalies.find(a => a.id === 'RTOS_IRQ_STORM').durationUs,320);
});

test('Native traceprinter cycle counter rollover uses TRACE_CYCLES_PER_SEC and keeps source lines', () => {
  const text = `TRACE_CYCLES_PER_SEC:: 2000000
t:0xfffffff0 CPU:00 CONTROL :TIME msb:0x00000001 lsb(offset):0xfffffff0
t:0xfffffff4 CPU:00 THREAD :THREADY pid:22 tid:1
t:0x00000010 CPU:00 THREAD :THRUNNING pid:22 tid:1
t:0x00000014 CPU:00 INT_ENTR:0x00000030 (48)
t:0x00000024 CPU:00 INT_EXIT:0x00000030 (48)
t:0x00000030 CPU:00 THREAD :THNANOSLEEP pid:22 tid:1`;
  const r = analyzeTrace(text);
  assert.equal(r.summary.p99LatencyUs,14);
  assert.equal(r.threads[0].prio,null);
  assert.equal(r.threads[0].runUs,8);
  assert.equal(r.intervals.find(i => i.state === 'IRQ').durationUs,8);
  assert.equal(parseTraceLog(text)[0].line,3);
  assert.equal(analyzeTrace(text.split('\n').slice(1).join('\n')).grade,'NO_DATA');
});

test('The profiler keeps priority zero and quoted CSV names and supports microsecond text', () => {
  const rows = parseTraceLog('time_us,thread,prio,event\n5,"a, ""b""",0,THREADY');
  assert.equal(rows[0].prio,0);
  assert.equal(rows[0].thread,'a, "b"');
  const r = analyzeTrace('t:4us CPU:00 THREAD THREADY pid=5 tid=1 prio=32 name=rt\nt:808us CPU:00 THREAD THRUNNING pid=5 tid=1 prio=32 name=rt');
  assert.equal(r.summary.p95LatencyUs,804);
  assert.equal(r.anomalies[0].line,2);
  assert.equal(analyzeTrace('').healthScore,null);
});

test('Mixed-CPU IRQs and a preemptor on another CPU do not produce single-core alarms', () => {
  const text = pump.trace.replaceAll(/(320|360|640|680),0,INT/g,'$1,1,INT')
    .replaceAll(/(165|700),0,THREAD/g,'$1,1,THREAD');
  const r = analyzeTrace(text);
  assert.equal(r.summary.irqStorms,0);
  assert.equal(r.summary.priorityInversions,0);
});

for (const scenario of Object.keys(SCENARIOS)) {
  test(`${scenario} simulation is deterministic, conserves CPU time and compares the same releases`, () => {
    const config = defaultApsConfig(scenario);
    const snapshot = JSON.stringify(config);
    const { before, after } = compareAps(config);
    assert.deepEqual(simulateAps(config), after);
    assert.equal(JSON.stringify(config),snapshot);
    assert.deepEqual(before.jobs.map(j => [j.id,j.releaseUs,j.workUs]),after.jobs.map(j => [j.id,j.releaseUs,j.workUs]));
    for (const r of [before,after]) {
      let end = 0;
      for (const slice of r.timeline) {
        assert.equal(slice.startUs,end);
        assert.equal(slice.endUs-slice.startUs,slice.durationUs);
        assert.ok(slice.durationUs > 0);
        end = slice.endUs;
      }
      assert.equal(end,40000);
      assert.equal(r.partitions.reduce((a,p) => a+p.totalUs,r.summary.idleUs),40000);
      assert.equal(r.jobs.reduce((a,j) => a+j.workUs-j.remaining,r.summary.idleUs),40000);
      assert.equal(r.summary.deadlines,8);
      const waits = r.waits.filter(w => w.part === 1 || scenario === 'medical' && w.part === 3).map(w => w.latencyUs).sort((a,b) => a-b);
      assert.equal(r.summary.p99ReadyUs,waits[Math.ceil(waits.length*.99)-1]);
    }
    assert.ok(before.summary.deadlineMisses > 0);
    assert.equal(after.summary.deadlineMisses,0);
    assert.ok(after.summary.p99ReadyUs < before.summary.p99ReadyUs);
    assert.equal(simulateAps({scenario,inherit:false,isolation:false,fault:false}).summary.deadlineMisses,0);
  });
}

test('Inheritance alone boosts the owner, reduces wait time and restores priority after release', () => {
  const { before,after } = compareAps({scenario:'medical',isolation:false,inherit:true});
  assert.deepEqual([before.summary.maxBlockedUs,after.summary.maxBlockedUs],[3200,700]);
  assert.deepEqual([before.summary.p99ReadyUs,after.summary.p99ReadyUs],[2500,150]);
  assert.equal(after.events.filter(e => e.type === 'INHERIT').length,8);
  assert.ok(after.timeline.some(s => s.inherited && s.priority === 60 && s.thread === 'flash_sync'));
  assert.ok(after.timeline.some(s => s.thread === 'flash_sync' && s.priority === 18 && s.startUs === 5000));
  assert.equal(simulateAps({inherit:false,isolation:true}).summary.deadlineMisses,8);
});

test('Invalid budget totals, fractional time, system-only priorities and unknown inputs are rejected', () => {
  for (const [key,value] of [['budgetPct',9],['budgetPct',-2],['criticalMs',0.5],['criticalMs',11],['priority',0],['priority',254],['priority',255],['priority',256]]) {
    const c = defaultApsConfig();
    c.partitions[0][key] = value;
    assert.throws(() => simulateAps(c));
    assert.throws(() => exportApsConfig(c));
  }
  assert.throws(() => simulateAps({policy:'PANIC'}));
  assert.throws(() => simulateAps({scenario:'unknown'}));
  assert.throws(() => simulateAps({partitions:[]}));
});

test('BASIC, CANCEL_BUDGET and REBOOT give distinct deterministic bankruptcy outcomes', () => {
  const c = defaultApsConfig('telemetry');
  c.partitions[1].budgetPct = 10;
  c.partitions[2].budgetPct = 65;
  const basic = simulateAps(c);
  const cancel = simulateAps({...c,policy:'CANCEL_BUDGET'});
  const reboot = simulateAps({...c,policy:'REBOOT'});
  assert.ok(basic.summary.bankruptcies >= 2);
  assert.equal(basic.halted,false);
  assert.equal(cancel.summary.bankruptcies,1);
  assert.equal(cancel.partitions[1].cancelled,true);
  assert.equal(cancel.summary.criticalUs,1000);
  assert.equal(reboot.halted,true);
  assert.ok(reboot.durationUs < 40000);
  assert.equal(reboot.durationUs,reboot.events.find(e => e.type === 'BANKRUPTCY').timeUs);
  assert.equal(reboot.timeline.at(-1).endUs,reboot.durationUs);
});

test('Zero control share can starve a thread and must not display zero measured latency', () => {
  const config = defaultApsConfig('telemetry');
  config.partitions[1].budgetPct = config.partitions[1].criticalMs = 0;
  config.partitions[2].budgetPct = 75;
  const result = simulateAps(config);
  assert.equal(result.summary.deadlineMisses,8);
  assert.equal(result.summary.readySamples,0);
  assert.equal(result.summary.p99ReadyUs,null);
});

test('APS exports keep legacy configuration separate from executable 8.0 launch lines', () => {
  const c = defaultApsConfig();
  const files = exportApsConfig(c);
  assert.match(files.commands,/aps modify -w 10 -y basic/);
  assert.match(files.commands,/aps create -b 45 -B 1 critical_ctrl/);
  assert.doesNotMatch(files.commands,/aps create .*System/);
  assert.match(files.mkifs,/\[\+script\] \.script = \{/);
  assert.match(files.mkifs,/sched_aps critical_ctrl 45 1/);
  assert.match(files.mkifs,/\[pri=60f sched_aps=critical_ctrl\]/);
  assert.match(files.qnx8,/\[pri=60f\] bolus_pid_loop/);
  assert.doesNotMatch(files.qnx8.replace(/#.*/g,''),/aps/i);
  assert.equal(analyzeBuildfile(files.qnx8).counts.critical,0);
  assert.ok(analyzeBuildfile(files.mkifs).findings.some(f => f.id === 'QNX8_APS_DISCONTINUED'));
});

const regressions = [
  s => s.replace('waitfor /dev/socket 5','display_msg "waitfor /dev/socket 5"'),
  s => s.replace('interrupt:48','interrupt:0-255'),
  s => s.replace(/^.*THMUTEX.*$/m,''),
  s => s.replace('PTHREAD_PRIO_INHERIT','PTHREAD_PRIO_NONE /* PTHREAD_PRIO_INHERIT */'),
  s => s.replace('"qnx8TelemetryPriority": 22','"qnx8TelemetryPriority": 61'),
  s => s.replace('--fail-on-critical','').concat('\n# --fail-on-critical'),
];
for (const lab of CODELAB_MODULES) {
  test(`Lab ${lab.step} · ${lab.short} uses live checks and rejects a partial regression`, () => {
    assert.equal(verifyLab(lab.step,'').passed,false);
    const before = verifyLab(lab,lab.starter);
    const pass = verifyLab(lab.id,lab.solution.replaceAll('\n','\r\n'));
    assert.ok(!before.passed && before.checks.some(c => !c.pass));
    assert.ok(pass.passed && pass.checks.length >= 4 && pass.checks.every(c => c.pass));
    assert.ok(pass.evidence);
    const failed = verifyLab(lab.id,regressions[lab.step-1](lab.solution));
    assert.equal(failed.passed,false);
    assert.deepEqual(failed.artifacts,[]);
  });
}

test('Budget verifier handles malformed JSON and invalid CPU totals without throwing', () => {
  assert.equal(verifyLab(5,'{').passed,false);
  assert.equal(verifyLab(5,CODELAB_MODULES[4].solution.replace('42','41')).passed,false);
  assert.match(verifyLab(5,CODELAB_MODULES[4].solution).evidence,/1000 µs critical/);
});

test('CI lab rejects extra commands and returns a real schema-valid report and toolchain on success', () => {
  const lab = CODELAB_MODULES[5];
  assert.equal(verifyLab(lab,lab.solution + '\necho unrelated').passed,false);
  assert.equal(verifyLab(lab,lab.solution.replace('audit','audit; echo')).passed,false);
  const [sarif, cmake] = verifyLab(lab,lab.solution).artifacts;
  assert.equal(validateSARIF(JSON.parse(sarif.content)).results.length,0);
  assert.match(cmake.content,/set\(CMAKE_C_COMPILER_TARGET "gcc_ntoaarch64le"\)/);
});

test('CLI toolchain writes both architectures under the chosen output directory and reports JSON cleanly', t => {
  const dir = inTemp(t);
  for (const arch of ['aarch64le','x86_64']) {
    const bundle = JSON.parse(run(['toolchain','--arch',arch,'--out',dir,'--name','test_sensor','--json']).stdout);
    assert.equal(read(path.join(dir,bundle.cmakeFilename)),bundle.cmakeToolchain);
    assert.equal(read(path.join(dir,bundle.qemuFilename)),bundle.qemuScript);
    assert.ok(bundle.cmakeToolchain.includes('gcc_nto'+arch));
  }
});

test('The legacy migrate --write path still exports the audited buildfile preview', t => {
  const out = path.join(inTemp(t),'export.build');
  const report = JSON.parse(run(['migrate',fixture(adas)+'/'+adas.buildfileName,'--write',out,'--json']).stdout);
  assert.equal(read(out),report.migratedSource);
  assert.equal(planFix(read(out),out).changed,false);
});

test('A reference audit proposes no edits and clean previews are repeatable', () => {
  const report = fixSummary(plansFor(sensor));
  assert.deepEqual(report.before,report.after);
  assert.equal(report.changedFiles,0);
  assert.equal(report.unifiedDiff,'');
  assert.equal(planFix(pump.trace,pump.traceName).fixedSource,pump.trace);
});

test('The written tutorial matches all six graded starters, diffs and live results', () => {
  execFileSync(process.execPath, ['scripts/codelab.mjs', '--check'], { cwd: ROOT, env: environment });
});

test('A four-pillar workbench audit cannot claim a clean verdict when input is missing or undecodable', () => {
  for (const field of ['trace','buildfile','secpol','source']) {
    const result = analyzeProjectBundle({ ...sensor, [field]: '   \n\t' });
    assert.equal(result.incomplete, true);
    assert.equal(result.verdict, 'NO_DATA');
  }
  const malformed = analyzeProjectBundle({ ...sensor, trace: 'text without supported scheduler events' });
  assert.equal(malformed.verdict,'NO_DATA');
  assert.equal(analyzeProjectBundle({ ...adas, trace: '' }).verdict,'BLOCK_RELEASE');
  assert.equal(analyzeProjectBundle(sensor).incomplete,false);
});

test('Restore returns the full project score and does not migrate an unbacked file', t => {
  const dir = copyFixture(t,adas);
  const write = JSON.parse(run(['fix',dir,'--write','--json']).stdout);
  const restore = JSON.parse(run(['fix',dir,'--restore','--json']).stdout);
  assert.deepEqual(restore.before,write.after);
  assert.deepEqual(restore.after,write.before);
  const a = path.join(dir,adas.sourceName);
  run(['fix',a,'--write']);
  const only = JSON.parse(run(['fix',dir,'--restore','--json']).stdout);
  assert.equal(only.changedFiles,1);
  assert.equal(only.files.length,4);
  assert.ok(only.unifiedDiff.includes(adas.sourceName));
  assert.ok(!only.unifiedDiff.includes(adas.buildfileName));
  assert.equal(only.after.overallScore,8);
  assert.match(run(['fix',dir,'--restore'],1).stderr,/No backups/);
});

test('The export command rejects an alias of the input instead of bypassing the backup contract', t => {
  const dir = inTemp(t);
  const file = path.join(dir,'original.build'), alias = path.join(dir,'other.build');
  fs.writeFileSync(file,adas.buildfile);
  assert.match(run(['migrate',file,'--write',file],1).stderr,/in-place/);
  fs.linkSync(file,alias);
  assert.match(run(['migrate',file,'--write',alias],1).stderr,/in-place/);
  assert.equal(read(file),adas.buildfile);
});

test('The ADAS patch packages the separate linker and waits for the interface after socket startup', () => {
  const p = planFix(adas.buildfile,adas.buildfileName);
  assert.ok(p.before.findings.some(f => f.id === 'QNX8_RUNTIME_LINKER' && f.fixable));
  assert.match(p.fixedSource,/^\/usr\/lib\/ldqnx-64\.so\.2=ldqnx-64\.so\.2$/m);
  assert.doesNotMatch(p.fixedSource,/ldqnx-64\.so\.2=.*libc/);
  assert.match(p.fixedSource,/waitfor \/dev\/socket 5\n\s+if_up -p em0\n\s+ifconfig em0/);
  assert.match(p.fixedSource,/^if_up$/m);
  assert.equal(p.after.diff.changedLines,0);
});

test('Startup conversion handles OFW and USB controls and preserves other stack options', () => {
  const text = '[+script] .script = {\n io-sock -m usb -o npnp_ofw,npnp_usb,usb_stack=/dev/io-usb/io-usb,prefix=/alt\n}';
  const p = planFix(text,'dev.build');
  assert.match(p.fixedSource,/qnx\.pnp\.ofw="0"/);
  assert.match(p.fixedSource,/qnx\.pnp\.usb="0"/);
  assert.match(p.fixedSource,/qnx\.usb_stack_path="\/dev\/io-usb\/io-usb"/);
  assert.match(p.fixedSource,/-o prefix=\/alt/);
  assert.doesNotMatch(p.fixedSource,/-m pci/);
  assert.equal(p.after.diff.changedLines,0);
  const advanced = '[+script] .script = {\n io-sock -m pci -o config=/etc/io-sock.cfg,netisr_threads=3\n waitfor /dev/socket 5\n}';
  assert.equal(planFix(advanced,'manual.build').fixedSource,advanced);
});

test('System cannot bankrupt and a child critical threshold follows its selected priority', () => {
  const cfg = defaultApsConfig('adas');
  assert.equal(cfg.partitions[0].criticalMs, null);
  cfg.partitions[2].criticalMs = 2;
  cfg.partitions[2].priority = 47;
  const snippets = exportApsConfig(cfg);
  for (const text of [snippets.commands, snippets.mkifs]) {
    assert.doesNotMatch(text,/aps modify -B [0-9]+ System/);
    assert.match(text,/aps modify -P 47 sensor_fusion/);
  }
  assert.match(snippets.qnx8,/\[pri=63f\] can_ist/);
  assert.equal(simulateAps(cfg).partitions[0].bankruptcies,0);
  cfg.partitions[0].criticalMs = 5;
  assert.throws(() => simulateAps(cfg),/unlimited critical time/);
});

test('A mutex boost preserves owner billing until its CPU allocation is depleted', () => {
  const off = simulateAps({ scenario:'medical', inherit:true, isolation:false });
  assert.equal(off.partitions[3].totalUs,8*900);
  assert.equal(off.partitions[1].totalUs,8*450);
  assert.ok(off.timeline.filter(s => s.inherited).every(s => s.partition === 'telemetry_log'));
  const on = simulateAps({ scenario:'medical' });
  const borrowed = on.timeline.filter(s => s.inherited && s.partition === 'critical_ctrl');
  assert.ok(borrowed.length > 0);
  assert.equal(on.timeline.find(s => s.inherited).partition,'telemetry_log');
  assert.equal(on.partitions[3].totalUs + borrowed.reduce((sum,s) => sum+s.durationUs,0),8*900);
});

test('Exercise checks resist deleted dependencies, extra policy grants and reordered evidence', () => {
  const [build,policy,replay] = CODELAB_MODULES;
  assert.equal(verifyLab(build,build.solution.replace('\nslogger2\n','\n')).passed,false);
  assert.equal(verifyLab(build,build.solution.replace('    waitfor /dev/socket','    ifconfig em0 up\n    waitfor /dev/socket')).passed,false);
  assert.equal(verifyLab(policy,policy.solution + '\nallow extra_t self:ability setuid;').passed,false);
  assert.equal(verifyLab(policy,policy.solution.replace('nonroot','') + '\nallow adas_can_t self:ability nonroot;').passed,false);
  const swapped = replay.solution.split('\n');
  [swapped[3],swapped[4]] = [swapped[4],swapped[3]];
  assert.equal(verifyLab(replay,swapped.join('\n')).passed,false);
});

test('The documented 7.1 armle-v7 .boot form upgrades without touching literal text', () => {
  const example = '[virtual=armle-v7,raw] .boot = {\n startup-example\n procnto-smp-instr\n}\n[+script] init = {\n display_msg "[virtual=x86,raw]"\n}\n';
  const p = planFix(example,'device.build');
  assert.equal(p.before.metadata.architecture,'armle-v7');
  assert.equal(p.before.metadata.isInstrumentedKernel,true);
  assert.equal(p.after.metadata.architecture,'aarch64le');
  assert.match(p.fixedSource,/display_msg "\[virtual=x86,raw\]"/);
  assert.equal(p.after.diff.changedLines,0);
  assert.equal(analyzeBuildfile('[+script] startup-script').counts.critical,0);
});

test('Incomplete sections and statements never produce automatic edits or SARIF replacements', () => {
  const samples = [
    ['demo.build','[+script] .script = {\n  io-pkt-v6-hc -d em\n','QNX8_UNCLOSED_SECTION'],
    ['demo.secpol','type a_t;\nallow a_t self:ability { interruptevent:48 * ;','SECPOL_INCOMPLETE_STATEMENT'],
    ['demo.secpol','type a_t;\nallow a_t self:ability interrupt:48','SECPOL_INCOMPLETE_STATEMENT'],
    ['demo.secpol','type a_t\nallow a_t self:ability interrupt:48;','SECPOL_INCOMPLETE_STATEMENT'],
  ];
  for (const [filename,source,id] of samples) {
    const p = planFix(source,filename);
    assert.equal(p.changed,false);
    assert.equal(p.fixedSource,source);
    assert.ok(p.before.findings.some(f => f.id === id && f.severity === 'critical'));
    const scan = validateSARIF(toSarif([p]));
    assert.ok(scan.results.every(r => !r.fixes));
  }
});

test('The C fixer leaves comparison results, multi-declarators and ABI-sensitive declarations for manual review', () => {
  const src = [
    'int rcvid = MsgReceive(ch, &msg, n, 0), other = 3;',
    'int status = MsgReceive(ch, &msg, n, 0) == -1;',
    'int rcvid_array[4];', 'unsigned int rcvid;', 'int rcvid, more;',
    'int rcvid_t;', 'int rcvid_from(int chid);',
  ].join('\n');
  const p = planFix(src,'manager.c');
  assert.equal(p.fixedSource,src);
  assert.ok(p.before.counts.critical > 0);
  assert.ok(p.before.findings.every(f => !f.fixable));
  assert.match(scanPortingSource('int reply = MsgReceivev_r(ch, iov, n, 0);').fixedSource,/rcvid_t reply/);
  assert.equal(scanPortingSource('LDLIBS += -Wl,-Bstatic -lother -Wl,-Bdynamic -lsocket','common.mk').counts.critical,0);
});

test('CPU migration, invalid IDs and missing dispatch samples cannot invent timing evidence', () => {
  const csv = 'time_us,cpu,pid,tid,thread,prio,event\n0,0,1,1,worker,42,THRUNNING\n5,1,1,1,worker,42,THRUNNING\n15,1,1,1,worker,42,THRECEIVE';
  const profile = analyzeTrace(csv);
  assert.equal(profile.threads[0].runUs,15);
  assert.deepEqual(profile.intervals.map(s => [s.cpu,s.durationUs]),[[0,5],[1,10]]);
  assert.equal(profile.summary.dispatchSamples,0);
  assert.equal(profile.threads[0].dispatchSamples,0);
  assert.equal(parseTraceLog(csv.replace('5,1,1,1','5,bad,1,1')).length,2);
  assert.equal(analyzeTrace('time_us,event\n1,THREADY').grade,'NO_DATA');
  assert.equal(analyzeTrace('time_us,event\n1,THREADY\n1,THRUNNING').summary.dispatchSamples,1);
  assert.equal(analyzeTrace('TRACE_CYCLES_PER_SEC:: 1000000\nt:0x1 CPU:01 USER :MSG text="THRUNNING"').eventCount,0);
});

test('The pump lab computes its next dispatch window from edited event times', () => {
  const starter = CODELAB_MODULES[2].starter;
  const result = verifyLab(3,starter.replace('1110,','1120,'));
  assert.match(result.hint,/1120.*1220/);
  assert.equal(result.passed,false);
  assert.equal(verifyLab(3,CODELAB_MODULES[2].solution).hint,'');
});

test('Release evidence stays in sync with the CLI, the simulator and the written walkthrough', () => {
  const readme = read('README.md');
  const inputs = [adas,pump,sensor].map(b => analyzeProjectBundle(b));
  assert.deepEqual(inputs.map(x => [x.overallScore,x.totals.critical]),[[8,10],[74,2],[100,0]]);
  const result = fixSummary(plansFor(adas));
  assert.equal(result.after.overallScore,58);
  assert.ok(readme.includes('8 → 58') && readme.includes('10 → 2'));
  for (const scenario of Object.keys(SCENARIOS)) {
    const { before, after } = compareAps({scenario});
    const pair = key => [before,after].map(r => r.summary[key].toLocaleString('en-US')).join(' → ');
    assert.ok(readme.includes('| ' + pair('deadlineMisses') + ' | ' + pair('p99ReadyUs') + ' µs |'));
  }
  for (const doc of ['README.md','docs/CODELAB.md']) {
    const body = read(doc);
    for (const lab of CODELAB_MODULES) assert.ok(body.includes('#codelab/' + lab.step + ')'));
  }
});

test('READY intervals retain timing and source lines separately from CPU usage and mutex blocking', () => {
  const profile = analyzeTrace(pump.trace);
  const waits = profile.intervals.filter(s => s.state === 'READY');
  assert.deepEqual(waits.map(w => w.durationUs),[12,870]);
  const [blocked] = profile.intervals.filter(s => s.state === 'BLOCKED_MUTEX');
  assert.equal(waits[1].startUs,blocked.endUs);
  assert.equal(waits[1].endUs,1980);
  assert.deepEqual(waits.map(w => [w.readyLine,w.dispatchLine]),[[3,4],[17,18]]);
  const billed = profile.threads.reduce((n,t) => n+t.runUs,0);
  const irq = profile.intervals.filter(s => s.state === 'IRQ').reduce((n,s) => n+s.durationUs,0);
  // No CPU owner is recorded between the block at 150 and the dispatch at 165.
  assert.equal(profile.windowUs - billed - irq,15);
  assert.equal(billed,profile.intervals.filter(s => s.state === 'RUNNING').reduce((n,s) => n+s.durationUs,0));
});

test('A replay export can reconstruct both sides exactly from its current configuration', () => {
  for (const scenario of Object.keys(SCENARIOS)) {
    const saved = JSON.parse(JSON.stringify(compareAps({scenario})));
    assert.deepEqual(compareAps(saved.after.config),saved);
  }
});

test('Seeded mixed-budget replays conserve CPU, never run unreleased work and keep deadline counts bounded', () => {
  let seed = 0x717180;
  const random = max => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) % max;
  for (let i = 0; i < 120; i++) {
    const cfg = defaultApsConfig(Object.keys(SCENARIOS)[i%3]);
    const splits = [0,random(101),random(101),random(101),100].sort((a,b) => a-b);
    cfg.policy = ['BASIC','CANCEL_BUDGET','REBOOT'][Math.floor(i/3)%3];
    cfg.inherit = random(2) !== 0;
    cfg.fault = random(3) !== 0;
    for (const [n,p] of cfg.partitions.entries()) {
      p.budgetPct = splits[n+1] - splits[n];
      p.priority = 1 + random(253);
      if (n > 0) p.criticalMs = random(4);
    }
    const result = simulateAps(cfg);
    const jobs = new Map(result.jobs.map(j => [j.id,j]));
    let total = 0;
    for (const s of result.timeline) {
      assert.equal(s.startUs,total);
      assert.ok(s.durationUs > 0);
      if (s.jobId != null) assert.ok(jobs.get(s.jobId).releaseUs <= s.startUs);
      total += s.durationUs;
    }
    assert.equal(total,result.durationUs);
    assert.equal(result.partitions.reduce((n,p) => n+p.totalUs,result.summary.idleUs),total);
    assert.equal(result.jobs.reduce((n,j) => n+j.workUs-j.remaining,result.summary.idleUs),total);
    assert.ok(result.summary.deadlineMisses <= result.summary.deadlines);
    assert.equal(result.partitions[0].bankruptcies,0);
    assert.ok(result.waits.every(w => w.latencyUs >= 0));
    if (result.halted) assert.equal(cfg.policy,'REBOOT');
  }
});
