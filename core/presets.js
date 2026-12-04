/**
 * Authentic QNX OS 8.0 sample bundles and 6-lab interactive Codelab curriculum.
 * Used identically by the web workbench and verified against the on-disk samples/ corpus.
 */

export const SAMPLE_BUNDLES = [
  {
    id: 'automotive-adas-71-to-80',
    name: 'Automotive ADAS Gateway (QNX 7.1 -> 8.0 Migration)',
    domain: 'Automotive & Mobility',
    target: 'armv7 -> aarch64le',
    tagline: 'Legacy QNX 7.1 IFS with io-pkt, deprecated io-sock flags, interruptevent secpol, and int rcvid.',
    expectedState: 'BLOCK_RELEASE',
    buildfileName: 'adas-gateway.build',
    secpolName: 'adas-gateway.secpol',
    traceName: 'adas-traceprinter.csv',
    sourceName: 'adas_resmgr.c',
    buildfile: `[virtual=armv7,raw] .bootstrap = {
    startup-imx8qm -D pl011
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp -v
}

[+script] .script = {
    display_msg "Booting ADAS Gateway (Legacy QNX 7.1 BSP)"
    slogger2 -b 64
    secpolgenerate -f /tmp/generated.secpol
    io-pkt-v6-hc -d e1000 -ptcpip
    io-sock -o timer_pulse_prio=24,taskq_pulse_prio=22,netisr_threads=4 -d em
    ifconfig em0 192.168.10.20/24 up
    adas_can_bridge &
    tracelogger -n 1 -s 5 -f /tmp/adas.kev &
}

[type=link] /bin/sh=/proc/boot/ksh
[type=link] /usr/lib/ldqnx-64.so.2=/proc/boot/libc.so.6

libc.so
libsocket.a
libsecpol.so
libregex.so
libz.so

[data=c]
slogger2
io-pkt-v6-hc
io-sock
ifconfig
tracelogger
adas_can_bridge`,
    secpol: `# ADAS Gateway Security Policy (Legacy QNX 7.1)
type adas_can_t;
type telemetry_t;

allow adas_can_t self:ability pathspace interrupt interruptevent;
allow adas_can_t self:ability setuid mem_phys;
allow_attach adas_can_t /dev/*;

allow telemetry_t self:ability *;
allow diag_unregistered_t self:ability pathspace;`,
    trace: `time_us,cpu,class,event,pid,tid,thread,prio,policy,partition,budget_pct,detail
100,0,THREAD,THRUNNING,4102,1,can_rx_worker,24,FIFO,ADAS_Control,45,lock=can_bus_mtx
210,0,THREAD,THREADY,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,wakeup=timer_1khz
225,0,THREAD,THRUNNING,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,dispatch
245,0,THREAD,THMUTEX,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,mutex=can_bus_mtx owner=can_rx_worker:24
260,0,THREAD,THRUNNING,4150,2,ota_decompress,40,RR,Infotainment,25,preempt_medium_prio
680,0,INT,INT_ENTR,0,0,irq_48,255,FIFO,Kernel,,irq=48
910,0,INT,INT_EXIT,0,0,irq_48,255,FIFO,Kernel,,irq=48
950,0,THREAD,THRUNNING,4150,2,ota_decompress,40,RR,Infotainment,25,resume_decompress
1420,0,THREAD,THRUNNING,4102,1,can_rx_worker,24,FIFO,ADAS_Control,45,unlock=can_bus_mtx
1430,0,THREAD,THREADY,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,unblocked
1720,0,THREAD,THRUNNING,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,brake_actuate
1740,0,COMM,MSG_SENDV,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,ch=actuator_ch
1820,0,COMM,MSG_REPLYV,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,ch=actuator_ch
1900,0,THREAD,THNANOSLEEP,4101,1,adas_brake_ctrl,63,FIFO,ADAS_Control,45,cycle_done`,
    source: `/* Legacy QNX 7.1 ADAS CAN-Ethernet Resource Manager */
#include <stdio.h>
#include <stdlib.h>
#include <pthread.h>
#include <sys/socket.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/slog.h>

/* Legacy Makefile note: LIBVPATH += $(QNX_TARGET)/aarch64le/lib/io-sock */
/* Legacy linker flag: -Wl,-Bstatic -lsocket */

static pthread_mutex_t can_bus_mtx;

int configure_nic_and_loop(int chid) {
    struct ifreq ifr;
    pthread_mutex_init(&can_bus_mtx, NULL);

    procmgr_ability(0,
        PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_INTERRUPTEVENT,
        PROCMGR_AID_EOL);

    InterruptAttach(48, NULL, NULL, 0, 0);
    slogf(_SLOG_SETCODE(1, 0), _SLOG_INFO, "ADAS gateway listening on %s", ifr.ifr_name);

    int rcvid = MsgReceive(chid, &ifr, sizeof(ifr), NULL);
    return rcvid;
}`,
  },
  {
    id: 'medical-infusion-rtos',
    name: 'Medical Infusion Pump (RTOS Priority Inversion & APS Overrun)',
    domain: 'Robotics & Medical',
    target: 'aarch64le',
    tagline: 'QNX 8.0 image passes boot checks, but SAT trace exposes a 960 us priority inversion & IRQ storm.',
    expectedState: 'BLOCK_RELEASE',
    buildfileName: 'infusion-pump.build',
    secpolName: 'infusion-pump.secpol',
    traceName: 'infusion-trace.csv',
    sourceName: 'bolus_controller.c',
    buildfile: `[virtual=aarch64le,raw] .bootstrap = {
    startup-bcm2712-rpi5 -D pl011
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v
}

[+script] .script = {
    display_msg "Booting Medical Infusion Pump (QNX OS 8.0 aarch64le)"
    slogger2 -b 128
    waitfor /dev/slog 4
    on -T io_sock_t -u 120:120 io-sock -m pci -d genic
    waitfor /dev/socket 5
    sysctl -w qnx.priority=24
    sysctl -w net.isr.maxthreads=2
    on -T pump_ctrl_t -u 100:100 pump_bolus_daemon &
}

[autoso]
[uid=0 gid=0 perms=0444] /proc/boot/secpol.bin=secpol.bin
mods-pci.so
slogger2
io-sock
sysctl
pump_bolus_daemon`,
    secpol: `# Medical Infusion Pump QNX 8.0 Security Policy
type io_sock_t;
type pump_ctrl_t;

allow io_sock_t self:ability pathspace interrupt nonroot;
allow_attach io_sock_t /dev/socket;

allow pump_ctrl_t self:ability pathspace interrupt nonroot;
allow_attach pump_ctrl_t /dev/infusion_bolus;`,
    trace: `time_us,cpu,class,event,pid,tid,thread,prio,policy,partition,budget_pct,detail
0,0,THREAD,THRUNNING,2105,1,audit_flash_sync,18,FIFO,Logging,20,lock=valve_state_mtx
120,0,THREAD,THREADY,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,wakeup=1ms_tick
132,0,THREAD,THRUNNING,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,dispatch
150,0,THREAD,THMUTEX,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,mutex=valve_state_mtx owner=audit_flash_sync:18
165,0,THREAD,THRUNNING,2210,3,ui_waveform_render,35,RR,Display_UI,20,preempt_medium_prio
320,0,INT,INT_ENTR,0,0,irq_72,255,FIFO,Kernel,,irq=72
360,0,INT,INT_EXIT,0,0,irq_72,255,FIFO,Kernel,,irq=72
430,0,INT,INT_ENTR,0,0,irq_72,255,FIFO,Kernel,,irq=72
470,0,INT,INT_EXIT,0,0,irq_72,255,FIFO,Kernel,,irq=72
540,0,INT,INT_ENTR,0,0,irq_72,255,FIFO,Kernel,,irq=72
580,0,INT,INT_EXIT,0,0,irq_72,255,FIFO,Kernel,,irq=72
640,0,INT,INT_ENTR,0,0,irq_72,255,FIFO,Kernel,,irq=72
680,0,INT,INT_EXIT,0,0,irq_72,255,FIFO,Kernel,,irq=72
700,0,THREAD,THRUNNING,2210,3,ui_waveform_render,35,RR,Display_UI,20,render_burst
1090,0,THREAD,THRUNNING,2105,1,audit_flash_sync,18,FIFO,Logging,20,unlock=valve_state_mtx
1110,0,THREAD,THREADY,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,unblocked
1980,0,THREAD,THRUNNING,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,bolus_step_late
2010,0,COMM,MSG_SENDV,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,ch=valve_drv
2045,0,COMM,MSG_REPLYV,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,ch=valve_drv
2100,0,THREAD,THNANOSLEEP,2101,1,bolus_pid_loop,60,FIFO,Safety_Control,50,done`,
    source: `/* Medical Infusion Pump Bolus Control Loop (QNX 8.0) */
#include <pthread.h>
#include <sys/neutrino.h>
#include <sys/slog2.h>

static pthread_mutex_t valve_state_mtx;

int init_valve_sync(void) {
    /* BUG: Missing PTHREAD_PRIO_INHERIT causes 960us priority inversion under UI load */
    return pthread_mutex_init(&valve_state_mtx, NULL);
}`,
  },
  {
    id: 'qnx8-sensor-resmgr',
    name: 'Autonomous Robotics Sensor Node (Clean QNX 8.0 Reference)',
    domain: 'Developer Tooling & Host Tools',
    target: 'aarch64le',
    tagline: 'Production-hardened QNX OS 8.0 aarch64le reference: io-sock + sysctl, secpol.bin, rcvid_t, <18 us RTOS jitter.',
    expectedState: 'QNX8_VERIFIED',
    buildfileName: 'sensor-node.build',
    secpolName: 'sensor-node.secpol',
    traceName: 'sensor-trace.csv',
    sourceName: 'main.c',
    buildfile: `[virtual=aarch64le,raw] .bootstrap = {
    startup-qemu-virt -D pl011
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v
}

[+script] .script = {
    display_msg "Booting QNXScope Reference Sensor Node (QNX OS 8.0 aarch64le)"
    slogger2 -b 128
    waitfor /dev/slog 4
    on -T io_sock_t -u 120:120 io-sock -m pci -d vtnet
    waitfor /dev/socket 5
    sysctl -w qnx.priority=24
    sysctl -w net.isr.maxthreads=2
    ifconfig vtnet0 10.0.2.15/24 up
    on -T sensor_resmgr_t -u 100:100 qnx8_sensor_resmgr &
}

[autoso]
[uid=0 gid=0 perms=0444] /proc/boot/secpol.bin=secpol.bin
mods-pci.so
slogger2
io-sock
sysctl
ifconfig
qnx8_sensor_resmgr`,
    secpol: `# Hardened QNX OS 8.0 Security Policy (compiled via secpolcompile -o secpol.bin sensor-node.secpol)
type io_sock_t;
type sensor_resmgr_t;

allow io_sock_t self:ability pathspace interrupt nonroot;
allow_attach io_sock_t /dev/socket;

allow sensor_resmgr_t self:ability pathspace interrupt nonroot;
allow_attach sensor_resmgr_t /dev/qnxscope_imu;`,
    trace: `time_us,cpu,class,event,pid,tid,thread,prio,policy,partition,budget_pct,detail
0,0,THREAD,THREADY,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,wakeup=1khz
11,0,THREAD,THRUNNING,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,lock=imu_ring_pi_mtx
64,0,COMM,MSG_SENDV,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,ch=planner_ch
79,0,COMM,MSG_REPLYV,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,ch=planner_ch
110,0,THREAD,THNANOSLEEP,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,unlock=imu_ring_pi_mtx
125,0,THREAD,THRUNNING,3055,1,telemetry_tx,22,RR,Telemetry,30,send_frame
420,0,THREAD,THREADY,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,wakeup=1khz
434,0,THREAD,THRUNNING,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,lock=imu_ring_pi_mtx
490,0,COMM,MSG_SENDV,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,ch=planner_ch
504,0,COMM,MSG_REPLYV,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,ch=planner_ch
545,0,THREAD,THNANOSLEEP,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,unlock=imu_ring_pi_mtx
560,1,INT,INT_ENTR,0,0,irq_33,255,FIFO,Kernel,,irq=33
582,1,INT,INT_EXIT,0,0,irq_33,255,FIFO,Kernel,,irq=33
600,0,THREAD,THRUNNING,3055,1,telemetry_tx,22,RR,Telemetry,30,idle_flush
990,0,THREAD,THREADY,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,wakeup=1khz
1006,0,THREAD,THRUNNING,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,lock=imu_ring_pi_mtx
1120,0,THREAD,THNANOSLEEP,3010,1,imu_resmgr_rt,62,FIFO,Sensor_RT,55,unlock=imu_ring_pi_mtx`,
    source: `/* Idiomatic QNX OS 8.0 aarch64le Real-Time IMU Resource Manager */
#include <sys/types.h>
#include <sys/socket.h>
#include <net/if.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/slog2.h>
#include <pthread.h>

#ifndef __RCVID_T_SIZE
typedef int rcvid_t;
#endif

static pthread_mutex_t imu_ring_pi_mtx;

int init_qnx8_node(int chid) {
    pthread_mutexattr_t attr;
    pthread_mutexattr_init(&attr);
    pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);
    pthread_mutex_init(&imu_ring_pi_mtx, &attr);

    procmgr_ability(0,
        PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_INTERRUPT,
        PROCMGR_AID_EOL);

    rcvid_t rcvid = MsgReceive(chid, NULL, 0, NULL);
    return (int)rcvid;
}`,
  },
];

export const CODELAB_MODULES = [
  {
    step: 1,
    id: 'lab-1-env',
    duration: '5 min',
    title: 'Verify Your Host Environment & Audit a Legacy QNX 7.1 Bundle',
    presetId: 'automotive-adas-71-to-80',
    targetTab: 'buildfile',
    summary:
      'Run QNXScope on Windows, macOS, or Linux with zero target hardware required to establish a quantitative QNX 8.0 migration baseline.',
    command: 'node bin/qnxscope.mjs audit samples/automotive-adas-71-to-80',
    checkpoint: 'Confirm QNXScope flags QNX8_ARCH_32BIT, QNX8_IOPKT_REMOVED, QNX8_LIBSOCKET_STATIC, and returns a BLOCK_RELEASE verdict (exit code 2 in CI).',
    keyConcept:
      'QNX OS 8.0 drops 32-bit architectures (requiring aarch64le or x86_64) and replaces io-pkt with the FreeBSD-derived io-sock stack.',
  },
  {
    step: 2,
    id: 'lab-2-iosock',
    duration: '10 min',
    title: 'Migrate mkifs Bootfiles from io-pkt to Modular io-sock + sysctl',
    presetId: 'automotive-adas-71-to-80',
    targetTab: 'buildfile',
    summary:
      'Inspect line-by-line mkifs diagnostics and apply the 1-click unified patch moving deprecated CLI flags to sysctl tunables and explicit -m pci modules.',
    command: 'node bin/qnxscope.mjs migrate samples/automotive-adas-71-to-80/adas-gateway.build',
    checkpoint: 'Verify timer_pulse_prio -> sysctl -w qnx.priority=24, netisr_threads -> sysctl -w net.isr.maxthreads=4, mods-pci.so added, and waitfor /dev/socket barriers inserted.',
    keyConcept:
      'In QNX 8.0, io-sock omits hardware buses unless explicitly loaded (io-sock -m pci with mods-pci.so) and replaces legacy CLI options with sysctl.',
  },
  {
    step: 3,
    id: 'lab-3-secpol',
    duration: '8 min',
    title: 'Fix Discontinued interruptevent & Pre-Compile secpol.bin',
    presetId: 'automotive-adas-71-to-80',
    targetTab: 'secpol',
    summary:
      'Eliminate QNX 8.0 secpolcompile blockers (interruptevent), tighten wildcard abilities, and build /proc/boot/secpol.bin offline on your host.',
    command: 'node bin/qnxscope.mjs secpol samples/automotive-adas-71-to-80/adas-gateway.secpol',
    checkpoint: 'Verify SECPOL_INTERRUPTEVENT_DISCONTINUED is auto-remediated to "interrupt", wildcard abilities are flagged, and exact secpolcompile command is emitted.',
    keyConcept:
      'QNX OS 8.0 discontinued PROCMGR_AID_INTERRUPTEVENT (interruptevent). Processes now only need "interrupt" (PROCMGR_AID_INTERRUPT), compiled ahead of time via secpolcompile.',
  },
  {
    step: 4,
    id: 'lab-4-trace',
    duration: '12 min',
    title: 'Diagnose Priority Inversions & IRQ Storms in tracelogger Traces',
    presetId: 'medical-infusion-rtos',
    targetTab: 'trace',
    summary:
      'Load a QNX System Analysis Toolkit (SAT) traceprinter capture from a medical infusion pump and pinpoint why a prio-60 control loop missed its 1 ms deadline.',
    command: 'node bin/qnxscope.mjs trace samples/medical-infusion-rtos/infusion-trace.csv',
    checkpoint: 'Spot the priority inversion on valve_state_mtx (bolus_pid_loop prio 60 blocked by audit_flash_sync prio 18 while ui_waveform_render prio 35 preempts CPU 0) and the 4-IRQ storm.',
    keyConcept:
      'Even on a hard real-time microkernel, mutexes without PTHREAD_PRIO_INHERIT allow medium-priority threads to delay critical RT tasks unpredictably.',
  },
  {
    step: 5,
    id: 'lab-5-porting',
    duration: '10 min',
    title: 'Scan C/C++ Source for rcvid_t, Lean io-sock Headers, and slog2f',
    presetId: 'automotive-adas-71-to-80',
    targetTab: 'porting',
    summary:
      'Catch QNX 8.0 ABI and header breaks statically before invoking qcc, and generate a ready-to-build QNX SDP 8.0 aarch64le CMake toolchain + QEMU script.',
    command: 'node bin/qnxscope.mjs port samples/automotive-adas-71-to-80/adas_resmgr.c && node bin/qnxscope.mjs toolchain --arch aarch64le',
    checkpoint: 'Verify int rcvid -> rcvid_t, PROCMGR_AID_INTERRUPTEVENT -> PROCMGR_AID_INTERRUPT, missing #include <net/if.h>, and download qnx8-aarch64le.cmake.',
    keyConcept:
      'QNX 8.0 enforces strict 64-bit rcvid_t types and lean io-sock headers. Pairing qcc -Vgcc_ntoaarch64le with CMake toolchains makes QEMU and Raspberry Pi 5 builds reproducible.',
  },
  {
    step: 6,
    id: 'lab-6-verify',
    duration: '5 min',
    title: 'Verify a Clean QNX 8.0 Release Candidate in CI/CD',
    presetId: 'qnx8-sensor-resmgr',
    targetTab: 'overview',
    summary:
      'Run the full 4-pillar gate against the hardened QNX 8.0 robotics sensor node and confirm 100/100 QNX8_VERIFIED status with <18 us scheduling latency.',
    command: 'node bin/qnxscope.mjs audit samples/qnx8-sensor-resmgr --fail-on-critical',
    checkpoint: 'Confirm overall score 100/100 (QNX8_VERIFIED), zero priority inversions, zero secpol violations, and CI exit code 0.',
    keyConcept:
      'Running qnxscope audit --fail-on-critical in GitHub Actions or GitLab CI catches QNX 8.0 regressions on every commit before hardware-in-the-loop flashing.',
  },
];
