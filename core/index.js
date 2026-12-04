import { analyzeBuildfile } from './buildfile_analyzer.js';
import { analyzeSecpol } from './secpol_analyzer.js';
import { analyzeTrace } from './trace_analyzer.js';
import { scanPortingSource, generateToolchainBundle } from './port_scanner.js';

export { analyzeBuildfile, buildUnifiedDiff, BUILDFILE_RULES } from './buildfile_analyzer.js';
export { analyzeSecpol, SECPOL_RULES } from './secpol_analyzer.js';
export { analyzeTrace, parseTraceLog } from './trace_analyzer.js';
export { scanPortingSource, generateToolchainBundle, PORT_RULES } from './port_scanner.js';

/**
 * Run a full 4-pillar QNX OS 8.0 readiness audit across buildfile, secpol, trace, and C/C++ source.
 */
export function analyzeProjectBundle({
  name = 'QNX 8.0 Workspace',
  buildfile = '',
  buildfileName = 'system.build',
  secpol = '',
  secpolName = 'policy.secpol',
  trace = '',
  traceName = 'traceprinter.csv',
  source = '',
  sourceName = 'main.c',
  arch = 'aarch64le',
}) {
  const buildReport = buildfile ? analyzeBuildfile(buildfile, buildfileName) : null;
  const secpolReport = secpol ? analyzeSecpol(secpol, secpolName) : null;
  const traceReport = trace ? analyzeTrace(trace, traceName) : null;
  const portReport = source ? scanPortingSource(source, sourceName) : null;
  const toolchain = generateToolchainBundle({
    arch: buildReport?.metadata?.architecture && buildReport.metadata.architecture.includes('x86') ? 'x86_64' : arch,
    projectName: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    instrumented: buildReport?.metadata?.isInstrumentedKernel ?? true,
  });

  const scores = [
    buildReport?.readinessScore,
    secpolReport?.securityScore,
    traceReport?.healthScore,
    portReport?.portScore,
  ].filter((v) => typeof v === 'number');

  const overallScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 100;

  const criticalTotal =
    (buildReport?.counts.critical || 0) +
    (secpolReport?.counts.critical || 0) +
    (traceReport?.anomalies.filter((a) => a.severity === 'critical').length || 0) +
    (portReport?.counts.critical || 0);

  const highTotal =
    (buildReport?.counts.high || 0) +
    (secpolReport?.counts.high || 0) +
    (traceReport?.anomalies.filter((a) => a.severity === 'high').length || 0) +
    (portReport?.counts.high || 0);

  return {
    name,
    overallScore,
    verdict: criticalTotal > 0 ? 'BLOCK_RELEASE' : highTotal > 0 ? 'NEEDS_REVIEW' : 'QNX8_VERIFIED',
    totals: {
      critical: criticalTotal,
      high: highTotal,
      findings:
        (buildReport?.counts.total || 0) +
        (secpolReport?.counts.total || 0) +
        (traceReport?.anomalies.length || 0) +
        (portReport?.counts.total || 0),
    },
    buildReport,
    secpolReport,
    traceReport,
    portReport,
    toolchain,
  };
}
