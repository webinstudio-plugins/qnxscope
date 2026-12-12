// One curriculum drives the interactive editor, live checks and docs/CODELAB.md.
const adas = 'automotive-adas-71-to-80';
const medical = 'medical-infusion-rtos';
const sensor = 'qnx8-sensor-resmgr';
const cli = 'node bin/qnxscope.mjs';
const audit = `${cli} audit samples/${sensor}`;
const tool = `${cli} toolchain --arch aarch64le --out build`;

const build = `[virtual=armle-v7,raw] .bootstrap = {
    startup-imx8qm
    procnto-smp-instr
}
[+script] .script = {
    slogger2
    io-pkt-v6-hc -d e1000 -ptcpip
    ifconfig em0 192.0.2.20/24 up
}
slogger2
io-pkt-v6-hc
ifconfig
libsocket.a`;

const replay = `# protocol=PTHREAD_PRIO_NONE
time_us,pid,thread,prio,event,detail
0,2105,audit_flash_sync,18,THRUNNING,lock=valve_state_mtx
120,2101,bolus_pid_loop,60,THREADY,
132,2101,bolus_pid_loop,60,THRUNNING,
150,2101,bolus_pid_loop,60,THMUTEX,mutex=valve_state_mtx
165,2210,ui_waveform_render,35,THRUNNING,
1090,2105,audit_flash_sync,18,THRUNNING,unlock=valve_state_mtx
1110,2101,bolus_pid_loop,60,THREADY,
1980,2101,bolus_pid_loop,60,THRUNNING,
2000,2101,bolus_pid_loop,60,THNANOSLEEP,`;

const port = `#include <sys/types.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/socket.h>
#include <pthread.h>

int setup(pthread_mutex_t *m) {
    pthread_mutexattr_t attr;
    int rc = pthread_mutexattr_init(&attr);
    if (rc) return rc;
    rc = pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_NONE);
    if (!rc) rc = pthread_mutex_init(m, &attr);
    pthread_mutexattr_destroy(&attr);
    if (rc) return rc;
    return procmgr_ability(0, PROCMGR_ADN_NONROOT |
        PROCMGR_AOP_ALLOW | PROCMGR_AID_INTERRUPTEVENT,
        PROCMGR_AID_EOL);
}

rcvid_t receive_one(int chid) {
    struct ifreq ifr;
    int rcvid = MsgReceive(chid, &ifr, sizeof(ifr), NULL);
    return rcvid;
}`;

const budget = `{
  "cpuPct": {
    "System": 10,
    "critical_ctrl": 20,
    "sensor_fusion": 30,
    "telemetry_log": 40
  },
  "controlCriticalMs": 0,
  "bankruptcy": "BASIC",
  "isolation": false,
  "qnx8TelemetryPriority": 61
}`;

export const CODELAB_MODULES = [
  {
    id: 'migrate', step: 1, title: 'Migrate the ADAS boot image', short: 'Buildfile',
    duration: '8 min', presetId: adas, targetTab: 'buildfile', filename: 'adas-gateway.build', language: 'text',
    summary: 'Move a 7.1 gateway to aarch64le. Replace the PCI stack, package its modules and wait for logging and sockets before configuring em0.',
    keyConcept: 'The Intel PRO/1000 example uses io-sock -m pci -d em. A device path alone cannot establish link readiness. Use if_up -p em0 for the interface.',
    command: `${cli} migrate samples/${adas}/adas-gateway.build`,
    checkpoint: 'Start one stack, include its executable, bus, driver and shared socket library, then place each wait after its producer. This is a BSP fragment.',
    starter: build,
    solution: build.replace('armle-v7', 'aarch64le').replace('    io-pkt-v6-hc -d e1000 -ptcpip',
      '    waitfor /dev/slog 4\n    io-sock -m pci -d em\n    waitfor /dev/socket 5\n    if_up -p em0')
      .replace('io-pkt-v6-hc', 'io-sock\nmods-pci.so\ndevs-em.so\nif_up').replace('libsocket.a', 'libsocket.so'),
  },
  {
    id: 'policy', step: 2, title: 'Constrain the CAN service', short: 'Security policy',
    duration: '7 min', presetId: adas, targetTab: 'secpol', filename: 'adas-gateway.secpol', language: 'text',
    summary: 'Declare telemetry_t, migrate the obsolete interrupt grant and allow attachment only at /dev/adas_can. Telemetry needs no special abilities.',
    keyConcept: 'The example device uses IRQ 48. Limit interrupt access to that example range. nonroot extends a grant to non-root processes too.',
    command: 'secpolcompile -o secpol.bin adas-gateway.secpol',
    checkpoint: 'Use the copy button for the SDP host compile command after saving the edited file. The browser checks the policy text only. Validate all policy units together for deployment.',
    starter: `type adas_can_t;
allow adas_can_t self:ability {
    nonroot
    interruptevent:48
};
allow_attach adas_can_t /dev/*;
allow telemetry_t self:ability *;`,
    solution: `type adas_can_t;
type telemetry_t;
allow adas_can_t self:ability {
    nonroot
    interrupt:48
};
allow_attach adas_can_t /dev/adas_can;`,
  },
  {
    id: 'inversion', step: 3, title: 'Resolve a pump priority inversion', short: 'RTOS trace',
    duration: '10 min', presetId: medical, targetTab: 'trace', filename: 'pump-replay.csv', language: 'csv',
    summary: 'Enable inheritance in the replay. Let the boosted owner release the mutex before the UI runs, then dispatch control within 100 µs of READY.',
    keyConcept: 'In the original synthetic trace the 60-priority loop waits 960 µs on the mutex, then 870 µs for dispatch. Edit this separate what-if CSV only. Preserve the original evidence.',
    command: `${cli} trace samples/${medical}/infusion-trace.csv`,
    checkpoint: 'Keep the three participants, lock, block, unlock, two READY/RUNNING pairs and UI execution. Set the protocol marker to PTHREAD_PRIO_INHERIT. Compare a fresh capture after changing the real mutex attributes.',
    starter: replay,
    solution: replay.replace('PTHREAD_PRIO_NONE', 'PTHREAD_PRIO_INHERIT')
      .replace('165,2210,ui_waveform_render,35', '165,2105,audit_flash_sync,60')
      .replace('1090,2105,audit_flash_sync,18', '320,2105,audit_flash_sync,60')
      .replace('1110,', '330,').replace('1980,', '342,').replace('2000,', '365,') +
      '\n370,2210,ui_waveform_render,35,THRUNNING,',
  },
  {
    id: 'port', step: 4, title: 'Port the resource manager', short: 'C/C++ port',
    duration: '8 min', presetId: adas, targetTab: 'porting', filename: 'adas_resmgr.c', language: 'c',
    summary: 'Preserve the full receive ID, include the interface header, update the interrupt ability and initialize the mutex with explicit inheritance.',
    keyConcept: 'In QNX OS 8.0 rcvid_t is signed and 64-bit. Preserve it from MsgReceive through any stored ID and reply. Explicit inheritance documents the QNX default.',
    command: 'qcc -Vgcc_ntoaarch64le -c adas_resmgr.c -o adas_resmgr.o',
    checkpoint: 'Compile the edited exercise fragment in an SDP environment. A real port also needs an IST or event design for legacy InterruptAttach calls.',
    starter: port,
    solution: port.replace('#include <pthread.h>', '#include <net/if.h>\n#include <pthread.h>')
      .replace('PTHREAD_PRIO_NONE','PTHREAD_PRIO_INHERIT').replace('PROCMGR_AID_INTERRUPTEVENT','PROCMGR_AID_INTERRUPT')
      .replace('int rcvid =', 'rcvid_t rcvid ='),
  },
  {
    id: 'isolation', step: 5, title: 'Isolate runaway telemetry', short: 'APS migration',
    duration: '9 min', presetId: medical, targetTab: 'aps', filename: 'telemetry-budget.json', language: 'json',
    summary: 'Enable legacy isolation, reserve 1 ms or more of critical time for control and keep telemetry at or below 15%. Then lower its QNX 8.0 priority below control (60).',
    keyConcept: 'QNX OS 8.0 discontinued APS. Compare a 7.1 budget experiment with an independent 8.0 priority-only replay. Passing both simulations gives no hardware guarantee.',
    command: 'on -p22f telemetry_tx',
    checkpoint: 'Keep the total at 100% and use BASIC or CANCEL_BUDGET. Try 33% for control and 42% for fusion. Pass all eight control deadlines without bankruptcy in both replays.',
    starter: budget,
    solution: budget.replace('20,','33,').replace('30,','42,').replace('40\n','15\n')
      .replace('Ms": 0','Ms": 1').replace('false','true').replace('61','22'),
  },
  {
    id: 'ci', step: 6, title: 'Gate a release and generate CMake', short: 'CI & toolchain',
    duration: '8 min', presetId: sensor, targetTab: 'porting', filename: 'qnxscope-ci.sh', language: 'sh',
    summary: 'Emit a SARIF 2.1.0 report for the sensor sample, block critical findings and generate a QNX SDP 8.0 aarch64le CMake toolchain in build/.',
    keyConcept: 'An exit code of 2 signals the critical gate. Publish reports before failing the job. The verifier parses two commands and generates artifacts in memory.',
    command: `${audit} --format sarif --fail-on-critical > qnxscope.sarif\n${tool}`,
    checkpoint: 'Use the exact output names qnxscope.sarif and build. Check gcc_ntoaarch64le in the generated toolchain and compare the clean sensor sample to the blocked ADAS fixture.',
    starter: `${audit} --format json > qnxscope.json\n${cli} toolchain --arch x86_64 --out build`,
    solution: `${audit} --format sarif --fail-on-critical > qnxscope.sarif\n${tool}`,
  },
];
