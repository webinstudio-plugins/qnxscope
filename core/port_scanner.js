import { textBuffer } from './diff.js';
/**
 * QNX OS 7.1 -> 8.0 C/C++/CMake/common.mk Porting Scanner
 * + QNX SDP 8.0 Cross-Compile Toolchain & QEMU Launch Generator
 */

export const PORT_RULES = [
  {
    id: 'PORT_RCVID_INT_TYPE',
    severity: 'critical',
    category: 'QNX 8.0 Kernel ABI',
    title: 'Raw "int" used for QNX receive ID instead of rcvid_t',
    pattern: /\bint\s+(?:rcvid(?:_(?!t\b)\w+)?\b|\w+\s*=\s*MsgReceive(?:v)?(?:_r)?\s*\()/g,
    message: 'QNX OS 8.0 standardizes message receive IDs to rcvid_t (64-bit safe) rather than int.',
    remediation: 'Use rcvid_t from <sys/neutrino.h>. Check every storage location, return value and caller for narrowing.',
  },
  {
    id: 'PORT_PROCMGR_INTERRUPTEVENT',
    severity: 'critical',
    category: 'QNX 8.0 Security API',
    title: 'Discontinued PROCMGR_AID_INTERRUPTEVENT constant referenced',
    pattern: /\bPROCMGR_AID_INTERRUPTEVENT\b/g,
    message: 'PROCMGR_AID_INTERRUPTEVENT was removed in QNX OS 8.0; compiling against SDP 8.0 headers fails.',
    remediation: 'Use PROCMGR_AID_INTERRUPT in procmgr_ability() calls.',
  },
  {
    id: 'PORT_STATIC_LIBSOCKET',
    severity: 'critical',
    category: 'io-sock Migration',
    title: 'Static libsocket.a linkage fails under QNX 8.0 io-sock',
    pattern: /\blibsocket\.a\b|-Wl,-Bstatic(?:(?!-Bdynamic)[^\n])*-lsocket\b/g,
    message: 'QNX 8.0 io-sock only ships shared libsocket.so.',
    remediation: 'Link dynamically with -lsocket (CMake: target_link_libraries(<target> PRIVATE socket)).',
  },
  {
    id: 'PORT_LEGACY_IOSOCK_VPATH',
    severity: 'high',
    category: 'io-sock Migration',
    title: 'Legacy QNX 7.1 io-sock LIBVPATH / EXTRA_INCVPATH override in Makefile',
    pattern: /(?:LIBVPATH|EXTRA_INCVPATH)\s*\+?=\s*[^\n]*io-sock/g,
    message: 'In QNX SDP 8.0, io-sock headers and libraries live in standard sysroot paths; legacy QNX 7.1 io-sock path overrides break builds.',
    remediation: 'Remove custom io-sock LIBVPATH / EXTRA_INCVPATH overrides from common.mk.',
  },
  {
    id: 'PORT_LEGACY_SLOGF',
    severity: 'medium',
    category: 'System Logging',
    title: 'Legacy slogf() detected; migrate to slog2f() (<sys/slog2.h>)',
    pattern: /\bslogf\s*\(/g,
    message: 'Legacy slogger/slogf is superseded by slogger2 and slog2f() high-throughput ring buffers in QNX 8.0.',
    remediation: 'Register a slog2_buffer_t with slog2_register() and log via slog2f().',
  },
  {
    id: 'PORT_MUTEX_NO_PRIO_INHERIT',
    severity: 'medium',
    category: 'RTOS Determinism',
    title: 'Mutex attributes explicitly disable priority inheritance',
    pattern: /\bpthread_mutexattr_setprotocol\s*\([^,]+,\s*PTHREAD_PRIO_NONE\s*\)/g,
    message: 'QNX mutexes default to inheritance. Selecting PTHREAD_PRIO_NONE can delay a higher-priority waiter.',
    remediation: 'Use pthread_mutexattr_init(&attr) + pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT).',
  },
  {
    id: 'PORT_INTERRUPT_ATTACH_ISR',
    severity: 'critical',
    category: 'Interrupt Safety',
    title: 'InterruptAttach() was discontinued in QNX OS 8.0',
    pattern: /\bInterruptAttach\s*\(/g,
    message: 'This call requires an interrupt service thread or event redesign. A token substitution cannot port the ISR.',
    remediation: 'Review InterruptAttachThread() or InterruptAttachEvent(), interrupt masking and PROCMGR_AID_INTERRUPT.',
  },
];

// Preserve offsets so replacements never touch a quoted example, comment or C++ raw string.
export function maskC(source) {
  let result = '';
  const token = /\/[*/]|R"([^\s()\\]{0,16})\(|["']/g;
  let start = 0, match;
  while ((match = token.exec(source))) {
    const from = match.index;
    result += source.slice(start, from);
    let end = token.lastIndex;
    if (match[0] === '/*' || match[1] !== undefined) {
      const close = match[0] === '/*' ? '*/' : ')' + match[1] + '"';
      const at = source.indexOf(close, end);
      end = at < 0 ? source.length : at + close.length;
    } else {
      const comment = match[0] === '//';
      while (end < source.length) {
        const ch = source[end++];
        if (ch === '\\' && (!comment || source[end] === '\n')) end++;
        else if (ch === '\n' || (!comment && ch === match[0])) break;
      }
    }
    result += source.slice(from, end).replace(/[^\n]/g, ' ');
    start = token.lastIndex = end;
  }
  return result + source.slice(start);
}
const interfaceToken = /\b(?:ifreq|IFNAMSIZ|IF_NAMESIZE|IFF_\w+|SIOC[GS]IFFLAGS)\b/;
const receiveType = /\bint(?=\s+(?:rcvid(?:_(?!t\b)\w+)?\b|\w+\s*=\s*MsgReceive(?:v)?(?:_r)?\s*\())/g;

// Do not widen a sibling variable, an array or a boolean status comparison.
// A complex/multiline declarator still receives a diagnostic for manual review.
function isolatedReceive(code) {
  const start = code.match(/^int\s+(\w+)\s*/);
  if (!start) return false;
  const rest = code.slice(start[0].length);
  if (/^[;)]/.test(rest)) return true;
  if (!rest.startsWith('=')) return false;
  let depth = 0;
  const directCall = /^=\s*MsgReceive(?:v)?(?:_r)?\s*\(/.test(rest);
  for (let i = 1; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === '(') depth++;
    if (ch === ')') {
      if (--depth < 0) return false;
      if (depth === 0 && directCall) return /^\s*;/.test(rest.slice(i + 1));
    }
    if (!depth && ch === ';') return true;
    if (!depth && ',{}[]'.includes(ch)) return false;
  }
  return false;
}

export function scanPortingSource(source, filename = 'main.c') {
  const { lines, render } = textBuffer(source);
  const make = /(?:^|[\\/])(?:makefile|CMakeLists\.txt)$|\.(?:mk|cmake)$/i.test(filename);
  const code = make ? lines.map(l => l.replace(/#.*/, '')) : maskC(lines.join('\n')).split('\n');
  const findings = [];
  const fixed = [...lines];
  let needsReceiveType = false, needsLogNote = false, macro = false;
  const add = (rule, i, fixable = false, overrides = {}) => {
    const { pattern, ...fields } = rule;
    findings.push({ ...fields, line: i + 1, snippet: lines[i].trim(), fixable, ...overrides });
  };

  for (let i = 0; i < code.length; i++) {
    const line = code[i];
    const inMacro = macro || /^\s*#/.test(line);
    macro = inMacro && /\\\s*$/.test(line);
    const edits = [];
    // Deliberate training annotations are review hints, never real build failures.
    const note = !make && /^\s*\/\* Legacy (?:Makefile note|linker flag):/.test(lines[i]);
    for (const rule of PORT_RULES) {
      const build = ['PORT_STATIC_LIBSOCKET', 'PORT_LEGACY_IOSOCK_VPATH'].includes(rule.id);
      if (make && !build) continue;
      rule.pattern.lastIndex = 0;
      if (note && build && rule.pattern.test(lines[i])) {
        add(rule, i, false, { severity: 'info', title: 'Build note · ' + rule.title,
          message: 'A legacy build flag is documented in a comment. Verify the actual build files.' });
        continue;
      }
      rule.pattern.lastIndex = 0;
      if (!rule.pattern.test(line)) continue;
      let fixable = false;
      if (!inMacro && !make && rule.id === 'PORT_RCVID_INT_TYPE') {
        for (const hit of line.matchAll(receiveType)) {
          const before = line.slice(0, hit.index);
          const after = line.slice(hit.index);
          if (/\b(?:long|short|unsigned|signed|typedef)\s*$/.test(before) || !isolatedReceive(after)) continue;
          edits.push([hit.index, 3, 'rcvid_t']);
          fixable = needsReceiveType = true;
        }
      } else if (!inMacro && !make && rule.id === 'PORT_PROCMGR_INTERRUPTEVENT') {
        for (const hit of line.matchAll(/\bPROCMGR_AID_INTERRUPTEVENT\b/g)) {
          edits.push([hit.index, hit[0].length, 'PROCMGR_AID_INTERRUPT']);
          fixable = true;
        }
      } else if (rule.id === 'PORT_LEGACY_SLOGF' && !inMacro) {
        needsLogNote = true;
      } else if (rule.id === 'PORT_STATIC_LIBSOCKET' && make && !/\.cmake$|CMakeLists\.txt$/i.test(filename)) {
        // Only isolated linker tokens in make variable assignments are unambiguous.
        if (/^\s*(?:LIBS|LDLIBS|LDFLAGS)\s*[+:?]?=/.test(line)) {
          for (const hit of line.matchAll(/(?:^|(?<=[=\s]))(?:libsocket\.a|-Wl,-Bstatic\s+-lsocket\s+-Wl,-Bdynamic)(?=\s|$)/g)) {
            edits.push([hit.index, hit[0].length, '-lsocket']);
            fixable = true;
          }
        }
      }
      add(rule, i, fixable);
    }
    for (const [at, length, value] of edits.sort((a, b) => b[0] - a[0])) {
      fixed[i] = fixed[i].slice(0, at) + value + fixed[i].slice(at + length);
    }
  }

  const ref = make ? -1 : code.findIndex(l => interfaceToken.test(l));
  const include = name => code.some(l => l.replace(/\s/g, '') === '#include<' + name + '>');
  const headers = [];
  if (ref >= 0 && !include('net/if.h')) {
    add({
      id: 'PORT_IOSOCK_LEAN_HEADERS', severity: 'high', category: 'io-sock Migration',
      title: 'Include <net/if.h> explicitly for interface declarations',
      message: 'io-sock headers include fewer prerequisites than their io-pkt counterparts.',
      remediation: 'Include <sys/types.h> and <net/if.h> before using interface declarations.',
    }, ref, true);
    if (!include('sys/types.h')) headers.push('#include <sys/types.h>');
    headers.push('#include <net/if.h>');
  }
  if (needsReceiveType && !include('sys/neutrino.h')) headers.push('#include <sys/neutrino.h>');
  if (needsLogNote && !lines.some(l => l.includes('QNXScope: register a slog2 buffer'))) {
    headers.push('/* QNXScope: register a slog2 buffer before porting slogf to slog2f (<sys/slog2.h>). */');
  }
  if (headers.length) {
    const firstInclude = code.findIndex(l => /^\s*#\s*include\b/.test(l));
    let insertion = firstInclude >= 0 ? firstInclude : 0;
    if (firstInclude >= 0) {
      while (insertion < code.length && /^\s*#\s*include\b/.test(code[insertion])) insertion++;
    }
    fixed.splice(insertion, 0, ...headers);
  }
  const sevOrder = { critical: 0, high: 1, medium: 2, info: 3 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.line - b.line);

  const penalty = findings.reduce(
    (acc, f) => acc + (f.severity === 'critical' ? 25 : f.severity === 'high' ? 15 : f.severity === 'medium' ? 8 : 2),
    0
  );
  const portScore = Math.max(0, Math.min(100, 100 - penalty));

  return {
    filename,
    lineCount: lines.length,
    portScore,
    fixedSource: render(fixed),
    grade: portScore >= 90 ? 'QNX8_CLEAN' : portScore >= 65 ? 'MINOR_PORT' : 'BREAKING_CHANGES',
    counts: {
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      info: findings.filter((f) => f.severity === 'info').length,
      total: findings.length,
    },
    findings,
  };
}

/**
 * Generate example QNX SDP 8.0 CMake Toolchain & QEMU launch script.
 */
export function generateToolchainBundle({ arch = 'aarch64le', projectName = 'qnx8_app', instrumented = true } = {}) {
  if (!['aarch64le', 'x86_64'].includes(arch)) throw new Error('Use --arch aarch64le or x86_64.');
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(projectName)) throw new Error('Invalid project name.');
  const isArm = arch !== 'x86_64';
  const targetArch = isArm ? 'aarch64le' : 'x86_64';
  const qccVariant = isArm ? 'gcc_ntoaarch64le' : 'gcc_ntox86_64';
  const processor = isArm ? 'aarch64' : 'x86_64';
  const kernelBin = instrumented ? 'procnto-smp-instr' : 'procnto-smp';

  const cmakeToolchain = `# Generated by QNXScope 8.0 — QNX SDP 8.0 CMake Toolchain (${targetArch})
# Usage:
#   source $QNX_SDP_ROOT/qnxsdp-env.sh
#   cmake -B build-${targetArch} -DCMAKE_TOOLCHAIN_FILE=qnx8-${targetArch}.cmake
#   cmake --build build-${targetArch}

set(CMAKE_SYSTEM_NAME QNX)
set(CMAKE_SYSTEM_VERSION 8.0)
set(CMAKE_SYSTEM_PROCESSOR ${processor})

if(NOT DEFINED ENV{QNX_HOST} OR NOT DEFINED ENV{QNX_TARGET})
    message(FATAL_ERROR "Source qnxsdp-env.sh (QNX SDP 8.0) before running CMake.")
endif()

set(QNX_HOST "$ENV{QNX_HOST}")
set(QNX_TARGET "$ENV{QNX_TARGET}")
set(CMAKE_SYSROOT "\${QNX_TARGET}")

set(CMAKE_C_COMPILER "\${QNX_HOST}/usr/bin/qcc")
set(CMAKE_CXX_COMPILER "\${QNX_HOST}/usr/bin/q++")
set(CMAKE_C_COMPILER_TARGET "${qccVariant}")
set(CMAKE_CXX_COMPILER_TARGET "${qccVariant}")

# CMake supplies -V from CMAKE_<LANG>_COMPILER_TARGET for QCC.
set(CMAKE_C_FLAGS_INIT "-Wall -Wextra -D_QNX_SOURCE")
set(CMAKE_CXX_FLAGS_INIT "-Wall -Wextra -D_QNX_SOURCE")

set(CMAKE_FIND_ROOT_PATH "\${QNX_TARGET}/${targetArch}")
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE ONLY)
`;

  const qemuScript = isArm
    ? `#!/usr/bin/env bash
# Generated by QNXScope 8.0 — Launch QNX OS 8.0 (${targetArch}) on QEMU with virtio-net (io-sock)
set -euo pipefail

IFS_IMAGE="\${1:-build-${targetArch}/${projectName}.ifs}"
qemu-system-aarch64 \\
  -machine virt,gic-version=3 \\
  -cpu cortex-a72 \\
  -smp 4 \\
  -m 2048 \\
  -nographic \\
  -kernel "\${IFS_IMAGE}" \\
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:8022-:22 \\
  -device virtio-net-pci,netdev=net0
`
    : `#!/usr/bin/env bash
# Generated by QNXScope 8.0 — Launch QNX OS 8.0 (${targetArch}) on QEMU with e1000/virtio-net (io-sock)
set -euo pipefail

IFS_IMAGE="\${1:-build-${targetArch}/${projectName}.ifs}"
qemu-system-x86_64 \\
  -cpu Westmere \\
  -smp 4 \\
  -m 2048 \\
  -nographic \\
  -kernel "\${IFS_IMAGE}" \\
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:8022-:22 \\
  -device virtio-net-pci,netdev=net0
`;

  const mkifsSnippet = `# Example for a complete BSP with policy.secpol and a staged application.
# Check file search paths and policy loading before assembling the IFS (${targetArch})
mkdir -p build-${targetArch}
secpolcompile -o build-${targetArch}/secpol.bin policy.secpol
mkifs -v -r "$QNX_TARGET/${targetArch}" -r build-${targetArch} ${projectName}.build build-${targetArch}/${projectName}.ifs
# Expected BSP kernel: ${kernelBin}
# Capture trace on target: tracelogger -s 5 -f /tmp/trace.kev
# Decode on host:          traceprinter -f /tmp/trace.kev -o trace.txt
`;

  return {
    arch: targetArch,
    qccVariant,
    kernelBin,
    cmakeFilename: `qnx8-${targetArch}.cmake`,
    qemuFilename: `run-qemu-${targetArch}.sh`,
    cmakeToolchain,
    qemuScript,
    mkifsSnippet,
  };
}
