// Filesystem adapter kept out of the shared, browser-safe analysis engines.
import fs from 'node:fs';
import path from 'node:path';
import { buildUnifiedDiff } from '../core/diff.js';
import { randomUUID } from 'node:crypto';
import { fileKind, planFix } from '../core/fixer.js';

const excluded = new Set(['.git', '.svn', '.hg', 'node_modules', 'dist', '.qnxscope-local']);
const backup = file => file + '.qnxscope.bak';
const slash = value => value.split(path.sep).join('/');

export function loadPlans(target, kind, restore = false) {
  if (!target) throw new Error('An input file or project directory is required.');
  const root = path.resolve(target);
  const stat = fs.lstatSync(root);
  if (stat.isSymbolicLink()) throw new Error('Choose a regular file or directory, not a symlink.');
  if (kind && !stat.isFile()) throw new Error(`Expected a file: ${target}`);
  const plans = [];
  function scan(file, isDirectory) {
    if (isDirectory) {
      const entries = fs.readdirSync(file, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const item of entries) {
        if (item.isSymbolicLink() || excluded.has(item.name)) continue;
        if (item.isFile() || item.isDirectory()) scan(path.join(file, item.name), item.isDirectory());
      }
      return;
    }
    const type = kind || fileKind(file);
    if (!type) return;
    const relative = slash(path.relative(process.cwd(), file));
    const name = path.isAbsolute(relative) || relative.startsWith('../')
      ? slash(path.relative(stat.isDirectory() ? root : path.dirname(root), file)) : relative;
    if (/[\x00-\x1f]/.test(name)) throw new Error('Control characters in paths are unsupported.');
    const source = readText(file);
    if (type === 'trace' && stat.isDirectory() && /\.txt$/i.test(file) && !/time_us|THREADY|THRUNNING|TRACE_CYCLES_PER_SEC|INT_ENTR/i.test(source)) return;
    if (!source.trim()) throw new Error(`Empty input: ${name}`);
    const plan = planFix(source, name, type);
    if (plan.before.grade === 'NO_DATA') throw new Error(`No measurable trace intervals in ${name}. Use normalized CSV or decoded traceprinter text.`);
    if (restore && type !== 'trace' && fs.existsSync(backup(file))) {
      const original = readText(backup(file));
      const prior = planFix(original, name, type);
      if (!prior.changed || prior.fixedSource !== source) throw new Error(`Refusing to overwrite later edits: ${name}`);
      Object.assign(plan, { fixedSource: original, changed: true, after: prior.before, diff: buildUnifiedDiff(source, original, name) });
    } else if (restore && plan.changed) {
      // Unbacked files remain in the summary, never in the restore transaction.
      Object.assign(plan, { fixedSource: source, changed: false, after: plan.before, diff: { changedLines: 0, hunks: [], unifiedText: '' } });
    }
    plans.push({ ...plan, file });
  }
  scan(root, stat.isDirectory());
  if (restore && !plans.some(p => p.changed)) throw new Error('No backups to restore.');
  if (!plans.length) throw new Error('No supported inputs found.');
  return plans;
}

function readText(file) {
  if (!fs.lstatSync(file).isFile()) throw new Error(`Expected a regular file: ${file}`);
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0) || !Buffer.from(bytes.toString('utf8')).equals(bytes)) {
    throw new Error(`Only UTF-8 text is supported: ${file}`);
  }
  return bytes.toString('utf8');
}

// Stage the entire batch before renaming anything. Backups are never overwritten.
// If a rename fails, put completed files back and retain backups on recovery errors.
export function writePlans(plans, restore = false) {
  const changes = plans.filter(p => p.changed);
  for (const plan of changes) {
    const stat = fs.lstatSync(plan.file);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error(`Unsafe link: ${plan.filename}`);
    if (!restore && fs.existsSync(backup(plan.file))) throw new Error(`Backup already exists: ${backup(plan.filename)}`);
    if (/\r\n/.test(plan.source) && /(?<!\r)\n/.test(plan.source)) throw new Error(`Review mixed line endings in ${plan.filename} before writing.`);
    if (!restore && planFix(plan.fixedSource, plan.filename, plan.kind, plan.after).changed) {
      throw new Error(`Ambiguous multi-pass fix in ${plan.filename}. Review manually.`);
    }
  }
  const staged = [], committed = [], created = [];
  function stage(plan, text) {
    const tmp = plan.file + '.' + randomUUID() + '.tmp';
    const mode = fs.lstatSync(plan.file).mode & 0o777;
    const fd = fs.openSync(tmp, 'wx', mode);
    staged.push(tmp);
    try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    return tmp;
  }
  try {
    const ready = changes.map(p => ({ plan: p, temp: stage(p, p.fixedSource) }));
    for (const { plan } of ready) {
      if (restore) continue;
      fs.copyFileSync(plan.file, backup(plan.file), fs.constants.COPYFILE_EXCL);
      created.push(backup(plan.file));
    }
    for (const { plan, temp } of ready) {
      if (readText(plan.file) !== plan.source || readText(backup(plan.file)) !== (restore ? plan.fixedSource : plan.source)) {
        throw new Error(`Input changed during fix: ${plan.filename}`);
      }
      fs.renameSync(temp, plan.file);
      committed.push(plan);
    }
  } catch (error) {
    for (const plan of committed.reverse()) fs.renameSync(stage(plan, plan.source), plan.file);
    for (const file of created) fs.unlinkSync(file);
    throw error;
  } finally {
    for (const tmp of staged) fs.rmSync(tmp, { force: true });
  }
  if (restore) for (const p of changes) fs.unlinkSync(backup(p.file));
}
