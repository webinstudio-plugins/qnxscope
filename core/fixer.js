import { analyzeBuildfile } from './buildfile_analyzer.js';
import { analyzeSecpol } from './secpol_analyzer.js';
import { scanPortingSource } from './port_scanner.js';
import { analyzeTrace } from './trace_analyzer.js';
import { buildUnifiedDiff } from './diff.js';

export const analyzers = {
  buildfile: analyzeBuildfile,
  secpol: analyzeSecpol,
  source: scanPortingSource,
  trace: analyzeTrace,
};

export function fileKind(filename) {
  const base = filename.split(/[\\/]/).at(-1);
  if (/\.build$/i.test(base)) return 'buildfile';
  if (/\.secpol$/i.test(base)) return 'secpol';
  if (/\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx|mk)$/i.test(base) || /^makefile$/i.test(base)) return 'source';
  if (/\.(?:csv|trace|txt)$/i.test(base) && !/^(?:CMakeLists|readme|license|notice|requirements)\.txt$/i.test(base)) return 'trace';
  return null;
}

export const resultsOf = report => report.findings ?? report.anomalies;
export const scoreOf = report => report.readinessScore ?? report.securityScore ?? report.healthScore ?? report.portScore;

// Planning is pure. Only the host CLI decides whether a reviewed plan may be written.
export function planFix(source, filename, kind = fileKind(filename), report = null) {
  if (!Object.hasOwn(analyzers, kind)) throw new Error(`Unsupported input: ${filename}`);
  const before = report ?? analyzers[kind](source, filename);
  const fixedSource = before.migratedSource ?? before.fixedSource ?? source;
  const changed = source !== fixedSource;
  const after = changed ? analyzers[kind](fixedSource, filename) : before;
  const diff = before.diff ?? (changed ? buildUnifiedDiff(source, fixedSource, filename) : { changedLines: 0, unifiedText: '', hunks: [] });
  return { kind, filename, source, fixedSource, before, after, changed, diff };
}

export function summarize(plans, stage = 'before') {
  const findings = plans.flatMap(p => resultsOf(p[stage]));
  const totals = {
    critical: findings.filter(f => f.severity === 'critical').length,
    high: findings.filter(f => f.severity === 'high').length,
    findings: findings.length,
  };
  const scores = plans.map(p => scoreOf(p[stage])).filter(Number.isFinite);
  const overallScore = scores.length ? Math.round(scores.reduce((sum, v) => sum + v, 0) / scores.length) : 0;
  const incomplete = !scores.length || plans.some(p => p[stage].grade === 'NO_DATA');
  const verdict = totals.critical ? 'BLOCK_RELEASE' : incomplete ? 'NO_DATA' : totals.high ? 'NEEDS_REVIEW' : 'QNX8_VERIFIED';
  return { overallScore, verdict, totals };
}

export function fixSummary(plans) {
  return {
    before: summarize(plans), after: summarize(plans, 'after'),
    changedFiles: plans.filter(p => p.changed).length,
    files: plans.map(p => ({
      filename: p.filename, changed: p.changed, changedLines: p.diff.changedLines,
      before: scoreOf(p.before), after: scoreOf(p.after),
      remainingCritical: resultsOf(p.after).filter(f => f.severity === 'critical')
        .map(f => ({ id: f.id, line: f.line, fixable: !!f.fixable })),
    })),
    unifiedDiff: plans.map(p => p.diff.unifiedText).join(''),
  };
}
