/**
 * QNX OS 8.0 mkifs Boot Buildfile (.build) Static Analyzer & 7.1 -> 8.0 Migrator
 * Zero-dependency ESM engine shared by the QNXScope host CLI and web workbench.
 */

import { buildUnifiedDiff, textBuffer } from './diff.js';
export { buildUnifiedDiff };

export const BUILDFILE_RULES = {
  QNX8_UNCLOSED_SECTION: {
    id: 'QNX8_UNCLOSED_SECTION',
    severity: 'critical',
    category: 'Image Packaging',
    title: 'Buildfile section has no closing brace',
    docRef: 'QNX OS 8.0 Building Embedded Systems — Buildfile syntax',
  },
  QNX8_RUNTIME_LINKER: {
    id: 'QNX8_RUNTIME_LINKER',
    severity: 'high',
    category: 'Image Packaging',
    title: 'The runtime linker is separate from libc',
    docRef: 'QNX OS 8.0 Building Embedded Systems — Shared libraries',
  },
  QNX8_APS_DISCONTINUED: {
    id: 'QNX8_APS_DISCONTINUED',
    severity: 'critical',
    category: 'Scheduling',
    title: 'Legacy APS configuration is unavailable on QNX OS 8.0',
    docRef: 'SDP 8.0 Component Discontinuation Notice — General/system',
  },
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
    title: 'PCI driver launched without an explicit bus module',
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
    title: 'Consider [autoso=add] attribute to auto-resolve ELF shared libraries',
    docRef: 'QNX 8.0 mkifs — [autoso=add] Attribute',
  },
  QNX8_UNCONFINED_ROOT_DAEMON: {
    id: 'QNX8_UNCONFINED_ROOT_DAEMON',
    severity: 'medium',
    category: 'Security Policy',
    title: 'Check service credentials and security type transition (on -T)',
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

const TUNABLES = {
  timer_pulse_prio: 'qnx.priority',
  taskq_pulse_prio: 'qnx.priority',
  isr_pulse_prio: 'qnx.priority',
  netisr_threads: 'net.isr.maxthreads',
  usb_stack: 'qnx.usb_stack_path',
  npnp_ofw: 'qnx.pnp.ofw',
  npnp_pci: 'qnx.pnp.pci',
  npnp_usb: 'qnx.pnp.usb',
  iolevel: 'qnx.iolevel',
};
const stackToken = /\bio-(?:pkt(?:-[a-z0-9-]+)?|sock)\b/i;
const scriptToken = /^(?:\[[^\]]*\+script\b[^\]]*\]\s*.*|\.script\s*)=\s*\{$/;
const pciDriver = /(?:^|\s)-d\s+(?:devs-)?(?:em|igb|ix|re|vtnet_pci)(?:\.so)?(?=\s|$)/;
const pciModule = /(?:^|\s)-m\s*(?:mods-)?pci(?:\.so)?(?=\s|$)/;
const libcLink = /^\[type=link\]\s+\/usr\/lib\/ldqnx-64\.so\.2\s*=\s*\/proc\/boot\/libc\.so(?:\.\d+)*$/;
const archToken = /^(\s*\[\s*virtual\s*=\s*)(armle-v7|armle|armv7le|armv7|x86)(?=\s*[,\]])/i;
const serviceToken = /^(?:devc-|io-sock\b|sensor_|adas_|pump_|gateway_|telemetry_)/;

function parseBuildfile(lines) {
  let section = 'files';
  return lines.map((raw, index) => {
    const code = raw.replace(/(?:^|\s+)#.*$/, '').trimEnd();
    const tail = raw.slice(code.length);
    const text = code.trim();
    if (text === '}') section = 'files';
    else if (section === 'files' && scriptToken.test(text)) section = 'script';
    else if (section === 'files' && /=\s*\{$/.test(text)) section = /\.boot(?:strap)?\b|\[\s*virtual\s*=/.test(text) ? 'bootstrap' : 'inline';
    const command = text.replace(/^(?:\[[^\]]*\]\s*)+/, '')
      .replace(/^(?:\w+=\S+\s+)*/, '').replace(/^on\s+(?:(?:-[TuCp]\s*\S+|-d)\s+)*/, '')
      .replace(/^(?:\/[\w.-]+)+\//, '');
    const program = command.split(/\s+/)[0];
    const script = section === 'script';
    const stack = script && /^io-(?:pkt(?:-[a-z0-9-]+)?|sock)$/i.test(program);
    return { line: index + 1, raw, code, tail, text, program, command, script, stack, section, indent: raw.match(/^\s*/)[0] };
  });
}

// io-sock reads these tunables at startup. Preserve other -o options verbatim.
function tune(command, diagnose) {
  const settings = new Map();
  const notes = [];
  const ignorePci = /\bignore_pci\b/.test(command);
  const existing = /\bconfig=/.test(command);
  const cleaned = command.replace(/\s+-o\s*([^\s#]+)/g, (full, list) => {
    const keep = [];
    for (const option of list.split(',')) {
      const [key, value] = option.split('=');
      const tunable = Object.hasOwn(TUNABLES, key) ? TUNABLES[key] : null;
      if (/^ignore_(pci|usb|phy)$/.test(key)) {
        if (key === 'ignore_pci' && pciDriver.test(command)) {
          diagnose('The PCI driver selection conflicts with ignore_pci.', 'Resolve the intended bus before converting these options.', false);
          keep.push(option);
          continue;
        }
        diagnose(`${key} is now the default when the module is absent.`, 'Remove this flag and review the bus modules.', true);
        continue;
      }
      if (!tunable) { keep.push(option); continue; }
      const v = key.startsWith('npnp_') ? '0' : value;
      const supported = key === 'usb_stack' ? /^\/[\w/.-]+$/.test(v) : /^-?\d+$/.test(v);
      const safe = !existing && supported && option.split('=').length <= 2;
      diagnose(`${key} maps to ${tunable}.`, safe
        ? `Put ${tunable}="${v}" in the file passed via io-sock -o config=... before stack startup.`
        : 'Merge the option into your io-sock startup configuration manually.', safe);
      if (!safe) { keep.push(option); continue; }
      if (settings.has(tunable) && settings.get(tunable) !== v) {
        notes.push(`# REVIEW: ${key}=${v} also maps to ${tunable}. First value retained.`);
      } else {
        settings.set(tunable, v);
      }
    }
    return keep.length === list.split(',').length ? full : keep.length ? ' -o ' + keep.join(',') : '';
  });
  return { cleaned, settings, notes, ignorePci };
}

export function analyzeBuildfile(source, filename = 'system.build') {
  const buffer = textBuffer(source);
  const rows = parseBuildfile(buffer.lines);
  const active = rows.filter(r => r.text && r.section !== 'inline');
  const scripts = active.filter(r => r.script);
  const files = new Set(active.filter(r => r.section === 'files').map(r => r.text));
  const kernel = active.find(r => /\bprocnto(?:-smp)?(?:-instr)?\b/.test(r.text));
  const kernelBinary = kernel?.text.match(/\bprocnto(?:-smp)?(?:-instr)?\b/)?.[0] ?? null;
  const metadata = {
    filename, lineCount: rows.length,
    architecture: active.find(r => /^\[\s*virtual\s*=/.test(r.text))?.text.match(/\[\s*virtual\s*=\s*([^\],]+)/)?.[1]?.trim() ?? 'unknown',
    kernelBinary, isInstrumentedKernel: /-instr$/.test(kernelBinary ?? ''),
    hasAutoso: active.some(r => /\[autoso(?:=(?:a(?:dd)?|l(?:ist)?))?\]/.test(r.text)),
    hasSecpolBinary: active.some(r => /\bsecpol\.bin\b/.test(r.text)),
    hasSlogger2: scripts.some(r => r.program === 'slogger2'),
    hasWaitforSlog: scripts.some(r => /^waitfor\s+\/dev\/slog(?:\s|$)/.test(r.command)),
    hasWaitforSocket: scripts.some(r => /^waitfor\s+\/dev\/socket(?:\s|$)/.test(r.command)),
    networkStack: scripts.some(r => r.stack && r.program !== 'io-sock') ? 'io-pkt (REMOVED)' :
      scripts.some(r => r.stack) ? 'io-sock' : 'none',
    services: scripts.filter(r => /^[\w/-]/.test(r.program) && !/^(?:display_msg|reopen|procmgr_symlink|waitfor|sysctl|ifconfig|route)$/.test(r.program))
      .map(r => ({ line: r.line, command: r.text })),
    sharedLibsCount: [...files].filter(t => /\.so(?:\.\d+)*\b/.test(t)).length,
  };
  const findings = [];
  function flag(row, id, message, remediation, fixable = false) {
    findings.push({ ...BUILDFILE_RULES[id], line: row.line, snippet: row.text, message, remediation, fixable });
  }
  const output = [], assets = new Set(), inline = [];
  const unclosed = rows.at(-1)?.section !== 'files';
  if (unclosed) {
    const start = rows.findLast(row => /=\s*\{$/.test(row.text)) ?? rows.at(-1);
    flag(start, 'QNX8_UNCLOSED_SECTION', 'A bootstrap, script or inline file appears unfinished.',
      'Close or review the section before applying a patch. Automatic edits are disabled for this input.');
  }
  const replacements = new Map();
  const skip = new Set();
  const tuned = new Map();
  let configNumber = 0;
  const recognizedDrivers = { e1000: 'em', em: 'em', virtio: 'vtnet_pci', vtnet: 'vtnet_pci' };
  for (const row of scripts.filter(r => r.stack && r.program === 'io-sock')) {
    tuned.set(row, tune(row.command, (...args) => flag(row, 'QNX8_IOSOCK_DEPRECATED_FLAG', ...args)));
  }
  for (const row of scripts.filter(r => r.stack && r.program !== 'io-sock')) {
    const match = row.command.match(/^io-pkt(?:-[\w-]+)?(?:\s+-d\s*(?:devnp-)?(\w+)(?:\.so)?)?(?:\s+-ptcpip)?\s*(&)?$/);
    const driver = match && Object.hasOwn(recognizedDrivers, match[1]) ? recognizedDrivers[match[1]] : '';
    const safe = !!match && (!match[1] || !!driver);
    flag(row, 'QNX8_IOPKT_REMOVED', 'QNX OS 8.0 uses io-sock. The BSP must supply a compatible driver.',
      safe ? 'Migrate this PCI example to io-sock -m pci and verify the driver and PCI service on the target.' :
        'Map this driver and its options to an io-sock driver manually before replacing the legacy launch.', safe);
    if (!safe) continue;
    const launch = `io-sock -m pci${driver ? ' -d ' + driver : ''}${match[2] ? ' &' : ''}`;
    // The ADAS training file contains adjacent examples of both stacks. Start only one.
    const adjacent = rows[row.line];
    if (tuned.has(adjacent) && row.text === row.command && adjacent.text === adjacent.command &&
        tuned.get(adjacent).cleaned === launch.replace(' -m pci', '') && !tuned.get(adjacent).ignorePci) {
      skip.add(row);
    } else replacements.set(row, launch);
  }

  const barrier = (row, device, seconds, rule) => {
    const path = '/dev/' + device;
    const wait = new RegExp('^waitfor\\s+' + path + '(?:\\s|$)');
    // A wait after a consumer, or before its producer, cannot protect that consumer.
    let first;
    for (let i = row.line; i < rows.length; i++) {
      const r = rows[i];
      if (!r.text || /^(display_msg|reopen|procmgr_symlink)\b/.test(r.program)) continue;
      if (wait.test(r.command) || device === 'slog' || /^(if_up|ifconfig|dhcpcd|dhclient|route|sysctl|io-sock)$/.test(r.program) || !r.script) {
        first = r;
        break;
      }
    }
    if (first && wait.test(first.command)) return;
    const where = first?.script ? first : row;
    if (first?.script || device === 'slog') {
      flag(where, rule, `No ${path} barrier between ${row.program} and the next consumer.`,
        `Insert waitfor ${path} ${seconds} after launch. Check device and interface readiness separately.`, true);
    }
    output.push(`${row.indent}waitfor ${path} ${seconds}`);
    // Only infer the interface from an explicit ifconfig in this script.
    const iface = device === 'socket' && first?.script && first.command.match(/^ifconfig\s+((?:em|igb|vtnet)\d+)\s/);
    if (iface) {
      output.push(`${first.indent}if_up -p ${iface[1]}`);
      assets.add('if_up');
    }
  };
  for (const row of rows) {
    const { raw, text, command, program, tail, script, indent, section } = row;
    if (!text || section === 'inline') { output.push(raw); continue; }
    let code = row.code;
    if (archToken.test(text)) {
      const to = text.match(archToken)[2].toLowerCase() === 'x86' ? 'x86_64' : 'aarch64le';
      flag(row, 'QNX8_ARCH_32BIT', 'QNX OS 8.0 targets are 64-bit.', `Select ${to} and rebuild the BSP, libraries and applications with the matching SDP 8.0 variant.`, true);
      code = code.replace(archToken, '$1' + to);
      output.push(`${indent}# QNXScope: verify the ${to} BSP and rebuild 64-bit binaries with qcc -Vgcc_nto${to}.`);
    }
    if (/\b(?:sched_aps|module=aps)\b/.test(text) || (script && program === 'aps')) {
      flag(row, 'QNX8_APS_DISCONTINUED', 'Adaptive partitioning was discontinued in QNX SDP 8.0.',
        'Remove APS setup after redesigning priorities, load limits and isolation. Compare workloads in the host simulator.');
    }
    if (skip.has(row)) {
      if (tail) output.push(indent + tail.trim());
      continue;
    }
    if (section === 'files' && libcLink.test(text)) {
      flag(row, 'QNX8_RUNTIME_LINKER', 'The libc alias does not supply the QNX 8.0 runtime linker.',
        'Install ldqnx-64.so.2 in /usr/lib. Review the image mount point and boot paths.', true);
      code = indent + '/usr/lib/ldqnx-64.so.2=ldqnx-64.so.2';
    }
    if (section === 'files' && /\bio-pkt(?:-[\w-]+)?\b/i.test(text)) {
      const simple = /^io-pkt(?:-[\w-]+)?$/i.test(text);
      flag(row, 'QNX8_IOPKT_REMOVED', 'The legacy networking executable is unavailable in SDP 8.0.',
        'Package io-sock with the necessary bus and driver modules.', simple);
      if (simple) {
        if (files.has('io-sock')) { if (tail) output.push(indent + tail.trim()); continue; }
        code = code.replace(stackToken, 'io-sock');
        files.add('io-sock');
      }
    }
    if (section === 'files' && /\blibsocket\.a\b/.test(text)) {
      const simple = text === 'libsocket.a';
      flag(row, 'QNX8_LIBSOCKET_STATIC', 'The io-sock stack supplies a shared socket library.',
        'Use libsocket.so in the IFS and link dynamically with -lsocket.', simple);
      if (simple) {
        if (files.has('libsocket.so')) { if (tail) output.push(indent + tail.trim()); continue; }
        code = indent + 'libsocket.so';
        files.add('libsocket.so');
      }
    }
    if (script && program === 'secpolgenerate') {
      flag(row, 'QNX8_SECPOLGENERATE_IN_BOOT', 'Review policy generation in the target startup path.',
        'For production, compile the reviewed policy offline and plan secpolpush and type transitions. Keep generation in a training image only.');
    }
    if (script && program === 'tracelogger' && !metadata.isInstrumentedKernel) {
      flag(row, 'QNX8_INSTRUMENTED_KERNEL_TRACE', 'The bootfile has no instrumented kernel entry for this trace session.',
        'Select procnto-smp-instr for a tracing build and check tracing permissions.');
    }
    if (script && serviceToken.test(program) && !/\bon\s+.*?-T\s*\w+/.test(text)) {
      flag(row, 'QNX8_UNCONFINED_ROOT_DAEMON', `No explicit security type is visible for ${program}.`,
        'Review inherited credentials and apply a policy-specific on -T transition where appropriate.');
    }
    let stack = replacements.get(row);
    if (tuned.has(row)) {
      const { cleaned, settings, notes, ignorePci } = tuned.get(row);
      stack = cleaned;
      if (!pciModule.test(stack) && !ignorePci && pciDriver.test(stack)) {
        flag(row, 'QNX8_IOSOCK_MISSING_BUS_MODULE', 'A PCI driver is selected without its bus module.',
          'Load -m pci and include mods-pci.so for this driver.', true);
        stack = stack.replace(/^io-sock/, 'io-sock -m pci');
      }
      if (settings.size) {
        let name;
        do { name = `qnxscope-io-sock${++configNumber > 1 ? '-' + configNumber : ''}.cfg`; }
        while (buffer.source.includes(name));
        stack = stack.replace(/^io-sock(?:\s+-m\s+pci\b)?/, `$& -o config=/proc/boot/${name}`);
        inline.push('', `${name} = {`, ...notes);
        for (const [key, value] of settings) {
          inline.push(`# Mapping only: sysctl -w ${key}=${value} (use startup config)`, `${key}="${value}"`);
        }
        inline.push('}');
      }
    }
    if (stack) {
      code = code.slice(0, code.length - command.length) + stack;
      if (pciModule.test(stack) && (stack !== command || replacements.has(row))) {
        assets.add('io-sock');
        assets.add('mods-pci.so');
        for (const driver of stack.matchAll(/-d\s+(?:devs-)?(em|vtnet_pci|ix|re|rt)(?:\.so)?(?=\s|$)/g)) {
          assets.add(`devs-${driver[1]}.so`);
        }
      }
    }
    output.push(code + tail);
    if (script && program === 'slogger2') barrier(row, 'slog', 4, 'QNX8_BOOT_RACE_SLOG');
    if (stack && !/\bprefix=/.test(stack)) barrier(row, 'socket', 5, 'QNX8_BOOT_RACE_SOCKET');
  }
  for (const file of assets) if (!files.has(file)) output.push(file);
  output.push(...inline);
  if (!metadata.hasAutoso && metadata.sharedLibsCount >= 3) {
    flag(scripts[0] ?? active[0], 'QNX8_MISSING_AUTOSO', 'This buildfile lists multiple shared libraries manually.',
      'Consider [autoso=list] for a dependency inventory or [autoso=add] to include ELF dependencies.');
  }

  // Sort findings by severity then line number
  const sevWeight = { critical: 0, high: 1, medium: 2, info: 3 };
  findings.sort((a, b) => sevWeight[a.severity] - sevWeight[b.severity] || a.line - b.line);

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 24 : f.severity === 'high' ? 14 : f.severity === 'medium' ? 7 : 2),
    0
  );
  const readinessScore = Math.max(0, Math.min(100, 100 - penalty));

  if (unclosed) for (const f of findings) f.fixable = false;
  const migratedSource = unclosed ? buffer.source : buffer.render(output);
  const diff = buildUnifiedDiff(buffer.source, migratedSource, filename);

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
