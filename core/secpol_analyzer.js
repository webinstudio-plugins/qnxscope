/**
 * QNX OS 8.0 Security Policy (secpol) Static Validator & Hardening Engine
 * Checks QNX 8.0 discontinued abilities (interruptevent), least-privilege violations,
 * and generates exact secpolcompile host build commands.
 */

export const SECPOL_RULES = {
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
    title: 'Wildcard or unrestricted "all" ability defeats QNX security policy confinement',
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
    title: 'allow_attach permits broad root "/" path mounting',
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
    title: 'Add explicit "ability ... nonroot;" clauses for unprivileged QNX 8.0 services',
  },
};

const SENSITIVE_ABILITIES = ['setuid', 'setgid', 'mem_phys', 'procmgr_event', 'reboot', 'swap', 'channel_connect'];

export function analyzeSecpol(source, filename = 'policy.secpol') {
  const normalized = String(source || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  const declaredTypes = new Set();
  const referencedTypes = new Map();
  const typeGrants = new Map();
  const findings = [];
  const fixedLines = [];

  // Pass 1: gather declared types
  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i].replace(/#.*$/, '').trim();
    if (!clean) continue;
    const typeDecl = clean.match(/^type\s+([a-zA-Z0-9_]+)(?:\s+([a-zA-Z0-9_]+))?\s*;?/);
    if (typeDecl) {
      declaredTypes.add(typeDecl[1]);
      if (!typeGrants.has(typeDecl[1])) {
        typeGrants.set(typeDecl[1], { abilities: [], attachPaths: [], channels: [], isPrivileged: false });
      }
    }
  }

  // Pass 2: inspect rules & produce QNX 8.0 compliant fixes
  let nonrootCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNo = i + 1;
    const clean = raw.replace(/#.*$/, '').trim();
    let outLine = raw;

    if (!clean) {
      fixedLines.push(outLine);
      continue;
    }

    if (/\bnonroot\b/i.test(clean)) {
      nonrootCount++;
    }

    // Track allow / allow_attach / ability statements
    const allowMatch = clean.match(/^allow\s+([a-zA-Z0-9_]+)\s+([a-zA-Z0-9_]+)\s*:\s*([a-zA-Z0-9_]+)\s+(.+?);?$/);
    if (allowMatch) {
      const [, srcType, tgtType, cls, perms] = allowMatch;
      if (!referencedTypes.has(srcType)) referencedTypes.set(srcType, lineNo);
      if (tgtType !== 'self' && !referencedTypes.has(tgtType)) referencedTypes.set(tgtType, lineNo);

      if (!typeGrants.has(srcType)) {
        typeGrants.set(srcType, { abilities: [], attachPaths: [], channels: [], isPrivileged: false });
      }
      const entry = typeGrants.get(srcType);

      if (cls === 'ability') {
        const abilities = perms.split(/[,\s]+/).filter(Boolean);
        entry.abilities.push(...abilities);

        // Rule 1: discontinued interruptevent in QNX 8.0
        if (/\binterruptevent\b/i.test(perms)) {
          findings.push({
            ...SECPOL_RULES.SECPOL_INTERRUPTEVENT_DISCONTINUED,
            line: lineNo,
            snippet: clean,
            message: `Type "${srcType}" requests discontinued "interruptevent" ability. In QNX OS 8.0, PROCMGR_AID_INTERRUPTEVENT was removed; only "interrupt" is required.`,
            remediation: 'Replace "interruptevent" with "interrupt" (deduplicating if "interrupt" is already listed).',
          });
          outLine = outLine.replace(/\binterruptevent\b/gi, 'interrupt').replace(/\binterrupt\s+interrupt\b/gi, 'interrupt');
        }

        // Rule 2: wildcard / all abilities
        if (/(?:^|\s)(\*|all)(?:\s|;|$)/i.test(perms)) {
          entry.isPrivileged = true;
          findings.push({
            ...SECPOL_RULES.SECPOL_WILDCARD_ABILITY,
            line: lineNo,
            snippet: clean,
            message: `Type "${srcType}" is granted wildcard ability ("${perms.trim()}"). A compromised process inherits full kernel capability.`,
            remediation: `Replace wildcard with explicit QNX 8.0 abilities required by ${srcType} (e.g., pathspace, interrupt, mem_peer).`,
          });
        }

        // Rule 3: sensitive abilities without range/subrange
        const sensitiveHit = abilities.filter((a) => SENSITIVE_ABILITIES.includes(a.toLowerCase()));
        if (sensitiveHit.length > 0 && !/range|subrange|nonroot/i.test(clean)) {
          entry.isPrivileged = true;
          findings.push({
            ...SECPOL_RULES.SECPOL_ROOT_ABILITY_BROAD,
            line: lineNo,
            snippet: clean,
            message: `Type "${srcType}" grants sensitive ability (${sensitiveHit.join(', ')}) without range or nonroot scoping.`,
            remediation: `Restrict "${sensitiveHit.join(', ')}" to a bounded subrange or drop privileges immediately after initialization via procmgr_ability().`,
          });
        }
      } else if (cls === 'channel') {
        entry.channels.push(`${tgtType}:${perms}`);
      }
    }

    // Standalone ability syntax: ability <type> <abilities...>;
    const standaloneAbility = clean.match(/^ability\s+([a-zA-Z0-9_]+)\s+(.+?);?$/);
    if (standaloneAbility) {
      const [, srcType, rest] = standaloneAbility;
      if (!referencedTypes.has(srcType)) referencedTypes.set(srcType, lineNo);
      if (!typeGrants.has(srcType)) {
        typeGrants.set(srcType, { abilities: [], attachPaths: [], channels: [], isPrivileged: false });
      }
      typeGrants.get(srcType).abilities.push(...rest.split(/[,\s]+/).filter(Boolean));

      if (/\binterruptevent\b/i.test(rest)) {
        findings.push({
          ...SECPOL_RULES.SECPOL_INTERRUPTEVENT_DISCONTINUED,
          line: lineNo,
          snippet: clean,
          message: `Discontinued "interruptevent" ability on type "${srcType}". QNX 8.0 removed PROCMGR_AID_INTERRUPTEVENT; use "interrupt".`,
          remediation: 'Replace "interruptevent" with "interrupt".',
        });
        outLine = outLine.replace(/\binterruptevent\b/gi, 'interrupt');
      }
      if (/(?:^|\s)(\*|all)(?:\s|;|$)/i.test(rest)) {
        typeGrants.get(srcType).isPrivileged = true;
        findings.push({
          ...SECPOL_RULES.SECPOL_WILDCARD_ABILITY,
          line: lineNo,
          snippet: clean,
          message: `Wildcard ability granted to "${srcType}".`,
          remediation: 'Enumerate exact least-privilege abilities required by this resource manager.',
        });
      }
    }

    // allow_attach <type> <path>;
    const attachMatch = clean.match(/^allow_attach\s+([a-zA-Z0-9_]+)\s+([^;]+);?$/);
    if (attachMatch) {
      const [, srcType, pathSpec] = attachMatch;
      const p = pathSpec.trim().replace(/^["']|["']$/g, '');
      if (!referencedTypes.has(srcType)) referencedTypes.set(srcType, lineNo);
      if (!typeGrants.has(srcType)) {
        typeGrants.set(srcType, { abilities: [], attachPaths: [], channels: [], isPrivileged: false });
      }
      typeGrants.get(srcType).attachPaths.push(p);

      if (p === '/' || p === '/*' || p === '/dev' || p === '/dev/*') {
        findings.push({
          ...SECPOL_RULES.SECPOL_UNSCOPED_ATTACH,
          line: lineNo,
          snippet: clean,
          message: `Type "${srcType}" can attach anywhere under "${p}", allowing pathname hijacking of sibling QNX resource managers.`,
          remediation: `Narrow allow_attach to a specific mount point (e.g., /dev/${srcType.replace(/_t$/, '')}).`,
        });
      }
    }

    fixedLines.push(outLine);
  }

  // Pass 3: undeclared types check
  for (const [tName, lineNo] of referencedTypes.entries()) {
    if (!declaredTypes.has(tName) && tName !== 'self' && tName !== 'default_t') {
      findings.push({
        ...SECPOL_RULES.SECPOL_MISSING_TYPE_DECLARATION,
        line: lineNo,
        snippet: lines[lineNo - 1].trim(),
        message: `Security type "${tName}" is used without a prior "type ${tName};" declaration.`,
        remediation: `Declare "type ${tName};" at the top of ${filename} before compiling with secpolcompile.`,
      });
    }
  }

  if (declaredTypes.size > 0 && nonrootCount === 0) {
    findings.push({
      ...SECPOL_RULES.SECPOL_MISSING_NONROOT_ALLOW,
      line: 1,
      snippet: `${declaredTypes.size} security types without explicit nonroot clauses`,
      message: 'No explicit "nonroot" ability directives found; ensure user-space services drop uid=0 after acquiring QNX abilities.',
      remediation: 'Pair non-root uid/gid launches (on -T <type> -u 100:100) with explicit nonroot ability clauses.',
    });
  }

  const sevWeight = { critical: 0, high: 1, medium: 2, info: 3 };
  findings.sort((a, b) => sevWeight[a.severity] - sevWeight[b.severity] || a.line - b.line);

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 28 : f.severity === 'high' ? 16 : f.severity === 'medium' ? 8 : 3),
    0
  );
  const securityScore = Math.max(0, Math.min(100, 100 - penalty));

  const matrix = Array.from(typeGrants.entries()).map(([typeName, info]) => ({
    type: typeName,
    declared: declaredTypes.has(typeName),
    abilities: [...new Set(info.abilities)],
    attachPaths: [...new Set(info.attachPaths)],
    channels: [...new Set(info.channels)],
    risk: info.isPrivileged ? 'elevated' : 'confined',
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
    fixedSource: fixedLines.join('\n'),
    compileCommand: `secpolcompile -o secpol.bin ${filename}`,
    verifyCommand: `secpolcompile -e secpol_events.txt -o secpol.bin ${filename}`,
  };
}
