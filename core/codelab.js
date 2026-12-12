import { analyzeBuildfile } from './buildfile_analyzer.js';
import { analyzeSecpol } from './secpol_analyzer.js';
import { analyzeTrace, parseTraceLog } from './trace_analyzer.js';
import { maskC, scanPortingSource, generateToolchainBundle } from './port_scanner.js';
import { defaultApsConfig, simulateAps } from './aps_simulator.js';
import { CODELAB_MODULES, SAMPLE_BUNDLES } from './presets.js';
import { planFix, summarize } from './fixer.js';
import { toSarif } from './reporters.js';

export { CODELAB_MODULES };
const unremarked = text => text.replace(/#[^\n]*/g, '');

function migrate(text, check) {
  const r = analyzeBuildfile(text);
  const code = unremarked(text);
  const script = code.match(/\[\+script\]\s+\.script\s*=\s*\{([^}]*)\}/)?.[1] ?? '';
  const rows = script.split('\n').map(line => line.trim()).filter(Boolean);
  const stack = rows.filter(l => /^io-sock\b/.test(l));
  const ordered = (...patterns) => {
    let i = -1;
    return patterns.every(p => (i = rows.findIndex((line, n) => n > i && p.test(line))) !== -1);
  };
  const files = code.slice(code.lastIndexOf('}') + 1).split('\n').map(l => l.trim());
  check('Target aarch64le with the instrumented kernel', r.metadata.architecture === 'aarch64le' && r.metadata.isInstrumentedKernel);
  check('Launch a single io-sock PCI stack with em', stack.length === 1 && /-m\s+pci\b/.test(stack[0]) && /-d\s+em\b/.test(stack[0]) &&
    !r.findings.some(f => /IOPKT|IOSOCK/.test(f.id)));
  check('Package logging, network tools, both modules and shared libsocket',
    ['slogger2','io-sock','ifconfig','mods-pci.so','devs-em.so','libsocket.so'].every(file => files.includes(file)) && !r.counts.critical);
  check('Wait for /dev/slog before the stack', ordered(/^slogger2\b/, /^waitfor\s+\/dev\/slog\b/, /^io-sock\b/));
  check('Wait for /dev/socket and em0 before ifconfig', files.includes('if_up') && rows.filter(l => /^ifconfig\b/.test(l)).length === 1 &&
    ordered(/^io-sock\b/, /^waitfor\s+\/dev\/socket\b/, /^if_up\s+-p\s+em0\b/, /^ifconfig\s+em0\b/) &&
    !r.findings.some(f => f.id.includes('RACE')));
  return { evidence: `${r.metadata.architecture} · ${r.counts.critical} critical · ${r.diff.changedLines} proposed line edits` };
}

function policy(text, check) {
  const r = analyzeSecpol(text, 'adas-gateway.secpol');
  const code = unremarked(text);
  const can = r.matrix.find(t => t.type === 'adas_can_t');
  const telemetry = r.matrix.find(t => t.type === 'telemetry_t');
  const statements = code.split(';').map(s => s.trim().replace(/\s+/g,' ')).filter(Boolean);
  const declaration = /^type (?:adas_can_t|telemetry_t)$/;
  const interrupt = /^allow adas_can_t self\s*:\s*ability\s*\{\s*nonroot interrupt:48\s*\}$/;
  check('Declare both service types', can?.declared && telemetry?.declared && statements.filter(s => declaration.test(s)).length === 2 &&
    !r.findings.some(f => f.id.includes('MISSING_TYPE')));
  check('Grant nonroot interrupt:48 to adas_can_t', can?.abilities.includes('interrupt:48') && statements.some(s => interrupt.test(s)) &&
    can.abilities.every(a => ['nonroot','interrupt:48'].includes(a)) && !/\binterruptevent\b/.test(code));
  check('Remove wildcard and telemetry ability grants', telemetry?.abilities.length === 0 && !/\*|\ball\b/.test(code) && !r.counts.critical);
  check('Restrict attachment to /dev/adas_can and keep only the four required statements', can?.attachPaths.length === 1 &&
    can.attachPaths[0] === '/dev/adas_can' && !telemetry?.attachPaths.length && code.trim().endsWith(';') && statements.length === 4);
  return { evidence: `${r.declaredTypes.length} types · ${r.counts.critical} critical · compile with SDP 8.0` };
}

function inversion(text, check) {
  const trace = analyzeTrace(text);
  const events = parseTraceLog(text);
  const find = (thread, event, pattern = /./) => events.find(e => e.thread === thread && e.event === event && pattern.test(e.detail || ' '));
  const owner = 'audit_flash_sync', loop = 'bolus_pid_loop';
  const lock = find(owner, 'THRUNNING', /\block=valve_state_mtx\b/);
  const block = find(loop, 'THMUTEX', /\bmutex=valve_state_mtx\b/);
  const unlock = find(owner, 'THRUNNING', /\bunlock=valve_state_mtx\b/);
  const ui = find('ui_waveform_render', 'THRUNNING');
  const firstReady = find(loop, 'THREADY'), firstRun = find(loop, 'THRUNNING');
  const up = events.find(e => e.thread === loop && e.event === 'THREADY' && e.timeUs > block?.timeUs);
  const dispatch = events.find(e => e.thread === loop && e.event === 'THRUNNING' && e.timeUs >= up?.timeUs);
  const wait = trace.intervals.find(s => s.state === 'BLOCKED_MUTEX' && s.thread === loop);
  const boosted = events.find(e => e.thread === owner && e.event === 'THRUNNING' && e.prio === 60 &&
    e.timeUs > block?.timeUs && e.timeUs < unlock?.timeUs);
  const replay = simulateAps({ scenario: 'medical', isolation: false, inherit: /^#\s*protocol=PTHREAD_PRIO_INHERIT\s*$/m.test(text) });
  check('Select PTHREAD_PRIO_INHERIT in the replay', !replay.summary.deadlineMisses && !text.includes('PTHREAD_PRIO_NONE'));
  check('Keep the owner at 18 and the blocked loop at 60', lock?.prio === 18 && block?.prio === 60 && lock.timeUs < block.timeUs &&
    events.some(e => e.thread === loop && e.event === 'THRUNNING' && e.timeUs < block.timeUs));
  check('Boost the owner, unlock, then run the UI at 35', boosted && ui?.prio === 35 && unlock.timeUs < ui.timeUs && !trace.summary.priorityInversions);
  check('Shorten the original 960 µs wait without removing it', wait && !wait.truncated && wait.durationUs < 960 && unlock?.timeUs <= up?.timeUs);
  check('Preserve both dispatches and stay within 100 µs', dispatch?.prio === 60 && firstRun?.prio === 60 &&
    firstReady?.timeUs <= firstRun.timeUs && firstRun.timeUs < block?.timeUs && firstReady?.prio === 60 && up?.prio === 60 &&
    trace.summary.maxLatencyUs <= 100 && events.filter(e => e.thread === loop && e.event === 'THREADY').length === 2 &&
    events.filter(e => e.thread === loop && e.event === 'THRUNNING').length >= 2 &&
    events.every((e,i) => i === 0 || e.line > events[i-1].line));
  const late = up && dispatch && dispatch.timeUs - up.timeUs > 100;
  const hint = late ? `The loop was READY at ${up.timeUs} µs. Move its next THRUNNING event from ${dispatch.timeUs} µs to a time between ${up.timeUs} and ${up.timeUs + 100} µs. Keep the replay in time order.` : '';
  return { hint, evidence: `${trace.summary.priorityInversions} inversions · ${wait?.durationUs ?? '—'} µs blocked · ${trace.summary.maxLatencyUs} µs max dispatch` };
}

function port(text, check) {
  const r = scanPortingSource(text);
  const code = maskC(text).replace(/\s+/g, ' ');
  const absent = id => !r.findings.some(f => f.id === id);
  check('Keep rcvid_t through receive and return', absent('PORT_RCVID_INT_TYPE') &&
    /\brcvid_t receive_one\s*\(/.test(code) && /\brcvid_t rcvid\s*=\s*MsgReceive\s*\(/.test(code) && /\breturn rcvid\s*;/.test(code));
  check('Use PROCMGR_AID_INTERRUPT in procmgr_ability', absent('PORT_PROCMGR_INTERRUPTEVENT') &&
    /procmgr_ability\s*\([^;]*\bPROCMGR_AID_INTERRUPT\b[^;]*PROCMGR_AID_EOL/.test(code));
  check('Include <net/if.h> before using struct ifreq', /#\s*include\s*<net\/if\.h>.*struct ifreq\b/.test(code) && absent('PORT_IOSOCK_LEAN_HEADERS'));
  check('Initialize and use mutex attributes with inheritance', absent('PORT_MUTEX_NO_PRIO_INHERIT') &&
    /pthread_mutexattr_init\(\s*&attr\s*\).*pthread_mutexattr_setprotocol\(\s*&attr\s*,\s*PTHREAD_PRIO_INHERIT\s*\).*pthread_mutex_init\(\s*m\s*,\s*&attr\s*\)/.test(code));
  check('Resolve all critical porting findings', !r.counts.critical && r.lineCount > 1);
  return { evidence: `${r.portScore}/100 · ${r.counts.critical} critical · ${r.counts.high} high` };
}

export function labBudgetConfig(text) {
  const input = JSON.parse(text);
  const config = defaultApsConfig('telemetry');
  config.isolation = input.isolation;
  config.policy = input.bankruptcy;
  for (const p of config.partitions) p.budgetPct = input.cpuPct?.[p.name];
  config.partitions[1].criticalMs = input.controlCriticalMs;
  const target = { ...config, isolation: false, partitions: config.partitions.map(p => ({ ...p })) };
  target.partitions[3].priority = input.qnx8TelemetryPriority;
  return { config, target };
}

function isolation(text, check) {
  const { config, target } = labBudgetConfig(text);
  const legacy = simulateAps(config).summary;
  const modern = simulateAps(target).summary;
  check('Allocate 100% across four partitions and enable isolation', config.isolation && config.partitions.every(p => p.budgetPct > 0));
  check('Keep telemetry at 15% or less and reserve control time', config.partitions[3].budgetPct <= 15 && config.partitions[1].criticalMs >= 1);
  check('Meet eight legacy deadlines without bankruptcy', legacy.deadlines === 8 && !legacy.deadlineMisses && !legacy.bankruptcies && config.policy !== 'REBOOT');
  check('Lower the 8.0 telemetry priority below 60', target.partitions[3].priority < target.partitions[1].priority);
  check('Meet eight deadlines without APS on the 8.0 replay', modern.deadlines === 8 && !modern.deadlineMisses);
  return { evidence: `Deadline misses · 7.1 model ${legacy.deadlineMisses}/8 · 8.0 model ${modern.deadlineMisses}/8 · ${legacy.criticalUs} µs critical` };
}

function samplePlans(index) {
  const b = SAMPLE_BUNDLES[index];
  return ['buildfile','secpol','trace','source'].map(kind =>
    planFix(b[kind], `samples/${b.id}/${b[kind + 'Name']}`, kind));
}

// Restricted grammar. Never evaluate learner-provided shell text.
function ci(text, check) {
  const commands = unremarked(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const [audit, build] = commands;
  const flags = audit?.match(/^node\s+bin\/qnxscope\.mjs\s+audit\s+samples\/qnx8-sensor-resmgr\s+([^>]+)\s*>\s*qnxscope\.sarif$/)?.[1]?.trim().replace(/\s+/g,' ') ?? '';
  const model = samplePlans(2);
  const sarif = toSarif(model);
  const fromCli = /^node\s+bin\/qnxscope\.mjs\s+toolchain\s+--arch\s+(aarch64le|x86_64)\s+--out\s+build\/?$/.exec(build);
  const bundle = fromCli && generateToolchainBundle({ arch: fromCli[1] });
  const gate = flags.split(' ').includes('--fail-on-critical');
  const cleanExit = gate && summarize(model).totals.critical ? 2 : 0;
  const blockedExit = gate && summarize(samplePlans(0)).totals.critical ? 2 : 0;
  check('Write SARIF 2.1.0 to qnxscope.sarif', commands.length === 2 && /\bformat sarif\b/.test(flags) && sarif.version === '2.1.0');
  check('Gate the exact audit command on critical results', ['--format sarif --fail-on-critical','--fail-on-critical --format sarif'].includes(flags));
  check('Pass the sensor sample and reject ADAS', cleanExit === 0 && blockedExit === 2 && !sarif.runs[0].results.length);
  check('Generate the aarch64le CMake file in build/', bundle?.arch === 'aarch64le' && bundle.cmakeToolchain.includes('gcc_ntoaarch64le'));
  return {
    evidence: `Host replay · sensor exit ${cleanExit} · ADAS exit ${blockedExit} · ${bundle?.qccVariant ?? 'no toolchain'}`,
    artifacts: bundle ? [
      { name: 'qnxscope.sarif', content: JSON.stringify(sarif, null, 2) + '\n' },
      { name: bundle.cmakeFilename, content: bundle.cmakeToolchain },
    ] : [],
  };
}

const checksById = { migrate, policy, inversion, port, isolation, ci };
export function verifyLab(lab, source) {
  const module = CODELAB_MODULES.find(m => m.id === lab || m.step === lab || m.id === lab?.id);
  if (!module) throw new Error('Unknown lab.');
  const checks = [];
  const check = (label, pass) => checks.push({ label, pass: !!pass });
  let info = {};
  try {
    if (typeof source !== 'string' || !source.trim()) throw new Error('Enter the exercise source to begin.');
    if (source.length > 100000) throw new Error('Keep this exercise under 100,000 characters.');
    info = checksById[module.id](source.replace(/\r\n/g, '\n'), check);
  } catch (error) {
    check(error instanceof SyntaxError ? 'Fix the JSON syntax and try again.' : error.message, false);
  }
  const passed = checks.length > 0 && checks.every(c => c.pass);
  return { ...info, artifacts: passed ? info.artifacts ?? [] : [], checks, passed };
}
