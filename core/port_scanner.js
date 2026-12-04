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
    pattern: /\bint\s+(?:rcvid|rcvid_\w+)\b|int\s+\w+\s*=\s*MsgReceive(?:v|Pulse)?\s*\(/g,
    message: 'QNX OS 8.0 standardizes message receive IDs to rcvid_t (64-bit safe) rather than int.',
    remediation: 'Replace "int rcvid" with "rcvid_t rcvid" (and optionally guard cross-version builds with #ifndef __RCVID_T_SIZE / typedef int rcvid_t; / #endif).',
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
    pattern: /\blibsocket\.a\b|-Wl,-Bstatic[^\n]*-lsocket/g,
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
    title: 'pthread_mutex_init() called with NULL attributes (no explicit priority inheritance)',
    pattern: /\bpthread_mutex_init\s*\([^,]+,\s*NULL\s*\)/g,
    message: 'Default mutex attributes leave real-time threads vulnerable to unbounded priority inversion when contended.',
    remediation: 'Use pthread_mutexattr_init(&attr) + pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT).',
  },
  {
    id: 'PORT_INTERRUPT_ATTACH_ISR',
    severity: 'info',
    category: 'Interrupt Safety',
    title: 'Kernel-mode InterruptAttach() used; evaluate InterruptAttachEvent()',
    pattern: /\bInterruptAttach\s*\(/g,
    message: 'Kernel-mode ISRs execute with elevated impact on system-wide interrupt latency; QNX 8.0 best practice prefers InterruptAttachEvent() into an IST thread.',
    remediation: 'Unless sub-10us hardware ack is strictly required, migrate to InterruptAttachEvent() paired with PROCMGR_AID_INTERRUPT.',
  },
];

export function scanPortingSource(source, filename = 'main.c') {
  const normalized = String(source || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const findings = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

    // Skip official QNX cross-version rcvid_t typedef guard
    const isRcvidGuard = /\btypedef\s+int\s+rcvid_t\b/.test(trimmed);

    for (const rule of PORT_RULES) {
      if (isRcvidGuard && rule.id === 'PORT_RCVID_INT_TYPE') continue;
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(line)) {
        findings.push({
          id: rule.id,
          severity: rule.severity,
          category: rule.category,
          title: rule.title,
          line: lineNo,
          snippet: trimmed,
          message: rule.message,
          remediation: rule.remediation,
        });
      }
    }
  }

  // Cross-line check: io-sock lean header check (references ifreq / IFNAMSIZ without <net/if.h>)
  const usesIfreq = /\b(struct\s+ifreq|IFNAMSIZ|IFF_UP|SIOCGIFFLAGS)\b/.test(normalized);
  const includesNetIf = /#include\s*<net\/if\.h>/.test(normalized);
  if (usesIfreq && !includesNetIf) {
    const refLine = lines.findIndex((l) => /\b(struct\s+ifreq|IFNAMSIZ|IFF_UP|SIOCGIFFLAGS)\b/.test(l)) + 1;
    findings.push({
      id: 'PORT_IOSOCK_LEAN_HEADERS',
      severity: 'high',
      category: 'io-sock Migration',
      title: 'Missing explicit #include <net/if.h> under QNX 8.0 lean io-sock headers',
      line: Math.max(1, refLine),
      snippet: lines[Math.max(0, refLine - 1)].trim(),
      message: 'QNX 8.0 io-sock headers no longer transitively include <net/if.h> via <sys/socket.h>.',
      remediation: 'Add #include <sys/types.h> and #include <net/if.h> explicitly at the top of the file.',
    });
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
 * Generate production-ready QNX SDP 8.0 CMake Toolchain & QEMU launch script.
 */
export function generateToolchainBundle({ arch = 'aarch64le', projectName = 'qnx8_app', instrumented = true } = {}) {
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

set(CMAKE_C_FLAGS_INIT "-V${qccVariant} -Wall -Wextra -D_QNX_SOURCE")
set(CMAKE_CXX_FLAGS_INIT "-V${qccVariant} -Wall -Wextra -D_QNX_SOURCE")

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
  -netdev user,id=net0,hostfwd=tcp::8022-:22 \\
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
  -netdev user,id=net0,hostfwd=tcp::8022-:22 \\
  -device virtio-net-pci,netdev=net0
`;

  const mkifsSnippet = `# Build IFS & pre-compiled security policy for QNX OS 8.0 (${targetArch})
secpolcompile -o build-${targetArch}/secpol.bin policy.secpol
mkifs -v -r "$QNX_TARGET/${targetArch}" ${projectName}.build build-${targetArch}/${projectName}.ifs
# Kernel selected: ${kernelBin}
# Capture trace on target: tracelogger -n 1 -s 5 -f /tmp/trace.kev
# Export for QNXScope:     traceprinter -f /tmp/trace.kev -o trace.txt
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
