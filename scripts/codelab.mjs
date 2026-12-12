import { readFileSync, writeFileSync } from 'node:fs';
import { buildUnifiedDiff } from '../core/diff.js';
import { CODELAB_MODULES, verifyLab } from '../core/codelab.js';

const file = new URL('../docs/CODELAB.md', import.meta.url);
const fence = (lang, body) => '```' + lang + '\n' + body.trimEnd() + '\n```';
const base = 'https://webinstudio-plugins.github.io/qnxscope/';
const paths = {
  migrate: 'adas-gateway.build', policy: 'adas-gateway.secpol', inversion: 'infusion-trace.csv',
  port: 'adas_resmgr.c', ci: 'qnx8-aarch64le.cmake',
};
const extra = {
  migrate: `Compare the short editor exercise with the [full ADAS fixture](../samples/automotive-adas-71-to-80/adas-gateway.build). The latter also has two competing legacy priority flags. Both map to \`qnx.priority\`. Review the choice of 24 over 22. QNXScope puts values in the file passed through \`io-sock -o config=...\`. The \`sysctl -w\` annotations explain the mapping. Startup tunables cannot be assumed writable at runtime. Check the [migration table](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.migration/topic/migrate_from_io-sock_71.html) and [io-sock configuration format](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/i/io-sock.html).`,
  policy: `Try deleting the declaration for \`telemetry_t\` or replacing \`interrupt:48\` with an unrestricted grant. Run the verifier again. Keep wildcard templates commented until the service owner can justify each permission. \`secpolcompile\` without \`-o\` checks syntax. Loading a reviewed binary on the target is a separate step. See the [policy language](https://qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html) and [compiler](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/secpolcompile.html).`,
  inversion: `Inspect line 6 of the original CSV. The UI thread (35) runs while the control loop (60) waits for the flash worker (18). Follow the sampler from THMUTEX at 150 µs to THREADY at 1,110 µs, then to THRUNNING at 1,980 µs. Four interrupt completions also occur within 320 µs. The compact exercise deliberately isolates mutex contention. Its protocol comment tells the verifier which mutex behavior to simulate.

In the [fault injection source](../samples/medical-infusion-rtos/bolus_controller.c), change \`PTHREAD_PRIO_NONE\` to \`PTHREAD_PRIO_INHERIT\`. QNX normally enables inheritance by default. For a real diagnosis, check the holder’s effective priority, CPU affinity and state. See [QNX mutex protocols](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_mutexattr_setprotocol.html) and [traceprinter output](https://qnx.com/developers/docs/8.0/com.qnx.doc.sat/topic/datainterpretation_Using_traceprinter.html).`,
  port: `Compare the complete [sensor resource manager](../samples/qnx8-sensor-resmgr/main.c) with the focused exercise. Check \`rcvid_t\` in every storage location. Porting \`slogf\` requires a registered buffer and a suitable message code. A textual rename would lose that work. See the [kernel migration notes](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.migration/topic/kernel.html).`,
  isolation: `Use **Open simulator** to load your legacy JSON into the [APS simulator](${base}#aps). Reduce the control share to 10%, increase fusion to 65%, keep System at 10% and telemetry at 15%, then compare the three policies. With 1 ms of critical time, BASIC temporarily suspends critical eligibility and CANCEL_BUDGET removes it. REBOOT ends the simulated run. Never apply a reboot policy to a live system as part of this exercise.

The command below is an independent QNX 8.0 priority example. It needs your own \`telemetry_tx\` executable and sets the initial thread priority. It provides no percentage reservation. [QNX lists APS as discontinued](https://www.qnx.com/developers/docs/relnotes8.0/com.qnx.doc.discontinuation_notice/topic/general.html). Use [7.1 aps commands](https://qnx.com/developers/docs/7.1/com.qnx.doc.neutrino.utilities/topic/a/aps.html) only with a compatible legacy image.`,
  ci: `After passing, download both artifacts. Open the SARIF file and find \`runs[0].results\`. The clean sample should have an empty array. Run a second audit against \`samples/automotive-adas-71-to-80\` and inspect a nonempty result’s rule, region and fix. In a workflow, upload the report before enforcing the nonzero exit. See the [10-line workflow](./examples/qnxscope-ci.yml) and [GitHub SARIF support](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support).`,
};

function lesson(lab) {
  const initial = verifyLab(lab, lab.starter);
  const final = verifyLab(lab, lab.solution);
  if (initial.passed || !final.passed) throw new Error('Unexpected lab outcome for ' + lab.id);
  const path = paths[lab.id];
  const input = path ? ` · [Full fixture](../samples/${lab.presetId}/${path})` : '';
  const diff = buildUnifiedDiff(lab.starter, lab.solution, lab.filename);
  return `## Lab ${lab.step} — ${lab.title}

**${lab.duration}** · [Open Lab ${lab.step} in the workbench](${base}#codelab/${lab.step}) · **${lab.short}**${input}

${lab.summary}

${lab.keyConcept}

### Edit \`${lab.filename}\`

${fence(lab.language, lab.starter)}

**First run** · ${initial.evidence}${initial.hint ? '\n\n**Verifier hint** · ' + initial.hint : ''}

${final.checks.map(c => '- [ ] ' + c.label).join('\n')}

${lab.checkpoint}

${extra[lab.id]}

### ${['Host audit of the full fixture','Optional SDP host compile','Host analysis of the original fixture','Optional SDP host compile','Optional QNX 8.0 target command','CI commands at the repository root'][lab.step - 1]}

${fence('sh', lab.command)}

<details>
<summary>Show solution diff</summary>

${fence('diff', diff.unifiedText.replace(/^ +$/gm, ''))}

**Verified solution** · ${final.evidence}

</details>`;
}

const markdown = `# QNX 8.0 Codelab

<!-- Generated by npm run docs:codelab from core/lessons.js and scripts/codelab.mjs. -->

[Open the interactive Codelab](${base}#codelab) · [Workbench guide](../README.md) · **6 labs · 50 minutes**

Start with a 7.1 automotive image. Migrate its network stack and security policy, investigate a synthetic pump trace, then bring the resource manager and release gate forward to QNX OS 8.0.

## Before you begin

Use the workbench in a browser or run the checkout locally with Node.js 22 or 24 and npm. These exercises require no QNX target. Optional \`qcc\` and \`secpolcompile\` commands need an initialized QNX SDP 8.0 host. Run \`on\` only on a suitable target. Commands assume a POSIX shell and the repository root unless they name a saved exercise file.

${fence('sh','npm ci\nnpm test\nnpm run dev')}

1. Open the local URL printed by Vite and select **Codelab**.
2. Click **Run Live Verifier** on the starter. Read the failed checks, edit the exercise and run again.
3. Use **Show Solution Diff** if stuck. **Use solution** fills the editor. **Run Live Verifier** awards credit only when all checks pass.
4. Use **Save file** for a separate local copy. **Open sample** loads the corresponding workbench preset and replaces the current analysis buffers. Save any work there first.
5. Drafts and verified progress stay in this browser when local storage is available. Editing an answer clears its credit until it passes again.

The web verifier runs JavaScript analyzers and scheduling experiments. It never executes pasted commands, compiles code or edits the original trace. A host pass describes the checks below. You still need BSP integration, target measurements and policy review.

![Live verifier and source editor](./images/05-interactive-codelab.png)

${CODELAB_MODULES.map(lesson).join('\n\n---\n\n')}

## Finish at 6/6

Reload the Codelab and check that the six steps remain complete. For a regression drill, change the final toolchain to \`x86_64\`. The lab should return to 5/6 because this exercise requires ARM64. Restore \`aarch64le\` and run the verifier again.

For a real project, start with a read-only [CLI audit and migration preview](../README.md#host-cli). Keep the original capture and compare a fresh run under equivalent load.
`;

if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== markdown) throw new Error('Run npm run docs:codelab to refresh docs/CODELAB.md.');
} else {
  writeFileSync(file, markdown, 'utf8');
}
