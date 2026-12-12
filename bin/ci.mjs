// GitHub composite action adapter. One snapshot produces all reports, even on a blocked run.
import fs from 'node:fs';
import path from 'node:path';
import { loadPlans } from './files.mjs';
import { summarize } from '../core/fixer.js';
import { formatReport } from '../core/reporters.js';

const env = process.env;
const target = env.QNXSCOPE_TARGET || '.';
const relative = path.relative(fs.realpathSync('.'), fs.realpathSync(target));
if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
  throw new Error('Action target must be inside the checkout.');
}
const plans = loadPlans(target);
const dir = fs.mkdtempSync(path.join(env.RUNNER_TEMP, 'qnxscope-'));
const outputs = [];
for (const [format, ext] of [['sarif','sarif'], ['junit','xml'], ['markdown','md']]) {
  const file = path.join(dir, 'qnxscope.' + ext);
  const text = formatReport(plans, format) + '\n';
  fs.writeFileSync(file, text);
  outputs.push(format + '=' + file);
  if (format === 'markdown') fs.appendFileSync(env.GITHUB_STEP_SUMMARY, text);
}
const { overallScore, verdict, totals } = summarize(plans);
outputs.push('exit-code=' + (totals.critical ? 2 : 0), 'score=' + overallScore);
fs.appendFileSync(env.GITHUB_OUTPUT, outputs.join('\n') + '\n');
console.log(`QNXScope · ${verdict} · ${overallScore}/100 · ${totals.critical} critical`);
