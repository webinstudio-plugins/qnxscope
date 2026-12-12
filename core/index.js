import { summarize } from './fixer.js';
export { planFix, fixSummary, fileKind, summarize } from './fixer.js';
export { simulateAps, compareAps, exportApsConfig, defaultApsConfig, SCENARIOS, POLICIES, PARTITIONS } from './aps_simulator.js';
export { toSarif, toJUnit, toMarkdown, formatReport } from './reporters.js';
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
  const buildReport = buildfile?.trim() ? analyzeBuildfile(buildfile, buildfileName) : null;
  const secpolReport = secpol?.trim() ? analyzeSecpol(secpol, secpolName) : null;
  const traceReport = trace?.trim() ? analyzeTrace(trace, traceName) : null;
  const portReport = source?.trim() ? scanPortingSource(source, sourceName) : null;
  const toolchain = generateToolchainBundle({
    arch: buildReport?.metadata?.architecture && buildReport.metadata.architecture.includes('x86') ? 'x86_64' : arch,
    projectName: name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'qnx8_app',
    instrumented: buildReport?.metadata?.isInstrumentedKernel ?? true,
  });

  const reports = { buildReport, secpolReport, traceReport, portReport };
  const plans = Object.values(reports).filter(Boolean).map(before => ({ before }));
  const summary = summarize(plans);
  const incomplete = plans.length < 4 || traceReport?.grade === 'NO_DATA';
  if (incomplete && !summary.totals.critical) summary.verdict = 'NO_DATA';
  return { name, ...summary, incomplete, ...reports, toolchain };
}
