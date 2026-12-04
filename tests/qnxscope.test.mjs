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
