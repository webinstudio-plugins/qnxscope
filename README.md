# QNXScope 8.0

**Host-side Static Analyzer, QNX 7.1 → 8.0 `io-sock` Migrator, `secpol` Auditor, and RTOS `tracelogger` Profiler for QNX OS 8.0.**

[![License: MIT](https://img.shields.io/badge/License-MIT-0B5FFF.svg)](./LICENSE)
[![Target: QNX OS 8.0](https://img.shields.io/badge/Target-QNX%20OS%208.0%20(aarch64le%20%7C%20x86__64)-0F172A.svg)](https://qnx.software/en/developers/get-started/qnx-everywhere)
[![Host: Windows | macOS | Linux](https://img.shields.io/badge/Host-Windows%20%7C%20macOS%20%7C%20Linux-0E8A50.svg)](#quick-start-host-cli--web-workbench)

- **Live Web Workbench:** https://webinstudio-plugins.github.io/qnxscope/
- **Interactive 6-Lab QNX 8.0 Codelab:** https://webinstudio-plugins.github.io/qnxscope/#codelab ([Markdown Edition](./docs/CODELAB.md))
- **Category:** Developer Tooling & Host Tools (+ Best Codelab / Tutorial)

---

## Why QNXScope 8.0?

When teams adopt **QNX OS 8.0** (via QNX Everywhere or commercial SDP 8.0) or migrate existing QNX 7.1 BSPs, subtle defects break builds, fail silently at boot, or cause hard-to-reproduce real-time deadline misses long after flashing target hardware:

1. **Removed networking stack & changed flags:** `io-pkt` is removed, `libsocket.a` is gone, `io-sock` omits hardware buses unless explicitly loaded (`-m pci` / `mods-pci.so`), and legacy CLI flags (`timer_pulse_prio`, `taskq_pulse_prio`, `netisr_threads`, `npnp_pci`) moved to `sysctl`.
2. **Discontinued security abilities:** `interruptevent` (`PROCMGR_AID_INTERRUPTEVENT`) was removed in QNX 8.0 (`interrupt` / `PROCMGR_AID_INTERRUPT` is now required), and runtime `secpolgenerate` in boot scripts leaves an unhardened window compared to pre-compiled `/proc/boot/secpol.bin`.
3. **64-bit & ABI hardening:** 32-bit targets (`armv7`/`x86`) are dropped; receive IDs standardize on `rcvid_t`; lean `io-sock` headers no longer transitively pull `<net/if.h>`.
4. **Hidden RTOS jitter:** Even on a deterministic microkernel, mutexes missing `PTHREAD_PRIO_INHERIT`, IRQ storms, and APS partition budget overruns cause microsecond-to-millisecond latency spikes visible in `tracelogger`/`traceprinter` captures.

**QNXScope 8.0** runs on **Windows, macOS, and Linux** with zero target hardware required—both as a **CI-ready CLI** and as a **browser-based precision workbench** sharing the exact same deterministic analysis engines (`core/`).

---

## Screenshots

| QNX 8.0 Readiness Gate & Overview | mkifs 7.1 → 8.0 Unified Diff Migrator |
| --- | --- |
| ![QNXScope Overview](./docs/images/01-overview.png) | ![QNXScope mkifs Migrator](./docs/images/02-buildfile-diff.png) |

| SAT `tracelogger` RTOS Priority-Lane Oscilloscope | `secpol` Auditor & C/C++ Toolchain Generator |
| --- | --- |
| ![QNXScope RTOS Trace Profiler](./docs/images/03-trace-profiler.png) | ![QNXScope secpol & Toolchain](./docs/images/04-secpol-codelab.png) |

---

## Evidence of QNX OS 8.0 Support & Engineering Depth

Every rule, parser, sample, and generated artifact in this repository targets specific QNX OS 8.0 subsystems:

| QNX 8.0 Subsystem | Repository Implementation | Verified Functionality |
| --- | --- | --- |
| **`mkifs` Boot Buildfiles & `io-sock` Migration** | [`core/buildfile_analyzer.js`](./core/buildfile_analyzer.js) | Parses `[virtual=...]`, `[+script]`, `[autoso]`, `procnto-smp-instr`, `slogger2`, `io-pkt`→`io-sock`, deprecated `timer_pulse_prio`/`taskq_pulse_prio`/`netisr_threads`/`npnp_pci` → `sysctl -w`, missing `-m pci` (`mods-pci.so`), `libsocket.a`, `waitfor /dev/slog` & `/dev/socket` races, and generates a 1-click unified patch diff. |
| **QNX 8.0 Security Policies (`secpol` / `secpolcompile`)** | [`core/secpol_analyzer.js`](./core/secpol_analyzer.js) | Detects discontinued `interruptevent` ability, wildcard `*`/`all` grants, broad `allow_attach /dev/*`, undeclared types, builds a Type Capability Matrix, auto-fixes `interruptevent` → `interrupt`, and outputs exact `secpolcompile -o secpol.bin` commands. |
| **System Analysis Toolkit (`tracelogger` / `traceprinter`)** | [`core/trace_analyzer.js`](./core/trace_analyzer.js) | Parses `traceprinter` CSV & text logs (`THREADY`, `THRUNNING`, `THMUTEX`, `INT_ENTR`/`INT_EXIT`, `MSG_SENDV`/`MSG_REPLYV`), calculates Ready-to-Run p50/p95/p99/max latency & jitter across QNX priorities `0..255`, detects priority inversions (naming exact mutex, holder & preemptor), IRQ storms, and APS partition budget overruns. |
| **QNX 7.1 → 8.0 C/C++ Porting & SDP 8.0 Toolchain** | [`core/port_scanner.js`](./core/port_scanner.js) | Scans C/C++/`common.mk` for `int rcvid` → `rcvid_t`, `PROCMGR_AID_INTERRUPTEVENT`, lean `<net/if.h>`, `libsocket.a`, `LIBVPATH`/`EXTRA_INCVPATH` legacy paths, `slogf` → `slog2f`, missing `PTHREAD_PRIO_INHERIT`, and emits ready-to-use `qnx8-aarch64le.cmake` / `qnx8-x86_64.cmake` (`qcc -Vgcc_ntoaarch64le`) + QEMU launch scripts. |
| **Reference QNX OS 8.0 C11 Resource Manager** | [`samples/qnx8-sensor-resmgr/`](./samples/qnx8-sensor-resmgr/) | Complete QNX 8.0 IMU resource manager (`main.c`, `CMakeLists.txt`, `qnx8-aarch64le.cmake`, `sensor-node.build`, `sensor-node.secpol`, `sensor-trace.csv`) using `rcvid_t`, `PROCMGR_AID_INTERRUPT`, `PTHREAD_PRIO_INHERIT`, `slog2f()`, `ClockCycles()`, `io-sock -m pci -d vtnet`, and `[autoso]`. |
| **6-Lab Hands-On Codelab** | [`docs/CODELAB.md`](./docs/CODELAB.md) & `#codelab` | Step-by-step 50-minute guided tutorial migrating an ADAS 7.1 BSP, hardening `secpol`, fixing a medical infusion pump priority inversion, and gating releases in CI. |

---

## Build & Run Instructions

### Environment Specification
- **QNX Version Targeted:** QNX OS 8.0 (QNX SDP 8.0 / QNX Everywhere)
- **Target Architectures Supported:** `aarch64le` (ARMv8 64-bit, e.g., QEMU `virt`, Raspberry Pi 5, NXP i.MX8) and `x86_64` (QEMU `x86_64` / x86-64 IPCs)
- **Host Tooling Toolchain:** Node.js `>= 20.0.0` (tested on Node `v24.22.1`), Vite 6, React 18, zero native binary dependencies (runs identically on Windows, macOS, and Linux)
- **Target Cross-Compile Toolchain (for `samples/qnx8-sensor-resmgr`):** QNX SDP 8.0 `qcc` (`-Vgcc_ntoaarch64le` / `-Vgcc_ntox86_64`), CMake `>= 3.20`, `secpolcompile`, `mkifs`, and `qemu-system-aarch64` / `qemu-system-x86_64`

### 1. Quick Start — Host CLI & Tests (Windows / macOS / Linux)

```bash
git clone https://github.com/webinstudio-plugins/qnxscope.git
cd qnxscope
npm install

# Run all 7 unit & CLI integration tests
npm test

# Audit a legacy QNX 7.1 Automotive ADAS bundle (exits code 2 on critical blockers)
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80 --fail-on-critical

# Generate a 1-click QNX 7.1 -> 8.0 mkifs migration diff
node bin/qnxscope.mjs migrate samples/automotive-adas-71-to-80/adas-gateway.build

# Audit a QNX 8.0 security policy
node bin/qnxscope.mjs secpol samples/automotive-adas-71-to-80/adas-gateway.secpol

# Profile a tracelogger/traceprinter RTOS capture (detects priority inversion & IRQ storm)
node bin/qnxscope.mjs trace samples/medical-infusion-rtos/infusion-trace.csv

# Scan C/C++ source & emit QNX SDP 8.0 aarch64le CMake toolchain + QEMU script
node bin/qnxscope.mjs port samples/automotive-adas-71-to-80/adas_resmgr.c
node bin/qnxscope.mjs toolchain --arch aarch64le --name qnx8_sensor_resmgr

# Verify the hardened QNX 8.0 reference node (scores 100/100 QNX8_VERIFIED, exit 0)
node bin/qnxscope.mjs audit samples/qnx8-sensor-resmgr --fail-on-critical
```

### 2. Run the Interactive Host Workbench Locally

```bash
npm run dev
# Open http://localhost:5173 (or http://localhost:5173/#codelab for the Codelab)
```

### 3. Cross-Compile the Reference Target Resource Manager for QNX OS 8.0 (QEMU `aarch64le`)

With **QNX SDP 8.0** (free via QNX Everywhere) sourced in your shell:

```bash
source "$QNX_SDP_ROOT/qnxsdp-env.sh"
cd samples/qnx8-sensor-resmgr

# Cross-compile qnx8_sensor_resmgr using QNXScope's generated toolchain
cmake -B build-aarch64le -DCMAKE_TOOLCHAIN_FILE=qnx8-aarch64le.cmake
cmake --build build-aarch64le

# Pre-compile the hardened QNX 8.0 security policy & assemble the bootable IFS image
secpolcompile -o build-aarch64le/secpol.bin sensor-node.secpol
mkifs -v -r "$QNX_TARGET/aarch64le" sensor-node.build build-aarch64le/sensor-node.ifs

# Boot on QEMU aarch64 (no target hardware required)
qemu-system-aarch64 -machine virt,gic-version=3 -cpu cortex-a72 -smp 4 -m 2048 \
  -nographic -kernel build-aarch64le/sensor-node.ifs \
  -netdev user,id=net0,hostfwd=tcp::8022-:22 -device virtio-net-pci,netdev=net0
```

On the running QNX 8.0 QEMU target, capture a kernel trace and export it back to QNXScope:

```sh
tracelogger -n 1 -s 5 -f /tmp/trace.kev
traceprinter -f /tmp/trace.kev -o /tmp/trace.txt
```

---

## Project Architecture

```text
qnxscope/
├── bin/qnxscope.mjs               # Cross-platform host CLI (audit, migrate, secpol, trace, port, toolchain)
├── core/
│   ├── buildfile_analyzer.js      # QNX 8.0 mkifs parser, rule engine, and unified patch generator
│   ├── secpol_analyzer.js         # QNX 8.0 secpol validator & capability matrix builder
│   ├── trace_analyzer.js          # SAT tracelogger/traceprinter RTOS profiler & priority inversion detector
│   ├── port_scanner.js            # C/C++/Makefile QNX 7.1 -> 8.0 scanner + CMake/QEMU generator
│   ├── presets.js                 # 3 authentic QNX 8.0 sample bundles + 6 interactive Codelab labs
│   └── index.js                   # Unified 4-pillar bundle auditor
├── samples/
│   ├── automotive-adas-71-to-80/  # Legacy QNX 7.1 ADAS BSP (io-pkt, interruptevent, int rcvid)
│   ├── medical-infusion-rtos/     # Medical infusion pump trace with 960 us priority inversion & IRQ storm
│   └── qnx8-sensor-resmgr/        # Clean QNX 8.0 aarch64le C11 resource manager + CMake + IFS + secpol
├── docs/
│   ├── CODELAB.md                 # Complete 6-lab hands-on QNX 8.0 tutorial
│   └── images/                    # Verified workbench screenshots
├── src/                           # React 18 + Vite + Tailwind precision systems workbench
└── tests/qnxscope.test.mjs        # Unit & CLI integration test suite (7/7 passing)
```

---

## License

Released under the [MIT License](./LICENSE).
