#!/usr/bin/env node
/**
 * QNXScope 8.0 — Cross-Platform Host CLI (Windows / macOS / Linux)
 * Static analyzer, 7.1 -> 8.0 migrator, secpol auditor, SAT trace profiler, and CMake toolchain generator for QNX OS 8.0.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  analyzeBuildfile,
  analyzeSecpol,
  analyzeTrace,
  scanPortingSource,
  generateToolchainBundle,
  analyzeProjectBundle,
} from '../core/index.js';

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
};

function badge(sev) {
  if (sev === 'critical') return `${C.red}[CRITICAL]${C.reset}`;
  if (sev === 'high') return `${C.yellow}[HIGH]${C.reset}`;
  if (sev === 'medium') return `${C.cyan}[MEDIUM]${C.reset}`;
  return `${C.gray}[INFO]${C.reset}`;
}

function verdictColor(verdict) {
  if (verdict === 'QNX8_VERIFIED' || verdict === 'READY' || verdict === 'HARDENED' || verdict === 'DETERMINISTIC' || verdict === 'QNX8_CLEAN') {
    return `${C.green}${verdict}${C.reset}`;
  }
  if (verdict === 'BLOCK_RELEASE' || verdict === 'BLOCKED' || verdict === 'NON_COMPLIANT' || verdict === 'DEADLINE_RISK' || verdict === 'BREAKING_CHANGES') {
    return `${C.red}${verdict}${C.reset}`;
  }
  return `${C.yellow}${verdict}${C.reset}`;
}

function usage() {
  console.log(`
${C.bold}QNXScope 8.0${C.reset} — Host-side Static Analyzer, Migrator & RTOS Profiler for QNX OS 8.0

${C.bold}Usage:${C.reset}
  qnxscope audit <dir> [--json] [--fail-on-critical]      Full 4-pillar audit of a QNX project folder
  qnxscope migrate <file.build> [--write <out>] [--json]  Audit mkifs .build file & emit QNX 8.0 unified diff
  qnxscope secpol <file.secpol> [--json]                  Validate QNX 8.0 security policy & emit secpolcompile cmd
  qnxscope trace <trace.csv|txt> [--json]                 Analyze tracelogger/traceprinter RTOS jitter & inversions
  qnxscope port <file.c|cpp|mk> [--json]                  Scan C/C++/Makefile for QNX 7.1 -> 8.0 breaking changes
  qnxscope toolchain [--arch aarch64le|x86_64] [--out <dir>]  Generate QNX SDP 8.0 CMake toolchain & QEMU script
`);
}

function findFirstByExt(dir, exts, excludeNames = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
  for (const ext of exts) {
    for (const e of entries) {
      const lower = e.name.toLowerCase();
      if (excludeNames.includes(lower)) continue;
      if (lower.endsWith(ext)) {
        return path.join(dir, e.name);
      }
    }
  }
  return null;
}

function printFindings(label, items) {
  console.log(`\n${C.bold}${label}${C.reset} (${items.length})`);
  if (!items.length) {
    console.log(`  ${C.green}✓ No issues found.${C.reset}`);
    return;
  }
  for (const f of items) {
    const loc = f.line ? `L${f.line}` : f.timeUs !== undefined ? `t=${f.timeUs}us` : '-';
    console.log(`  ${badge(f.severity)} ${C.bold}${f.id}${C.reset} (${loc}) — ${f.title}`);
    if (f.message) console.log(`      ${C.dim}${f.message}${C.reset}`);
    if (f.remediation) console.log(`      ${C.cyan}Fix:${C.reset} ${f.remediation}`);
  }
}

const args = process.argv.slice(2);
const cmd = args[0];
const asJson = args.includes('--json');
const failOnCritical = args.includes('--fail-on-critical');

if (!cmd || cmd === '--help' || cmd === '-h') {
  usage();
  process.exit(0);
}

try {
  if (cmd === 'audit') {
    const targetDir = args[1];
    if (!targetDir || !fs.existsSync(targetDir)) {
      console.error(`Error: Directory not found: ${targetDir || '(missing)'}`);
      process.exit(1);
    }
    const buildPath = findFirstByExt(targetDir, ['.build']);
    const secpolPath = findFirstByExt(targetDir, ['.secpol']);
    const tracePath = findFirstByExt(targetDir, ['.csv', '.trace', '.txt'], ['cmakelists.txt', 'readme.txt', 'license.txt']);
    const srcPath = findFirstByExt(targetDir, ['.c', '.cpp', '.cc', '.h', '.mk']);

    const report = analyzeProjectBundle({
      name: path.basename(path.resolve(targetDir)),
      buildfile: buildPath ? fs.readFileSync(buildPath, 'utf8') : '',
      buildfileName: buildPath ? path.basename(buildPath) : 'system.build',
      secpol: secpolPath ? fs.readFileSync(secpolPath, 'utf8') : '',
      secpolName: secpolPath ? path.basename(secpolPath) : 'policy.secpol',
      trace: tracePath ? fs.readFileSync(tracePath, 'utf8') : '',
      traceName: tracePath ? path.basename(tracePath) : 'trace.csv',
      source: srcPath ? fs.readFileSync(srcPath, 'utf8') : '',
      sourceName: srcPath ? path.basename(srcPath) : 'main.c',
    });

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n${C.bold}QNXScope 8.0 Audit Report${C.reset} — ${report.name}`);
      console.log(`Verdict: ${verdictColor(report.verdict)}  |  Overall Score: ${C.bold}${report.overallScore}/100${C.reset}  |  Critical: ${report.totals.critical}  |  High: ${report.totals.high}`);
      if (report.buildReport) {
        console.log(`  • Buildfile (${report.buildReport.metadata.filename}): ${report.buildReport.readinessScore}/100 (${verdictColor(report.buildReport.grade)}) — arch=${report.buildReport.metadata.architecture}, net=${report.buildReport.metadata.networkStack}`);
        printFindings('mkifs Buildfile Diagnostics', report.buildReport.findings);
      }
      if (report.secpolReport) {
        console.log(`\n  • Security Policy (${report.secpolReport.filename}): ${report.secpolReport.securityScore}/100 (${verdictColor(report.secpolReport.grade)})`);
        printFindings('secpol Diagnostics', report.secpolReport.findings);
      }
      if (report.traceReport) {
        const s = report.traceReport.summary;
        console.log(`\n  • SAT RTOS Trace (${report.traceReport.filename}): ${report.traceReport.healthScore}/100 (${verdictColor(report.traceReport.grade)}) — p50=${s.p50LatencyUs}us p95=${s.p95LatencyUs}us max=${s.maxLatencyUs}us inversions=${s.priorityInversions}`);
        printFindings('RTOS Scheduling Anomalies', report.traceReport.anomalies);
      }
      if (report.portReport) {
        console.log(`\n  • C/C++ Source (${report.portReport.filename}): ${report.portReport.portScore}/100 (${verdictColor(report.portReport.grade)})`);
        printFindings('QNX 7.1 -> 8.0 Porting Findings', report.portReport.findings);
      }
    }

    if (failOnCritical && report.totals.critical > 0) {
      process.exit(2);
    }
  } else if (cmd === 'migrate') {
    const file = args[1];
    if (!file || !fs.existsSync(file)) {
      console.error(`Error: Buildfile not found: ${file || '(missing)'}`);
      process.exit(1);
    }
    const report = analyzeBuildfile(fs.readFileSync(file, 'utf8'), path.basename(file));
    const writeIdx = args.indexOf('--write');
    if (writeIdx !== -1 && args[writeIdx + 1]) {
      fs.writeFileSync(args[writeIdx + 1], report.migratedSource, 'utf8');
    }
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n${C.bold}QNXScope mkifs Migrator${C.reset} — ${report.metadata.filename}`);
      console.log(`Score: ${report.readinessScore}/100 (${verdictColor(report.grade)})  |  Changed Lines: ${report.diff.changedLines}`);
      printFindings('Diagnostics', report.findings);
      console.log(`\n${C.bold}Unified Patch Diff (QNX 7.1 -> QNX 8.0):${C.reset}`);
      for (const line of report.diff.unifiedText.split('\n')) {
        if (line.startsWith('+') && !line.startsWith('+++')) console.log(`${C.green}${line}${C.reset}`);
        else if (line.startsWith('-') && !line.startsWith('---')) console.log(`${C.red}${line}${C.reset}`);
        else console.log(`${C.gray}${line}${C.reset}`);
      }
    }
    if (failOnCritical && report.counts.critical > 0) process.exit(2);
  } else if (cmd === 'secpol') {
    const file = args[1];
    if (!file || !fs.existsSync(file)) {
      console.error(`Error: secpol file not found: ${file || '(missing)'}`);
      process.exit(1);
    }
    const report = analyzeSecpol(fs.readFileSync(file, 'utf8'), path.basename(file));
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n${C.bold}QNXScope Security Policy Auditor${C.reset} — ${report.filename}`);
      console.log(`Score: ${report.securityScore}/100 (${verdictColor(report.grade)})  |  Types: ${report.declaredTypes.join(', ') || '(none)'}`);
      console.log(`Host Compile: ${C.cyan}${report.compileCommand}${C.reset}`);
      printFindings('Policy Diagnostics', report.findings);
    }
    if (failOnCritical && report.counts.critical > 0) process.exit(2);
  } else if (cmd === 'trace') {
    const file = args[1];
    if (!file || !fs.existsSync(file)) {
      console.error(`Error: Trace file not found: ${file || '(missing)'}`);
      process.exit(1);
    }
    const report = analyzeTrace(fs.readFileSync(file, 'utf8'), path.basename(file));
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const s = report.summary;
      console.log(`\n${C.bold}QNXScope SAT RTOS Trace Profiler${C.reset} — ${report.filename}`);
      console.log(`Health: ${report.healthScore}/100 (${verdictColor(report.grade)})  |  Events: ${report.eventCount}  |  Window: ${report.windowUs} us  |  CPUs: ${report.cpuCount}`);
      console.log(`Latency: p50=${s.p50LatencyUs}us  p95=${s.p95LatencyUs}us  p99=${s.p99LatencyUs}us  max=${s.maxLatencyUs}us  |  IPC p95=${report.ipcStats.p95Us}us`);
      printFindings('RTOS Anomalies', report.anomalies);
    }
    if (failOnCritical && report.anomalies.some((a) => a.severity === 'critical')) process.exit(2);
  } else if (cmd === 'port') {
    const file = args[1];
    if (!file || !fs.existsSync(file)) {
      console.error(`Error: Source file not found: ${file || '(missing)'}`);
      process.exit(1);
    }
    const report = scanPortingSource(fs.readFileSync(file, 'utf8'), path.basename(file));
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`\n${C.bold}QNXScope QNX 7.1 -> 8.0 Source Porting Scanner${C.reset} — ${report.filename}`);
      console.log(`Score: ${report.portScore}/100 (${verdictColor(report.grade)})`);
      printFindings('Porting Issues', report.findings);
    }
    if (failOnCritical && report.counts.critical > 0) process.exit(2);
  } else if (cmd === 'toolchain') {
    const archIdx = args.indexOf('--arch');
    const arch = archIdx !== -1 && args[archIdx + 1] ? args[archIdx + 1] : 'aarch64le';
    const projIdx = args.indexOf('--name');
    const projectName = projIdx !== -1 && args[projIdx + 1] ? args[projIdx + 1] : 'qnx8_app';
    const bundle = generateToolchainBundle({ arch, projectName });

    const outIdx = args.indexOf('--out');
    if (outIdx !== -1 && args[outIdx + 1]) {
      const outDir = args[outIdx + 1];
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, bundle.cmakeFilename), bundle.cmakeToolchain, 'utf8');
      fs.writeFileSync(path.join(outDir, bundle.qemuFilename), bundle.qemuScript, 'utf8');
      console.log(`${C.green}Generated:${C.reset} ${path.join(outDir, bundle.cmakeFilename)} and ${path.join(outDir, bundle.qemuFilename)}`);
    } else if (asJson) {
      console.log(JSON.stringify(bundle, null, 2));
    } else {
      console.log(`\n${C.bold}=== ${bundle.cmakeFilename} ===${C.reset}\n${bundle.cmakeToolchain}`);
      console.log(`${C.bold}=== ${bundle.qemuFilename} ===${C.reset}\n${bundle.qemuScript}`);
      console.log(`${C.bold}=== Host Build Recipe ===${C.reset}\n${bundle.mkifsSnippet}`);
    }
  } else {
    console.error(`Unknown command: ${cmd}`);
    usage();
    process.exit(1);
  }
} catch (err) {
  console.error(`QNXScope Error: ${err.message}`);
  process.exit(1);
}
