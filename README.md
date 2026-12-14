# QNXScope 8.0 · v2.0

**Find migration blockers, review an exact patch and test scheduling decisions from a development host.** QNXScope targets QNX OS 8.0 on `aarch64le` and `x86_64`. The CLI and React workbench use the same deterministic JavaScript analyzers.

[Open the workbench](https://webinstudio-plugins.github.io/qnxscope/) · [Watch 1080p Live Demo](https://youtu.be/BqX8-KO_NU4) · [Try the APS migration simulator](https://webinstudio-plugins.github.io/qnxscope/#aps) · [Start the six interactive labs](https://webinstudio-plugins.github.io/qnxscope/#codelab) · [Read the tutorial](./docs/CODELAB.md) · [CI workflow](./docs/examples/qnxscope-ci.yml)

![Release gate showing the ADAS migration backlog and a measured scheduling interval from the fixture](./docs/images/01-overview.png)

## A two-minute walkthrough

1. Start with **Automotive ADAS**. Open **Preview fixes**. Compare the three proposed files, download a patch or apply it in memory. **Undo fixes** restores the prior buffers.
2. Choose **Medical Infusion RTOS** and open **RTOS Trace**. Inspect the red mutex interval. The sample shows 960 µs blocked, followed by a separate 870 µs READY-to-RUNNING delay.
3. Open **APS Simulator**. Switch priority inheritance off, then on, and compare the same workload. Change to **Telemetry** to explore overload. The simulator also exports a QNX 8.0 FIFO launch example.
4. Open **Codelab**. Edit a starter, run the live verifier and inspect the solution diff. Finish with an actual SARIF report and a generated CMake toolchain.

All sample traces are synthetic. The buildfiles and policies are teaching fragments that require BSP integration. Scores describe host checks. They do not establish that an image boots, a policy compiles, a deadline is guaranteed, or a system is safe for deployment.

> **Version boundary** · QNX [discontinued adaptive partitioning in SDP 8.0](https://www.qnx.com/developers/docs/relnotes8.0/com.qnx.doc.discontinuation_notice/topic/general.html). The budget and bankruptcy controls model legacy 7.1 behavior. The workbench separates legacy `aps` and `sched_aps` exports from 8.0 priority and mutex examples. QNXScope flags leftover APS directives in an 8.0 buildfile.

## Host CLI

Use Node.js 22 or 24 on Windows, Linux or macOS. Analysis commands use only Node built-ins and the checked-in `bin/` and `core/` modules. The web build and validation suite use npm development dependencies. No target connection is required.

```sh
git clone https://github.com/webinstudio-plugins/qnxscope.git
cd qnxscope
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80
node bin/qnxscope.mjs fix samples/automotive-adas-71-to-80 --dry-run
node bin/qnxscope.mjs audit samples/qnx8-sensor-resmgr --fail-on-critical
```

| Fixture | Initial score | Critical findings | Gate |
| --- | ---: | ---: | --- |
| [ADAS gateway](./samples/automotive-adas-71-to-80/) | 8/100 | 10 | `BLOCK_RELEASE` |
| [Medical pump](./samples/medical-infusion-rtos/) | 74/100 | 2 | `BLOCK_RELEASE` |
| [Sensor resource manager](./samples/qnx8-sensor-resmgr/) | 100/100 | 0 | `QNX8_VERIFIED` |

The score is the rounded mean of file scores. The gate uses finding counts independently. `--fail-on-critical` returns **2** for critical findings after reports are written. **1** means input, usage or processing failure. **0** means the command completed without triggering the requested gate. High findings still warrant review. A clean sample is a static regression fixture.

### Preview, write and restore

Use a working copy. The default `fix` mode is read-only. Standard output contains only an apply-ready unified patch, and standard error shows the score change and remaining critical rule IDs. The following commands use a POSIX shell. Use `cmd.exe` or PowerShell 7.4+ for byte-preserving native redirection on Windows.

```sh
node bin/qnxscope.mjs fix samples/automotive-adas-71-to-80 > migration.patch
git apply --check migration.patch
node bin/qnxscope.mjs fix samples/automotive-adas-71-to-80 --write
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80 --json
node bin/qnxscope.mjs fix samples/automotive-adas-71-to-80 --restore
```

On the legacy fixture, the patch raises readiness **8 → 58** and reduces critical findings **10 → 2**. The recorded priority inversion and discontinued `InterruptAttach()` call still block release. A driver owner must design the interrupt service thread or event path. A fresh capture is needed to confirm timing changes.

- **Buildfile** converts recognized PCI examples, consolidates adjacent equivalent launches, packages the selected modules, uses shared `libsocket.so` and adds startup waits. The fixture also needs a [separate runtime linker](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.building/topic/config/shared_libraries.html) and `if_up -p em0` before interface configuration. Changing [`armle-v7`](https://www.qnx.com/developers/docs/7.1/com.qnx.doc.neutrino.building/topic/buildfiles/nto_bootstrap.html) to `aarch64le` requires a compatible BSP and a rebuild. Unsupported drivers require manual review.
- **Network tuning** maps legacy flags to [io-sock startup tunables](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.migration/topic/migrate_from_io-sock_71.html). `sysctl -w` equivalents appear as review comments. The generated `-o config=...` file supplies the [startup values](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/sysctl.html). When two flags map to the same key, the first value wins and the conflict is annotated.
- **Policy** migrates `interruptevent`, preserves explicit ranges, adds missing declarations and disables recognized wildcard placeholders. Review the commented templates and check all policy units before enabling grants. The analyzer handles a subset of the [QNX policy language](https://qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html).
- **C/C++** updates supported receive declarations, `PROCMGR_AID_INTERRUPT` and interface includes. Logging changes remain review notes because `slog2f` needs a registered buffer. Review types across every caller and return path.

Each changed file gets a sibling `.qnxscope.bak` copy. Running the fixer again makes no changes. Restore checks the post-fix bytes before undoing a write. Existing backups, hard-linked files and mixed line endings block a write. QNXScope withholds edits from visibly incomplete buildfile sections or policy statements. Keep backups until review is complete. The browser never writes to your repository.

### Focused commands

```sh
node bin/qnxscope.mjs migrate samples/automotive-adas-71-to-80/adas-gateway.build --write gateway-80.build
node bin/qnxscope.mjs secpol samples/automotive-adas-71-to-80/adas-gateway.secpol
node bin/qnxscope.mjs trace samples/medical-infusion-rtos/infusion-trace.csv --json
node bin/qnxscope.mjs port samples/automotive-adas-71-to-80/adas_resmgr.c
node bin/qnxscope.mjs toolchain --arch aarch64le --name qnx8_sensor_resmgr --out build
node bin/qnxscope.mjs toolchain --arch x86_64 --name gateway --out build
```

`audit` and `fix` accept a file or directory. Directory scans visit supported UTF-8 inputs recursively in a stable order, skipping symlinks, dependency folders and generated workbench output. Scope scans to the intended project or fixture folder. Supply normalized traces for CSV input. Empty scans and unsupported trace data fail explicitly. The web upload replaces one input in the selected four-file bundle.

## CI reports and GitHub Actions

```sh
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80 --format sarif > qnxscope.sarif
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80 --format junit > qnxscope.xml
node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80 --format markdown > summary.md
node bin/qnxscope.mjs audit samples/qnx8-sensor-resmgr --format sarif --fail-on-critical > clean.sarif
```

- **SARIF 2.1.0** preserves rule IDs, severity, encoded checkout-relative paths and one-based line locations. For a fixable finding, `fixes` describes the coupled migration edits for its file. Apply a file’s patch once. Manual findings have no proposed replacements. Tests validate against the [OASIS JSON schema](./tests/fixtures/README.md). [GitHub Code Scanning](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support) consumes a subset of SARIF.
- **JUnit XML** creates one case per finding and a passing case for each clean file. Critical findings fail the case. Other severities appear in `system-out`.
- **Markdown** lists file scores and the ten highest-priority actions. Paste it into a review or use the generated job summary.

The [composite action](./action.yml) scans once and writes all three reports before enforcing the gate. Copy the [10-line workflow](./docs/examples/qnxscope-ci.yml) into `.github/workflows/` in this repository. To call it from another repository after publication, replace `uses: ./` with `uses: webinstudio-plugins/qnxscope@<reviewed-commit-SHA>` and set `target` to the directory in your checkout.

| Input | Default | Behavior |
| --- | --- | --- |
| `target` | `.` | Scan a file or directory in the checkout. |
| `fail-on-critical` | `true` | Fail the step after publishing requested reports. |
| `upload-sarif` | `false` | Opt in to Code Scanning. Enable it in the repository and grant the job `security-events: write`. Leave off when write access is unavailable. |

The step exposes `sarif`, `junit` and `markdown` paths plus `score` and `exit-code`. For a separate artifact-upload step, give the audit step an `id` and use `if: always()` to retain evidence from a blocked run.

## Inspect latency and scheduling

On an instrumented QNX target with appropriate tracing privileges, collect a short trace using `tracelogger -s 5 -f /dev/shmem/trace.kev`. Transfer the binary log to an SDP host, then decode and analyze it.

```sh
traceprinter -f trace.kev -o trace.txt
node bin/qnxscope.mjs trace trace.txt --json
```

The [trace profiler](https://webinstudio-plugins.github.io/qnxscope/#trace) reads a subset of [decoded traceprinter text](https://qnx.com/developers/docs/8.0/com.qnx.doc.sat/topic/datainterpretation_Using_traceprinter.html), including supported thread and interrupt events with cycle-frequency metadata. Raw `.kev` files need decoding first. For reproducible exercises, the [pump fixture](./samples/medical-infusion-rtos/infusion-trace.csv) uses QNXScope’s normalized CSV format.

```csv
time_us,cpu,class,event,pid,tid,thread,prio,policy,partition,budget_pct,detail
120,0,THREAD,THREADY,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,wakeup
132,0,THREAD,THRUNNING,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,dispatch
```

The example gives a 12 µs dispatch delay. In the profiler, select a purple READY interval for its precise endpoints or the red mutex interval for blocked time. Neither interval is billed as CPU execution. Owner annotations, priority evidence and partition labels depend on the input. Inversion and IRQ findings are diagnostic leads. CPU shares compared to annotated budgets do not prove kernel bankruptcy.

### APS migration simulator

The [simulator](https://webinstudio-plugins.github.io/qnxscope/#aps) runs one CPU for 40 ms using integer microseconds. It schedules job releases, completions, mutex waits, priority changes, budget exhaustion and deadlines. The legacy experiment uses a 10 ms sliding window with 1 ms accounting ticks and configurable critical time. The baseline disables inheritance and isolation. The comparison applies the switches to the same arrivals and execution demands.

| Synthetic fault, default settings | Control deadlines missed | Control-path p99 READY → RUNNING |
| --- | ---: | ---: |
| Infusion pump mutex inversion | 8 → 0 | 2,500 → 150 µs |
| ADAS CAN interrupt service thread burst | 4 → 0 | 800 → 400 µs |
| Runaway telemetry | 8 → 0 | 23,700 → 1,700 µs |

Play the schedule at 5 simulated ms per second or step through individual CPU intervals. **Export replay** saves the exact configurations, jobs, transitions, billing and metrics for both runs as JSON. Playback speed never affects the simulation.

The percentile uses completed dispatch waits, including the mutex owner in the pump scenario. Blocked time is tracked separately. Each default run has eight control deadlines. These figures are results of the included model. It omits SMP placement, real interrupt service costs and context-switch overhead.

The [System partition cannot go bankrupt](https://www.qnx.com/developers/docs/7.1/com.qnx.doc.adaptivepartitioning.userguide/topic/aps_details_Bankruptcy_.html). The timer and CAN workers run as ordinary threads here. For a child with nonzero critical time, the export sets its [critical priority threshold](https://www.qnx.com/developers/docs/7.1/com.qnx.doc.adaptivepartitioning.userguide/topic/aps_details_Critical_threads_.html) to the configured worker priority. The mutex model first charges a boosted owner’s partition and models budget rescue at depletion.

- Change CPU shares, critical time, application priorities and the injected fault. The simulator represents BASIC with a temporary suspension, CANCEL_BUDGET with cancellation of critical time and REBOOT by halting the experiment.
- Export [7.1 `aps`](https://qnx.com/developers/docs/7.1/com.qnx.doc.neutrino.utilities/topic/a/aps.html) and [7.1 `mkifs`](https://www.qnx.com/developers/docs/7.1/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html) examples separately from the [8.0 `mkifs`](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html) FIFO fragment. Review names, priorities and load limits before integration.
- QNX 8.0 reserves priorities 0, 254 and 255. The editor accepts application priorities 1–253. Priorities above 63 normally require the priority ability. The pump fault explicitly disables the [default mutex inheritance behavior](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_mutexattr_setprotocol.html).

## Six interactive labs

[Start in the browser](https://webinstudio-plugins.github.io/qnxscope/#codelab) or [follow the written tutorial](./docs/CODELAB.md). Allow about 50 minutes. Every starter is editable. **Run Live Verifier** calls the shared analyzer or simulator, **Show Solution Diff** compares your draft with a working answer, and each passing lab earns one step toward **6/6**. Local browser storage preserves drafts and results when available.

1. [Migrate the ADAS `mkifs` buildfile](https://webinstudio-plugins.github.io/qnxscope/#codelab/1) and sequence network startup.
2. [Replace broad grants](https://webinstudio-plugins.github.io/qnxscope/#codelab/2), constrain interrupt access and prepare `secpol.bin`.
3. [Explain priority inversion](https://webinstudio-plugins.github.io/qnxscope/#codelab/3) using a separate what-if replay of a synthetic trace.
4. [Port receive IDs](https://webinstudio-plugins.github.io/qnxscope/#codelab/4), abilities, mutex setup and interface headers.
5. [Protect control deadlines](https://webinstudio-plugins.github.io/qnxscope/#codelab/5) in the legacy model and test a separate QNX 8.0 priority change.
6. [Generate a gated SARIF report](https://webinstudio-plugins.github.io/qnxscope/#codelab/6) and download the `aarch64le` toolchain.

| Buildfile migration | Trace profiler |
| --- | --- |
| ![Unified ADAS patch](./docs/images/02-buildfile-diff.png) | ![Pump mutex and dispatch timing](./docs/images/03-trace-profiler.png) |
| **APS migration simulator** | **Live verifier** |
| ![APS budget comparison](./docs/images/04-aps-simulator.png) | ![Editable exercise and checks](./docs/images/05-interactive-codelab.png) |

![Security policy and toolchain controls](./docs/images/06-secpol-toolchain.png)

## Build and verify

```sh
npm ci
npm test
npm run build
npm run dev
```

Run `npm run preview` for the production build at `http://127.0.0.1:4173`. Assets and fonts are served locally. Keep npm’s optional dependencies enabled for esbuild’s platform binary. `npm run docs:codelab` regenerates the written labs from the graded curriculum. The tests check for drift.

For the optional browser regression, install Python Playwright and its Chromium headless shell. Set `PLAYWRIGHT_BROWSERS_PATH` to the same installation directory for the install and run commands. The smoke script defaults to `.qnxscope-local/browsers` in this checkout. Run `python -B tests/workbench_smoke.py` after building, or add `--capture` to refresh the six desktop images. The script tests all seven tabs at 1440×900 and 390×844 using a loopback server with GPU acceleration disabled.

### Optional SDP build

With a QNX SDP 8.0 installation, initialize the host environment and adapt this example for your paths.

```sh
source "$QNX_SDP_ROOT/qnxsdp-env.sh"
node bin/qnxscope.mjs toolchain --arch aarch64le --out build
cmake -S samples/qnx8-sensor-resmgr -B build-sensor -DCMAKE_TOOLCHAIN_FILE="$PWD/build/qnx8-aarch64le.cmake"
cmake --build build-sensor
```

The [sensor sample](./samples/qnx8-sensor-resmgr/) illustrates the target code. The generated image and QEMU scripts require a compatible BSP, staged files, permissions and an appropriate boot format. Verify the image, policy and timing on your intended system.

[MIT license](./LICENSE)
