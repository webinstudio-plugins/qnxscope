import { textBuffer } from './diff.js';
/**
 * QNX OS 8.0 Security Policy (secpol) Static Validator & Hardening Engine
 * Checks QNX 8.0 discontinued abilities (interruptevent), least-privilege violations,
 * and generates exact secpolcompile host build commands.
 */

export const SECPOL_RULES = {
  SECPOL_INCOMPLETE_STATEMENT: {
    id: 'SECPOL_INCOMPLETE_STATEMENT',
    severity: 'critical',
    category: 'Policy Integrity',
    title: 'Policy statement appears incomplete',
  },
  SECPOL_INTERRUPTEVENT_DISCONTINUED: {
    id: 'SECPOL_INTERRUPTEVENT_DISCONTINUED',
    severity: 'critical',
    category: 'QNX 8.0 Breaking Change',
    title: 'Discontinued "interruptevent" ability fails QNX 8.0 secpolcompile',
  },
  SECPOL_WILDCARD_ABILITY: {
    id: 'SECPOL_WILDCARD_ABILITY',
    severity: 'critical',
    category: 'Least Privilege',
    title: 'Wildcard ability placeholder needs an explicit grant list',
  },
  SECPOL_ROOT_ABILITY_BROAD: {
    id: 'SECPOL_ROOT_ABILITY_BROAD',
    severity: 'high',
    category: 'Least Privilege',
    title: 'Sensitive kernel ability (setuid/procmgr/mem_phys) granted without domain scoping',
  },
  SECPOL_UNSCOPED_ATTACH: {
    id: 'SECPOL_UNSCOPED_ATTACH',
    severity: 'medium',
    category: 'Namespace Confinement',
    title: 'Review root or wildcard attachment scope',
  },
  SECPOL_MISSING_TYPE_DECLARATION: {
    id: 'SECPOL_MISSING_TYPE_DECLARATION',
    severity: 'high',
    category: 'Policy Integrity',
    title: 'Policy references a security type not declared with "type <name>;"',
  },
  SECPOL_MISSING_NONROOT_ALLOW: {
    id: 'SECPOL_MISSING_NONROOT_ALLOW',
    severity: 'info',
    category: 'Best Practice',
    title: 'Review which abilities should also apply to non-root processes',
  },
};

const sensitive = new Set(['setuid', 'setgid', 'mem_phys', 'procmgr_event', 'reboot', 'swap', 'channel_connect']);
const builtins = new Set(['default', 'default_rules', 'self']);
const quoteFile = file => /^[a-zA-Z0-9_./][a-zA-Z0-9_./-]*$/.test(file) ? file : "'" + file.replaceAll("'", "'\\''") + "'";

// Parse a conservative subset of the policy language. Collect complete statements so
// braces, comments and line breaks in ability sets don't hide a forbidden ability.
export function analyzeSecpol(source, filename = 'policy.secpol') {
  const { lines, render, source: input } = textBuffer(source);
  const original = lines.join('\n');
  const clean = original.replace(/#[^\n]*/g, s => ' '.repeat(s.length));
  const statements = [...clean.matchAll(/[^;\s][^;]*;/g)];
  const declaredTypes = new Set(), attributes = new Set(), referenced = new Map(), grants = new Map();
  const findings = [], edits = [], prefix = [];
  let nonroot = false;
  const starts = [0];
  for (let i = 0; i < original.length; i++) if (original[i] === '\n') starts.push(i + 1);
  function lineOf(offset) {
    let low = 0, high = starts.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (starts[mid] <= offset) low = mid; else high = mid;
    }
    return low + 1;
  }
  function flag(id, offset, message, remediation, fixable = false) {
    const line = lineOf(offset);
    findings.push({ ...SECPOL_RULES[id], line, snippet: lines[line - 1].trim(), message, remediation, fixable });
  }
  function entry(type) {
    if (!grants.has(type)) grants.set(type, { abilities: [], attachPaths: [], channels: [], isPrivileged: false });
    return grants.get(type);
  }
  function reference(type, pos) {
    if (type && !builtins.has(type) && !attributes.has(type) && !referenced.has(type)) referenced.set(type, pos);
  }
  const tail = clean.slice(clean.lastIndexOf(';') + 1);
  const unfinished = tail.search(/(?:^|\n)\s*(?:allow|allow_attach|type|attribute|ability)\s+/);
  const malformed = statements.filter(({0:text}) => /^(?:type|allow|allow_attach|ability)\s/.test(text) &&
    ((text.match(/\{/g)?.length ?? 0) !== (text.match(/\}/g)?.length ?? 0) ||
     /\n\s*(?:type|allow|allow_attach)\s+\w+/.test(text)));
  if (unfinished >= 0) malformed.push({ index: clean.length - tail.length + tail.search(/\S/) });
  for (const { index } of malformed) {
    flag('SECPOL_INCOMPLETE_STATEMENT', index, 'A statement may have a missing semicolon or unbalanced braces.',
      'Check statement boundaries with secpolcompile. Automatic edits are disabled for this policy.');
  }
  for (const { 0: text } of statements) {
    const decl = text.match(/^(type|attribute)\s+(\w+)\b/);
    if (decl?.[1] === 'attribute') attributes.add(decl[2]);
    else if (decl) { declaredTypes.add(decl[2]); entry(decl[2]); }
  }
  for (const { 0: text, index } of statements) {
    const allow = text.match(/^allow\s+(\w+)\s+(\w+)\s*:\s*(\w+)\s+([\s\S]*);$/);
    const attach = text.match(/^allow_attach\s+(\w+)\s+([\s\S]*);$/);
    const shorthand = text.match(/^ability\s+(\w+)\s+([\s\S]+);$/);
    const type = (allow || attach || shorthand)?.[1];
    if (!type) continue;
    reference(type, index);
    const info = entry(type);
    const end = index + text.length;
    const raw = original.slice(index, end);
    if (attach) {
      const spec = attach[2].trim().replace(/^["']|["']$/g, '');
      info.attachPaths.push(spec);
      const path = spec.split(/\s/)[0];
      if (['/', '/*', '/...', '/dev', '/dev/*', '/dev/...'].includes(path) || /\s\/(?:dev\/)?(?:\*|\.\.\.)\s/.test(spec)) {
        const replace = /^\/(?:dev\/)?(?:\*|\.\.\.)$/.test(spec);
        flag('SECPOL_UNSCOPED_ATTACH', index, `Inspect the scope of ${type}'s attachment at ${path}.`,
          'Choose the exact resource manager path and any necessary channel type.', replace);
        if (replace) {
          prefix.push(`# TODO QNXScope: review allow_attach ${type} /dev/REPLACE_WITH_DEVICE; before enabling.`);
          edits.push([index, end, '']);
        }
      }
      continue;
    }
    if (allow) {
      reference(allow[2], index);
      if (allow[3] === 'channel') info.channels.push(allow[2] + ':' + allow[4].trim());
      if (allow[3] !== 'ability') continue;
    }
    const body = allow ? allow[4] : shorthand[2];
    const at = index + text.length - body.length - 1;
    const tokens = [...body.matchAll(/[^\s{},;]+/g)];
    const abilities = tokens.map(t => t[0]);
    info.abilities.push(...abilities);
    if (abilities.includes('nonroot')) nonroot = true;
    const broad = abilities.filter(v => sensitive.has(v));
    if (broad.length) {
      info.isPrivileged = true;
      flag('SECPOL_ROOT_ABILITY_BROAD', index, `Review unrestricted ${broad.join(', ')} for ${type}.`,
        'Remove unnecessary grants or apply supported subranges. nonroot extends the grant to non-root processes.');
    }
    const changes = [];
    const retained = new Set(abilities.filter(v => !/^interruptevent(?:$|:)/.test(v)));
    let wildcard = false;
    for (const { 0: token, index: offset } of tokens) {
      if (/^interruptevent(?:$|:)/.test(token)) {
        flag('SECPOL_INTERRUPTEVENT_DISCONTINUED', at + offset, `${type} uses a discontinued ability.`,
          'Replace interruptevent with interrupt. Verify required interrupt ranges.', true);
        const next = token.replace(/^interruptevent/, 'interrupt');
        changes.push([at + offset, at + offset + token.length, retained.has(next) ? '' : next]);
        retained.add(next);
      } else if (token === '*' || token === 'all') {
        info.isPrivileged = wildcard = true;
        flag('SECPOL_WILDCARD_ABILITY', at + offset, `${type} requests a wildcard or placeholder grant.`,
          'Remove the placeholder. Enumerate only required, reviewed abilities.', true);
        changes.push([at + offset, at + offset + token.length, '']);
      }
    }
    if (wildcard) prefix.push(`# TODO QNXScope: review allow ${type} self:ability { REQUIRED_ABILITIES }; before enabling.`);
    if (changes.length) {
      let next = raw;
      for (const [start, finish, value] of changes.reverse()) {
        next = next.slice(0, start - index) + value + next.slice(finish - index);
      }
      const kept = next.replace(/#[^\n]*/g, '').replace(/^[^{]*?:\s*ability\s+|^ability\s+\w+\s+/, '')
        .replace(/[{};,]/g, ' ').trim().split(/\s+/).filter(v => v && !['nonroot','noinherit','unlock'].includes(v));
      if (!kept.length) next = raw.match(/#[^\n]*/g)?.join('\n') ?? '';
      else if (!next.includes('#')) {
        const normalized = kept.length > 1 || /\bnonroot\b/.test(next) || next.includes('{');
        const values = next.slice(at - index, -1).replace(/[{},]/g,' ').trim().replace(/\s+/g,' ');
        next = `allow ${type} ${allow?.[2] ?? 'self'}:ability ${normalized ? '{ ' + values + ' }' : values};`;
      }
      edits.push([index, end, next]);
    }
  }

  const declarations = [];
  for (const [type, pos] of referenced) {
    if (declaredTypes.has(type)) continue;
    flag('SECPOL_MISSING_TYPE_DECLARATION', pos, `No declaration for ${type} in this file.`,
      `Check other policy units before adding type ${type};`, true);
    declarations.push(`type ${type};`);
  }
  if (declaredTypes.size > 0 && !nonroot) {
    flag('SECPOL_MISSING_NONROOT_ALLOW', 0, 'No explicit nonroot grants were found.',
      'Check service UIDs. Add nonroot only where the service needs that ability after dropping privileges.');
  }
  let fixed = original;
  for (const [from, to, replacement] of edits.reverse()) {
    fixed = fixed.slice(0, from) + replacement + fixed.slice(to);
  }
  if (malformed.length) for (const f of findings) f.fixable = false;
  const fixedSource = malformed.length ? input : render([...declarations, ...prefix, ...fixed.split('\n')]);

  const sevWeight = { critical: 0, high: 1, medium: 2, info: 3 };
  findings.sort((a, b) => sevWeight[a.severity] - sevWeight[b.severity] || a.line - b.line);

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 28 : f.severity === 'high' ? 16 : f.severity === 'medium' ? 8 : 3),
    0
  );
  const securityScore = Math.max(0, Math.min(100, 100 - penalty));

  const matrix = Array.from(grants.entries()).map(([typeName, info]) => ({
    type: typeName,
    declared: declaredTypes.has(typeName),
    abilities: [...new Set(info.abilities)],
    attachPaths: [...new Set(info.attachPaths)],
    channels: [...new Set(info.channels)],
    risk: info.isPrivileged ? 'elevated' : !declaredTypes.has(typeName) ? 'review' : 'scoped',
  }));

  return {
    filename,
    securityScore,
    grade: securityScore >= 90 ? 'HARDENED' : securityScore >= 65 ? 'REVIEW' : 'NON_COMPLIANT',
    counts: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      info: findings.filter((f) => f.severity === 'info').length,
      total: findings.length,
    },
    declaredTypes: Array.from(declaredTypes),
    matrix,
    findings,
    fixedSource,
    compileCommand: `secpolcompile -o secpol.bin ${quoteFile(filename)}`,
    verifyCommand: `secpolcompile ${quoteFile(filename)}`,
  };
}
