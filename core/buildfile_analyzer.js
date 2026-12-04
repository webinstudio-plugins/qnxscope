/**
 * QNX OS 8.0 mkifs Boot Buildfile (.build) Static Analyzer & 7.1 -> 8.0 Migrator
 * Zero-dependency ESM engine shared by the QNXScope host CLI and web workbench.
 */

export const BUILDFILE_RULES = {
  QNX8_ARCH_32BIT: {
    id: 'QNX8_ARCH_32BIT',
    severity: 'critical',
    category: 'Architecture',
    title: '32-bit target is unsupported in QNX OS 8.0',
    docRef: 'QNX OS 8.0 Release Notes — 64-bit Only (aarch64le / x86_64)',
  },
  QNX8_IOPKT_REMOVED: {
    id: 'QNX8_IOPKT_REMOVED',
    severity: 'critical',
    category: 'Networking (io-sock)',
    title: 'io-pkt networking stack was removed in QNX OS 8.0',
    docRef: 'QNX 8.0 Migration Guide — Moving from io-pkt to io-sock',
  },
  QNX8_IOSOCK_DEPRECATED_FLAG: {
    id: 'QNX8_IOSOCK_DEPRECATED_FLAG',
    severity: 'high',
    category: 'Networking (io-sock)',
    title: 'Deprecated io-sock CLI option replaced by sysctl tunable',
    docRef: 'QNX 8.0 io-sock Migration — sysctl Tunables',
  },
  QNX8_IOSOCK_MISSING_BUS_MODULE: {
    id: 'QNX8_IOSOCK_MISSING_BUS_MODULE',
    severity: 'high',
    category: 'Networking (io-sock)',
    title: 'io-sock requires explicit bus modules (-m pci / usb / fdt) in QNX 8.0',
    docRef: 'QNX 8.0 io-sock — Modular Driver Loading (mods-pci.so)',
  },
  QNX8_LIBSOCKET_STATIC: {
    id: 'QNX8_LIBSOCKET_STATIC',
    severity: 'critical',
    category: 'Networking (io-sock)',
    title: 'Static libsocket.a is unavailable under QNX 8.0 io-sock',
    docRef: 'QNX 8.0 io-sock — Shared Library Requirements',
  },
  QNX8_SECPOLGENERATE_IN_BOOT: {
    id: 'QNX8_SECPOLGENERATE_IN_BOOT',
    severity: 'high',
    category: 'Security Policy',
    title: 'Runtime secpolgenerate detected in boot script; ship pre-compiled secpol.bin',
    docRef: 'QNX 8.0 Security Policies — secpolcompile Workflow',
  },
  QNX8_BOOT_RACE_SLOG: {
    id: 'QNX8_BOOT_RACE_SLOG',
    severity: 'medium',
    category: 'Boot Determinism',
    title: 'Services launched before waitfor /dev/slog synchronization',
    docRef: 'QNX 8.0 Building Embedded Systems — Startup Script Ordering',
  },
  QNX8_BOOT_RACE_SOCKET: {
    id: 'QNX8_BOOT_RACE_SOCKET',
    severity: 'medium',
    category: 'Boot Determinism',
    title: 'Network configuration runs before waitfor /dev/socket',
    docRef: 'QNX 8.0 io-sock — Wait for /dev/socket Ready',
  },
  QNX8_MISSING_AUTOSO: {
    id: 'QNX8_MISSING_AUTOSO',
    severity: 'info',
    category: 'Image Packaging',
    title: 'Consider [autoso] attribute to auto-resolve ELF shared libraries',
    docRef: 'QNX 8.0 mkifs — [autoso] Attribute',
  },
  QNX8_UNCONFINED_ROOT_DAEMON: {
    id: 'QNX8_UNCONFINED_ROOT_DAEMON',
    severity: 'medium',
    category: 'Security Policy',
    title: 'Privileged service runs as uid=0 without secpol type transition (on -T)',
    docRef: 'QNX 8.0 Security Policies — Least Privilege & Type Transitions',
  },
  QNX8_INSTRUMENTED_KERNEL_TRACE: {
    id: 'QNX8_INSTRUMENTED_KERNEL_TRACE',
    severity: 'high',
    category: 'Kernel & SAT',
    title: 'tracelogger invoked without instrumented kernel (procnto-smp-instr)',
    docRef: 'QNX 8.0 System Analysis Toolkit — Instrumented Kernel',
  },
};

const IOSOCK_SYSCTL_MAP = [
  {
    pattern: /timer_pulse_prio\s*=\s*(\d+)/i,
    flag: 'timer_pulse_prio',
    sysctl: (m) => `sysctl -w qnx.priority=${m[1]}`,
    note: 'Replaced by sysctl qnx.priority in QNX 8.0 io-sock.',
  },
  {
    pattern: /taskq_pulse_prio\s*=\s*(\d+)/i,
    flag: 'taskq_pulse_prio',
    sysctl: (m) => `sysctl -w qnx.priority=${m[1]}`,
    note: 'Replaced by sysctl qnx.priority in QNX 8.0 io-sock.',
  },
  {
    pattern: /netisr_threads\s*=\s*(\d+)/i,
    flag: 'netisr_threads',
    sysctl: (m) => `sysctl -w net.isr.maxthreads=${m[1]}`,
    note: 'Replaced by sysctl net.isr.maxthreads in QNX 8.0 io-sock.',
  },
  {
    pattern: /\b(npnp_pci|ignore_pci)\b/i,
    flag: 'npnp_pci / ignore_pci',
    sysctl: () => 'sysctl -w qnx.pnp.pci=0',
    note: 'PCI buses are omitted unless explicitly loaded via -m pci; use sysctl qnx.pnp.pci=0 if suppressing PnP.',
  },
];

/**
 * Compute a simple unified diff between original and migrated text.
 */
export function buildUnifiedDiff(originalText, migratedText, filename = 'system.build') {
  const orig = originalText.replace(/\r\n/g, '\n').split('\n');
  const next = migratedText.replace(/\r\n/g, '\n').split('\n');

  const n = orig.length;
  const m = next.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (orig[i] === next[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const hunks = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && orig[i] === next[j]) {
      hunks.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: orig[i] });
      i++;
      j++;
    } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
      hunks.push({ type: 'add', oldLine: null, newLine: j + 1, text: next[j] });
      j++;
    } else {
      hunks.push({ type: 'del', oldLine: i + 1, newLine: null, text: orig[i] });
      i++;
    }
  }

  const changedCount = hunks.filter((h) => h.type !== 'context').length;
  const diffLines = [
    `--- a/${filename} (QNX 7.1 / Input)`,
    `+++ b/${filename} (QNX 8.0 Migrated)`,
  ];
  for (const h of hunks) {
    const prefix = h.type === 'add' ? '+' : h.type === 'del' ? '-' : ' ';
    diffLines.push(`${prefix}${h.text}`);
  }

  return {
    changedLines: changedCount,
    hunks,
    unifiedText: diffLines.join('\n'),
  };
}

/**
 * Analyze a QNX mkifs .build file and generate a QNX 8.0 migrated patch.
 */
export function analyzeBuildfile(source, filename = 'system.build') {
  const normalized = String(source || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  const findings = [];
  const metadata = {
    filename,
    lineCount: lines.length,
    architecture: 'unknown',
    kernelBinary: null,
    isInstrumentedKernel: false,
    hasAutoso: false,
    hasSecpolBinary: false,
    hasSlogger2: false,
    hasWaitforSlog: false,
    hasWaitforSocket: false,
    networkStack: 'none',
    services: [],
    sharedLibsCount: 0,
  };

  let inScript = false;
  let scriptStartLine = -1;
  let sloggerLine = -1;
  let firstServiceAfterSlogger = -1;
  let ioSockLine = -1;
  let netConfigLine = -1;
  let traceloggerLine = -1;
  let hasPciOrUsbModule = false;
  let hasModsPciFile = false;

  // First pass: gather structural facts
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (/\[virtual\s*=\s*([^\],]+)/i.test(trimmed)) {
      const m = trimmed.match(/\[virtual\s*=\s*([^\],]+)/i);
      metadata.architecture = m[1].trim();
    }
    if (/\[autoso\]/i.test(trimmed)) {
      metadata.hasAutoso = true;
    }
    if (/procnto-smp-instr/i.test(trimmed)) {
      metadata.kernelBinary = 'procnto-smp-instr';
      metadata.isInstrumentedKernel = true;
    } else if (/procnto-smp/i.test(trimmed) && !metadata.kernelBinary) {
      metadata.kernelBinary = 'procnto-smp';
    } else if (/procnto-instr/i.test(trimmed) && !metadata.kernelBinary) {
      metadata.kernelBinary = 'procnto-instr';
      metadata.isInstrumentedKernel = true;
    }
    if (/secpol\.bin/i.test(trimmed)) {
      metadata.hasSecpolBinary = true;
    }
    if (/mods-pci\.so|mods-usb\.so|mods-fdt\.so/i.test(trimmed)) {
      hasModsPciFile = true;
    }
    if (/\.so(\.\d+)?\b/.test(trimmed) && !trimmed.startsWith('io-sock')) {
      metadata.sharedLibsCount++;
    }

    if (/\[\+script\]/i.test(trimmed) || /\.script\s*=\s*\{/.test(trimmed)) {
      inScript = true;
      scriptStartLine = lineNo;
    } else if (inScript && trimmed === '}') {
      inScript = false;
    }

    if (inScript) {
      if (/\bslogger2\b/.test(trimmed)) {
        metadata.hasSlogger2 = true;
        sloggerLine = lineNo;
      }
      if (/waitfor\s+\/dev\/slog/i.test(trimmed)) {
        metadata.hasWaitforSlog = true;
      }
      if (/waitfor\s+\/dev\/socket/i.test(trimmed)) {
        metadata.hasWaitforSocket = true;
      }
      if (/\bio-pkt(?:-[a-z0-9-]+)?\b/i.test(trimmed)) {
        metadata.networkStack = 'io-pkt (REMOVED)';
        ioSockLine = lineNo;
      }
      if (/\bio-sock\b/i.test(trimmed)) {
        metadata.networkStack = 'io-sock';
        ioSockLine = lineNo;
        if (/-m\s+(pci|usb|fdt|phy|mods-)/i.test(trimmed)) {
          hasPciOrUsbModule = true;
        }
      }
      if (/\b(ifconfig|dhcpcd|dhclient|route|sysctl)\b/i.test(trimmed) && netConfigLine === -1) {
        netConfigLine = lineNo;
      }
      if (/\btracelogger\b/i.test(trimmed)) {
        traceloggerLine = lineNo;
      }
      if (
        sloggerLine !== -1 &&
        lineNo > sloggerLine &&
        firstServiceAfterSlogger === -1 &&
        !/^(waitfor|display_msg|reopen|procmgr_symlink|#|\})/.test(trimmed)
      ) {
        firstServiceAfterSlogger = lineNo;
      }

      // Collect launched services
      const svcMatch = trimmed.match(/^(?:on\s+[^\n]+?\s+)?([a-zA-Z0-9_./-]+)(?:\s|$)/);
      if (
        svcMatch &&
        !['display_msg', 'waitfor', 'reopen', 'procmgr_symlink', 'sysctl', 'ifconfig', 'route', 'PATH', '[+script]'].some((k) =>
          trimmed.startsWith(k)
        )
      ) {
        metadata.services.push({ line: lineNo, command: trimmed });
      }
    }
  }

  // Second pass: emit precise line-level diagnostics + migrated lines
  const migratedLines = [];
  const postIoSockSysctls = [];
  let inScriptPass2 = false;
  let insertedWaitforSlog = false;
  let insertedWaitforSocket = false;
  let addedModsPciAsset = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const trimmed = raw.trim();
    let outLine = raw;

    if (/\[\+script\]/i.test(trimmed) || /\.script\s*=\s*\{/.test(trimmed)) {
      inScriptPass2 = true;
    } else if (inScriptPass2 && trimmed === '}') {
      inScriptPass2 = false;
    }

    // Rule 1: 32-bit target detection
    if (/\[virtual\s*=\s*(armle|armv7|x86)(?:,|\])/i.test(trimmed) && !/x86_64/i.test(trimmed)) {
      const m = trimmed.match(/\[virtual\s*=\s*(armle|armv7|x86)/i);
      const target32 = m[1];
      const replacementArch = target32.toLowerCase() === 'x86' ? 'x86_64' : 'aarch64le';
      findings.push({
        ...BUILDFILE_RULES.QNX8_ARCH_32BIT,
        line: lineNo,
        snippet: trimmed,
        message: `Virtual target "${target32}" is 32-bit. QNX OS 8.0 exclusively supports 64-bit targets (aarch64le and x86_64).`,
        remediation: `Change [virtual=${target32},...] to [virtual=${replacementArch},...] and rebuild user binaries with qcc -Vgcc_nto${replacementArch}.`,
      });
      outLine = outLine.replace(new RegExp(`(virtual\\s*=\\s*)${target32}`, 'i'), `$1${replacementArch}`);
    }

    // Rule 2: io-pkt removed
    if (/\bio-pkt(?:-[a-z0-9-]+)?\b/i.test(trimmed) && !trimmed.startsWith('#')) {
      const driverMatch = trimmed.match(/-d\s+([a-zA-Z0-9_-]+)/);
      const drv = driverMatch ? driverMatch[1] : 'e1000';
      const modernDrv = drv === 'e1000' || drv === 'virtio' ? (drv === 'virtio' ? 'vtnet' : 'em') : drv;
      findings.push({
        ...BUILDFILE_RULES.QNX8_IOPKT_REMOVED,
        line: lineNo,
        snippet: trimmed,
        message: `Legacy "${trimmed.match(/io-pkt(?:-[a-z0-9-]+)?/i)[0]}" stack was removed in QNX OS 8.0 and will fail at image assembly or boot.`,
        remediation: `Replace with io-sock -m pci -d ${modernDrv} (loading mods-pci.so) and move stack tuning options to sysctl -w.`,
      });
      if (inScriptPass2) {
        const indent = raw.match(/^\s*/)[0];
        outLine = `${indent}io-sock -m pci -d ${modernDrv}`;
      } else {
        outLine = outLine.replace(/io-pkt(?:-[a-z0-9-]+)?/gi, 'io-sock');
      }
    }

    // Rule 3: Deprecated io-sock CLI options -> sysctl
    if (/\bio-sock\b/i.test(trimmed) && !trimmed.startsWith('#')) {
      for (const mapping of IOSOCK_SYSCTL_MAP) {
        const match = trimmed.match(mapping.pattern);
        if (match) {
          const sysctlCmd = mapping.sysctl(match);
          findings.push({
            ...BUILDFILE_RULES.QNX8_IOSOCK_DEPRECATED_FLAG,
            line: lineNo,
            snippet: trimmed,
            message: `Option "${mapping.flag}" on io-sock is deprecated in QNX 8.0. ${mapping.note}`,
            remediation: `Remove "${match[0]}" from io-sock CLI and apply "${sysctlCmd}" after waitfor /dev/socket.`,
          });
          postIoSockSysctls.push(sysctlCmd);
          outLine = outLine
            .replace(new RegExp(`[,]?${mapping.pattern.source}`, 'i'), '')
            .replace(/-o\s*(?:,|\s|$)/g, ' ')
            .replace(/\s{2,}/g, ' ')
            .trimEnd();
        }
      }

      // Rule 4: Missing explicit bus module (-m pci / usb / fdt)
      if (inScriptPass2 && !/-m\s+(pci|usb|fdt|phy|mods-)/i.test(outLine)) {
        findings.push({
          ...BUILDFILE_RULES.QNX8_IOSOCK_MISSING_BUS_MODULE,
          line: lineNo,
          snippet: trimmed,
          message: 'io-sock launched without explicit bus module (-m pci / -m usb / -m fdt). QNX 8.0 omits bus discovery by default.',
          remediation: 'Add "-m pci" (and include mods-pci.so in the IFS) or the matching bus module for your target SoC.',
        });
        outLine = outLine.replace(/\bio-sock\b/i, 'io-sock -m pci');
      }
    }

    // Rule 5: Static libsocket.a
    if (/\blibsocket\.a\b/i.test(trimmed) && !trimmed.startsWith('#')) {
      findings.push({
        ...BUILDFILE_RULES.QNX8_LIBSOCKET_STATIC,
        line: lineNo,
        snippet: trimmed,
        message: 'Static libsocket.a is not shipped with QNX 8.0 io-sock.',
        remediation: 'Replace with shared libsocket.so (or enable [autoso] so mkifs resolves it automatically).',
      });
      outLine = outLine.replace(/libsocket\.a/gi, 'libsocket.so');
    }

    // Rule 6: secpolgenerate in boot script
    if (/\bsecpolgenerate\b/i.test(trimmed) && !trimmed.startsWith('#')) {
      findings.push({
        ...BUILDFILE_RULES.QNX8_SECPOLGENERATE_IN_BOOT,
        line: lineNo,
        snippet: trimmed,
        message: 'Running secpolgenerate during target boot exposes an unhardened startup window and adds boot latency.',
        remediation: 'Compile policy offline on the host via "secpolcompile -o secpol.bin policy.secpol" and bundle /proc/boot/secpol.bin in the IFS.',
      });
      const indent = raw.match(/^\s*/)[0];
      outLine = `${indent}# Migrated: pre-compile policy on host with "secpolcompile -o secpol.bin policy.secpol"`;
    }

    // Rule 7: Unconfined root service (uid=0 without secpol type transition)
    if (
      inScriptPass2 &&
      !trimmed.startsWith('#') &&
      /(?:^|\s)(?:devc-|io-sock|sensor_|adas_|pump_|gateway_|telemetry_)/i.test(trimmed) &&
      !/on\s+.*-T\s+[a-z0-9_]+/i.test(trimmed) &&
      !/secpol/i.test(trimmed)
    ) {
      const cmdName = trimmed.split(/\s+/)[0];
      if (!metadata.hasSecpolBinary || !/-T\s+/.test(trimmed)) {
        findings.push({
          ...BUILDFILE_RULES.QNX8_UNCONFINED_ROOT_DAEMON,
          line: lineNo,
          snippet: trimmed,
          message: `Service "${cmdName}" starts in the boot script without a QNX secpol type transition (on -T <type>_t).`,
          remediation: `Confine with "on -T ${cmdName.replace(/[^a-z0-9]/gi, '_')}_t -u 100:100 ${trimmed}" and bind least-privilege abilities in policy.secpol.`,
        });
      }
    }

    migratedLines.push(outLine);

    // Inject missing waitfor /dev/slog right after slogger2
    if (inScriptPass2 && lineNo === sloggerLine && !metadata.hasWaitforSlog && !insertedWaitforSlog) {
      const indent = raw.match(/^\s*/)[0];
      migratedLines.push(`${indent}waitfor /dev/slog 4`);
      insertedWaitforSlog = true;
    }

    // Inject missing waitfor /dev/socket + sysctls right after io-sock
    if (inScriptPass2 && lineNo === ioSockLine && (!metadata.hasWaitforSocket || postIoSockSysctls.length > 0) && !insertedWaitforSocket) {
      const indent = raw.match(/^\s*/)[0];
      if (!metadata.hasWaitforSocket) {
        migratedLines.push(`${indent}waitfor /dev/socket 5`);
      }
      for (const sc of postIoSockSysctls) {
        migratedLines.push(`${indent}${sc}`);
      }
      insertedWaitforSocket = true;
    }

    // Add mods-pci.so asset near io-sock binary listing outside script
    if (!inScriptPass2 && /\bio-sock\b/.test(outLine) && !hasModsPciFile && !addedModsPciAsset) {
      migratedLines.push('mods-pci.so');
      addedModsPciAsset = true;
    }
  }

  // Whole-file structural rules
  if (sloggerLine !== -1 && !metadata.hasWaitforSlog && firstServiceAfterSlogger !== -1) {
    findings.push({
      ...BUILDFILE_RULES.QNX8_BOOT_RACE_SLOG,
      line: firstServiceAfterSlogger,
      snippet: lines[firstServiceAfterSlogger - 1].trim(),
      message: 'slogger2 is started without a subsequent "waitfor /dev/slog" barrier; early slog2f() calls can drop boot diagnostics.',
      remediation: 'Insert "waitfor /dev/slog 4" immediately after starting slogger2.',
    });
  }

  if (ioSockLine !== -1 && netConfigLine !== -1 && !metadata.hasWaitforSocket) {
    findings.push({
      ...BUILDFILE_RULES.QNX8_BOOT_RACE_SOCKET,
      line: netConfigLine,
      snippet: lines[netConfigLine - 1].trim(),
      message: 'Network configuration runs without "waitfor /dev/socket", causing intermittent boot failures when io-sock initializes asynchronously.',
      remediation: 'Insert "waitfor /dev/socket 5" before ifconfig, sysctl, or dhcpcd.',
    });
  }

  if (traceloggerLine !== -1 && !metadata.isInstrumentedKernel) {
    findings.push({
      ...BUILDFILE_RULES.QNX8_INSTRUMENTED_KERNEL_TRACE,
      line: traceloggerLine,
      snippet: lines[traceloggerLine - 1].trim(),
      message: `tracelogger is invoked at line ${traceloggerLine}, but the bootfile specifies "${metadata.kernelBinary || 'standard procnto'}" instead of procnto-smp-instr.`,
      remediation: 'Switch the kernel entry to procnto-smp-instr for SAT profiling builds.',
    });
  }

  if (!metadata.hasAutoso && metadata.sharedLibsCount >= 3) {
    findings.push({
      ...BUILDFILE_RULES.QNX8_MISSING_AUTOSO,
      line: Math.max(1, scriptStartLine > 0 ? scriptStartLine : 1),
      snippet: `${metadata.sharedLibsCount} manually listed shared libraries`,
      message: `Found ${metadata.sharedLibsCount} manually enumerated .so entries without [autoso]. Manual lists drift across QNX 8.0 updates.`,
      remediation: 'Use [autoso] in the file section so mkifs automatically resolves ELF NEEDED dependencies.',
    });
  }

  // Sort findings by severity then line number
  const sevWeight = { critical: 0, high: 1, medium: 2, info: 3 };
  findings.sort((a, b) => sevWeight[a.severity] - sevWeight[b.severity] || a.line - b.line);

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 24 : f.severity === 'high' ? 14 : f.severity === 'medium' ? 7 : 2),
    0
  );
  const readinessScore = Math.max(0, Math.min(100, 100 - penalty));

  const migratedSource = migratedLines.join('\n');
  const diff = buildUnifiedDiff(normalized, migratedSource, filename);

  return {
    metadata,
    readinessScore,
    grade: readinessScore >= 90 ? 'READY' : readinessScore >= 65 ? 'NEEDS_HARDENING' : 'BLOCKED',
    counts: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      info: findings.filter((f) => f.severity === 'info').length,
      total: findings.length,
    },
    findings,
    migratedSource,
    diff,
  };
}
