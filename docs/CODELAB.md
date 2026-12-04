# QNXScope 8.0 Hands-On Codelab
## Zero-to-Verified QNX OS 8.0: Migrating a 7.1 BSP to `io-sock`, Hardening `secpol`, and Diagnosing RTOS Scheduling Jitter on Your Host

> **Estimated time:** 50 minutes  
> **Host OS:** Windows, macOS, or Linux (Node.js 20+ required; no target hardware needed for Labs 1–6, optional QNX SDP 8.0 + QEMU for target image execution)  
> **Interactive Web Edition:** Open the **Codelab** tab inside the live QNXScope 8.0 Workbench to launch each lab preset directly in your browser.

---

## What You Will Learn
QNX OS 8.0 (available free for non-commercial use via **QNX Everywhere**) brings major architectural upgrades over QNX 7.1: 64-bit-only execution (`aarch64le` and `x86_64`), the FreeBSD-derived `io-sock` networking stack replacing `io-pkt`, streamlined security policy abilities (`interrupt` replacing `interruptevent`), strict `rcvid_t` kernel receive IDs, and next-generation multicore scalability.

In this 6-lab tutorial, you will use **QNXScope 8.0** (CLI + interactive host workbench) to audit, migrate, harden, and profile real QNX artifacts before ever flashing a target board or booting QEMU:

1. **Lab 1 (5 min):** Run a 4-pillar baseline audit against a legacy QNX 7.1 Automotive ADAS Gateway bundle.
2. **Lab 2 (10 min):** Migrate an `mkifs` `.build` file from `io-pkt` to modular `io-sock` (`-m pci` / `mods-pci.so`) + `sysctl` tunables and fix startup boot races.
3. **Lab 3 (8 min):** Remediate discontinued `interruptevent` security policies and emit offline `secpolcompile` build commands.
4. **Lab 4 (12 min):** Diagnose a 960 µs RTOS priority inversion and interrupt storm in a QNX System Analysis Toolkit (`tracelogger`/`traceprinter`) capture from a Medical Infusion Pump.
5. **Lab 5 (10 min):** Statically scan C/C++ resource manager code for `rcvid_t`, `PROCMGR_AID_INTERRUPTEVENT`, and lean `io-sock` headers, then generate a QNX SDP 8.0 `aarch64le` CMake toolchain & QEMU runner.
6. **Lab 6 (5 min):** Gate a clean QNX 8.0 release candidate (`qnx8-sensor-resmgr`) in CI/CD with zero critical blockers.

---

## Prerequisites
- **Node.js 20+** installed on Windows, macOS, or Linux.
- Clone this repository:
  ```bash
  git clone https://github.com/webinstudio-plugins/qnxscope.git
  cd qnxscope
  npm test
  ```
- *(Optional for target cross-compilation & QEMU boot)*: **QNX SDP 8.0** (free via [QNX Everywhere](https://qnx.software/en/developers/get-started/qnx-everywhere)), CMake 3.20+, and `qemu-system-aarch64`.

---

## Lab 1 — Establish a QNX 8.0 Migration Baseline (5 min)

Legacy QNX 7.1 BSPs rarely fail in just one place—they break simultaneously across image architecture, networking daemons, security policies, and C ABI headers.

### Run
```bash
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80
```

### Expected Observations
QNXScope evaluates all four pillars and prints a **`BLOCK_RELEASE`** verdict:
- **Buildfile (`adas-gateway.build`):** Flags `QNX8_ARCH_32BIT` (`armv7`), `QNX8_IOPKT_REMOVED` (`io-pkt-v6-hc`), `QNX8_IOSOCK_DEPRECATED_FLAG` (`timer_pulse_prio`, `taskq_pulse_prio`, `netisr_threads`), `QNX8_LIBSOCKET_STATIC` (`libsocket.a`), `QNX8_SECPOLGENERATE_IN_BOOT`, `QNX8_BOOT_RACE_SLOG`, `QNX8_BOOT_RACE_SOCKET`, and `QNX8_INSTRUMENTED_KERNEL_TRACE`.
- **Security Policy (`adas-gateway.secpol`):** Flags `SECPOL_INTERRUPTEVENT_DISCONTINUED`, `SECPOL_WILDCARD_ABILITY`, and `SECPOL_MISSING_TYPE_DECLARATION`.
- **RTOS Trace (`adas-traceprinter.csv`):** Flags `RTOS_PRIORITY_INVERSION` and `RTOS_ISR_LATENCY_SPIKE`.
- **C Source (`adas_resmgr.c`):** Flags `PORT_RCVID_INT_TYPE`, `PORT_PROCMGR_INTERRUPTEVENT`, `PORT_IOSOCK_LEAN_HEADERS`, `PORT_STATIC_LIBSOCKET`, `PORT_LEGACY_IOSOCK_VPATH`, and `PORT_LEGACY_SLOGF`.

> **CI/CD Checkpoint:** Re-run with `--fail-on-critical` and confirm the process exits with code `2`, preventing broken QNX 7.1 images from reaching hardware-in-the-loop labs.

---

## Lab 2 — Migrate `mkifs` Bootfiles to Modular `io-sock` + `sysctl` (10 min)

In QNX OS 8.0:
- `io-pkt` is removed completely.
- `io-sock` omits hardware buses by default unless explicitly loaded (e.g., `io-sock -m pci` with `mods-pci.so` included in the IFS).
- Legacy command-line flags like `timer_pulse_prio=24`, `taskq_pulse_prio=22`, and `netisr_threads=4` are replaced by runtime `sysctl -w` tunables (`qnx.priority`, `net.isr.maxthreads`).

### Run
```bash
node bin/qnxscope.mjs migrate samples/automotive-adas-71-to-80/adas-gateway.build
```

### Inspect the Generated Unified Patch
Verify that QNXScope automatically produces a clean diff performing five critical transformations:
1. `[virtual=armv7,raw]` → `[virtual=aarch64le,raw]`
2. `io-pkt-v6-hc -d e1000 -ptcpip` → `io-sock -m pci -d em` + adds `mods-pci.so` to the IFS file list
3. Strips deprecated `io-sock` CLI arguments and appends:
   ```sh
   waitfor /dev/socket 5
   sysctl -w qnx.priority=24
   sysctl -w net.isr.maxthreads=4
   ```
4. Inserts `waitfor /dev/slog 4` immediately after `slogger2` so early boot logs are never dropped.
5. Replaces static `libsocket.a` with shared `libsocket.so`.

To save the migrated bootfile directly to disk:
```bash
node bin/qnxscope.mjs migrate samples/automotive-adas-71-to-80/adas-gateway.build --write /tmp/adas-gateway.qnx8.build
```

---

## Lab 3 — Fix Discontinued `interruptevent` & Pre-Compile `secpol.bin` (8 min)

QNX OS 8.0 removed the `interruptevent` security policy ability (`PROCMGR_AID_INTERRUPTEVENT`). Processes now only require the `interrupt` ability (`PROCMGR_AID_INTERRUPT`), and production images should pre-compile `/proc/boot/secpol.bin` on the host instead of running `secpolgenerate` at boot time.

### Run
```bash
node bin/qnxscope.mjs secpol samples/automotive-adas-71-to-80/adas-gateway.secpol
```

### Verification Checklist
1. Confirm `SECPOL_INTERRUPTEVENT_DISCONTINUED` pinpoints line 5 (`allow adas_can_t self:ability pathspace interrupt interruptevent;`).
2. Confirm `SECPOL_WILDCARD_ABILITY` catches `allow telemetry_t self:ability *;` and `SECPOL_UNSCOPED_ATTACH` catches `/dev/*`.
3. In the Web Workbench **Security Policy** tab, inspect the **Type Capability Matrix** and copy the exact host compile command:
   ```bash
   secpolcompile -o secpol.bin adas-gateway.secpol
   ```

---

## Lab 4 — Diagnose Priority Inversions & IRQ Storms in `tracelogger` Traces (12 min)

Real-time guarantees depend on bounded scheduling latency, not just average throughput. On QNX 8.0 targets running `procnto-smp-instr`, you capture kernel events via:
```sh
tracelogger -n 1 -s 5 -f /tmp/trace.kev
traceprinter -f /tmp/trace.kev -o trace.txt
```

### Run QNXScope on the Medical Infusion Pump Trace
```bash
node bin/qnxscope.mjs trace samples/medical-infusion-rtos/infusion-trace.csv
```

### Root-Cause Analysis
1. **`RTOS_PRIORITY_INVERSION` (CRITICAL):** `bolus_pid_loop` (priority `60`, `SCHED_FIFO`) blocks on `valve_state_mtx`, which is held by `audit_flash_sync` (priority `18`). Meanwhile, medium-priority `ui_waveform_render` (priority `35`) preempts CPU `0`, delaying the life-critical bolus loop by **870 µs**.
2. **`RTOS_IRQ_STORM` (HIGH):** Four bursts of `irq_72` fire within `360 µs` on CPU `0`, compounding dispatch jitter.
3. **Fix in C (`samples/qnx8-sensor-resmgr/main.c`):**
   ```c
   pthread_mutexattr_t attr;
   pthread_mutexattr_init(&attr);
   pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);
   pthread_mutex_init(&valve_state_mtx, &attr);
   ```
   Open the **RTOS Trace Profiler** tab in the Web Workbench to inspect the priority-lane oscilloscope timeline and verify the exact inversion window visually.

---

## Lab 5 — Scan C/C++ Source & Generate QNX SDP 8.0 CMake + QEMU Scripts (10 min)

Before running `qcc`, statically catch ABI and header breaks introduced in QNX 8.0.

### Run
```bash
node bin/qnxscope.mjs port samples/automotive-adas-71-to-80/adas_resmgr.c
node bin/qnxscope.mjs toolchain --arch aarch64le --name qnx8_sensor_resmgr
```

### What Gets Checked & Generated
- **`int rcvid` → `rcvid_t`:** Prevents 64-bit truncation bugs under QNX 8.0 message passing.
- **`PROCMGR_AID_INTERRUPTEVENT` → `PROCMGR_AID_INTERRUPT`:** Fixes SDP 8.0 header compilation failure.
- **Lean `io-sock` headers:** Detects `struct ifreq` used without explicit `#include <net/if.h>`.
- **Generated Artifacts:** `qnx8-aarch64le.cmake` (`qcc -Vgcc_ntoaarch64le`) and `run-qemu-aarch64le.sh` (`qemu-system-aarch64 -machine virt,gic-version=3 -device virtio-net-pci`).

### Optional: Cross-Compile the Reference Resource Manager with QNX SDP 8.0
If you have QNX SDP 8.0 installed via QNX Everywhere:
```bash
source "$QNX_SDP_ROOT/qnxsdp-env.sh"
cd samples/qnx8-sensor-resmgr
cmake -B build-aarch64le -DCMAKE_TOOLCHAIN_FILE=qnx8-aarch64le.cmake
cmake --build build-aarch64le
secpolcompile -o build-aarch64le/secpol.bin sensor-node.secpol
mkifs -v -r "$QNX_TARGET/aarch64le" sensor-node.build build-aarch64le/sensor-node.ifs
```

---

## Lab 6 — Verify a Clean QNX 8.0 Release Candidate in CI/CD (5 min)

Now audit our production-hardened reference bundle (`samples/qnx8-sensor-resmgr`) containing `sensor-node.build`, `sensor-node.secpol`, `sensor-trace.csv`, and `main.c`:

```bash
node bin/qnxscope.mjs audit samples/qnx8-sensor-resmgr --fail-on-critical
```

### Expected Output
- **Verdict:** `QNX8_VERIFIED`
- **Overall Score:** `100/100`
- **Buildfile:** `aarch64le`, `procnto-smp-instr`, `[autoso]`, `io-sock -m pci -d vtnet`, `waitfor /dev/slog`, `waitfor /dev/socket`, `sysctl` tunables, confined `on -T ... -u ...` launches.
- **Security Policy:** `100/100 HARDENED` (`nonroot`, scoped `allow_attach`, zero `interruptevent`).
- **SAT Trace:** `p95 = 16 µs`, `max = 16 µs`, **0 priority inversions**, **0 APS overruns**.
- **Exit Code:** `0` — ready to merge and deploy to QNX 8.0 QEMU or Raspberry Pi 5!
