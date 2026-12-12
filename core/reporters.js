import { resultsOf, scoreOf, summarize } from './fixer.js';

const levels = { critical: 'error', high: 'warning', medium: 'warning', info: 'note' };
const repo = 'https://github.com/webinstudio-plugins/qnxscope';
export const SARIF_SCHEMA = 'https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json';
const traceTitles = {
  RTOS_HIGH_DISPATCH_LATENCY: 'High ready-to-run latency',
  RTOS_PRIORITY_INVERSION: 'Possible mutex priority inversion',
  RTOS_ISR_LATENCY_SPIKE: 'Long interrupt interval',
  RTOS_IRQ_STORM: 'Closely spaced interrupts on one CPU',
  RTOS_APS_BUDGET_OVERRUN: 'Observed CPU share exceeds the annotated budget',
};
const location = f => f.line || 1;
const detail = f => [f.title, f.message, f.remediation].filter(Boolean).join('\n');
const uri = file => file.replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/');
const sarifText = s => s.replace(/[{}]/g, '$&$&');

// Consecutive changed rows form one replacement. Columns are UTF-16 code units and
// the end coordinate is exclusive, including any deleted line terminator.
function replacements(hunks) {
  const edits = [];
  let line = 1, column = 1, edit;
  for (const row of hunks) {
    if (row.type === 'context') edit = null;
    else if (!edit) {
      edit = {
        deletedRegion: { startLine: line, startColumn: column, endLine: line, endColumn: column },
        insertedContent: { text: '' },
      };
      edits.push(edit);
    }
    if (row.type === 'add') edit.insertedContent.text += row.text + row.eol;
    else {
      if (row.eol) { line++; column = 1; }
      else column += row.text.length;
      if (edit) Object.assign(edit.deletedRegion, { endLine: line, endColumn: column });
    }
  }
  return edits;
}

export function toSarif(plans) {
  const rules = [], results = [];
  const ruleIndices = new Map();
  for (const plan of plans) {
    const artifactLocation = { uri: uri(plan.filename) };
    const fix = plan.changed && {
      description: { text: 'Review and apply all coupled QNXScope migration edits in this file together.' },
      artifactChanges: [{ artifactLocation, replacements: replacements(plan.diff.hunks) }],
    };
    for (const f of resultsOf(plan.before)) {
      if (!ruleIndices.has(f.id)) {
        ruleIndices.set(f.id, rules.length);
        rules.push({
          id: f.id,
          shortDescription: { text: traceTitles[f.id] ?? f.title },
          defaultConfiguration: { level: levels[f.severity] },
          properties: { tags: ['qnx', plan.kind] },
        });
      }
      const result = {
        ruleId: f.id, ruleIndex: ruleIndices.get(f.id), level: levels[f.severity],
        message: { text: sarifText(detail(f)) },
        locations: [{ physicalLocation: { artifactLocation, region: { startLine: location(f) } } }],
        properties: { severity: f.severity, ...(f.timeUs != null ? { timeUs: f.timeUs } : {}) },
      };
      if (fix && f.fixable) result.fixes = [fix];
      results.push(result);
    }
  }
  return {
    $schema: SARIF_SCHEMA, version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'QNXScope', semanticVersion: '2.0.0', informationUri: repo, rules } },
      columnKind: 'utf16CodeUnits', results,
    }],
  };
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;', '\n': '&#10;', '\t': '&#9;' };
function xml(text) {
  return String(text).replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\uFFFD')
    .replace(/[&<>"'\r\n\t]/g, ch => entities[ch]);
}

// Test failure follows the critical release gate. Other findings remain visible
// as testcase output. Names are unique even for multiple diagnostics on a line.
export function toJUnit(plans) {
  const cases = [];
  let failures = 0;
  for (const p of plans) {
    const rows = resultsOf(p.before);
    const attr = `classname="QNXScope.${p.kind}" file="${xml(p.filename)}" time="0"`;
    if (!rows.length) cases.push(`    <testcase ${attr} name="${xml(p.filename)} · clean"/>`);
    rows.forEach((f, i) => {
      const name = `${p.filename} L${location(f)} · ${f.id} #${i + 1}`;
      const msg = xml(`[${f.severity}] ${detail(f)}`);
      const failure = f.severity === 'critical';
      if (failure) failures++;
      const content = failure ? `<failure type="${xml(f.id)}" message="${xml(f.title)}">${msg}</failure>` : `<system-out>${msg}</system-out>`;
      cases.push(`    <testcase ${attr} name="${xml(name)}" line="${location(f)}">${content}</testcase>`);
    });
  }
  const counts = `tests="${cases.length}" failures="${failures}" errors="0" skipped="0" time="0"`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="QNXScope" ${counts}>`,
    `  <testsuite name="QNX OS 8.0 readiness" ${counts}>`,
    ...cases, '  </testsuite>', '</testsuites>',
  ].join('\n');
}

function md(value) {
  return String(value).replace(/\s+/g, ' ').replace(/[&<>|`\\[\]*@]/g, ch => `&#${ch.codePointAt(0)};`);
}

export function toMarkdown(plans) {
  const { overallScore, verdict, totals } = summarize(plans);
  const out = [
    `## QNXScope 8.0 · \`${verdict}\``, '',
    `**${overallScore}/100** readiness · **${totals.critical} critical** · ${totals.high} high · ${totals.findings} total · ${plans.length} files`, '',
    '| File | Score | Critical | Findings |', '| --- | ---: | ---: | ---: |',
  ];
  for (const p of plans.slice(0, 25)) {
    const issues = resultsOf(p.before);
    out.push(`| ${md(p.filename)} | ${scoreOf(p.before)}/100 | ${issues.filter(f => f.severity === 'critical').length} | ${issues.length} |`);
  }
  if (plans.length > 25) out.push('', `_${plans.length - 25} more files in the full report._`);
  const rows = plans.flatMap(p => resultsOf(p.before).map(f => ({ file: p.filename, f })));
  const rank = severity => Object.keys(levels).indexOf(severity);
  rows.sort((a, b) => rank(a.f.severity) - rank(b.f.severity));
  if (rows.length) {
    out.push('', '### Review first', '', '| Severity | Rule | Location | Action |', '| --- | --- | --- | --- |');
    for (const { file, f } of rows.slice(0, 10)) {
      out.push(`| ${f.severity} | \`${f.id}\` | ${md(file)}#L${location(f)} | ${md(f.remediation)} |`);
    }
    if (rows.length > 10) out.push('', `_Showing 10 of ${rows.length} findings. See SARIF or JUnit for details._`);
  } else out.push('', 'No findings in the scanned inputs.');
  return out.join('\n');
}

export function formatReport(plans, format) {
  if (format === 'sarif') return JSON.stringify(toSarif(plans), null, 2);
  if (format === 'junit') return toJUnit(plans);
  if (format === 'markdown') return toMarkdown(plans);
  throw new Error(`Unsupported format: ${format}`);
}
