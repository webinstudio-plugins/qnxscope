/*
 * QNXScope 8.0 Reference Target Application
 * Idiomatic QNX OS 8.0 (aarch64le / x86_64) Real-Time IMU Resource Manager
 *
 * Teaching fixture with synthetic readings. Requires SDP and BSP validation.
 *  - rcvid_t for receive IDs (with cross-version guard)
 *  - PTHREAD_PRIO_INHERIT mutexes to prevent real-time priority inversion
 *  - Explicit <sys/types.h> + <net/if.h> headers for lean io-sock builds
 *  - slog2f() structured ring-buffer logging (<sys/slog2.h>)
 *  - High-resolution deterministic ClockCycles() timing via SYSPAGE_ENTRY(qtime)
 */

#include <errno.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/resmgr.h>
#include <sys/slog2.h>
#include <sys/socket.h>
#include <sys/syspage.h>
#include <sys/types.h>
#include <net/if.h>
#include <unistd.h>

#ifndef __RCVID_T_SIZE
typedef int rcvid_t;
#endif

#define DEVICE_PATH "/dev/qnxscope_imu"

typedef struct {
    uint64_t seq;
    uint64_t timestamp_cycles;
    double   accel_z_mps2;
    double   gyro_yaw_rps;
} imu_sample_t;

static pthread_mutex_t g_sample_mtx;
static imu_sample_t    g_latest_sample;
static slog2_buffer_t  g_slog_buf;

static int init_rt_mutex(pthread_mutex_t *mtx) {
    pthread_mutexattr_t attr;
    if (pthread_mutexattr_init(&attr) != 0) {
        return -1;
    }
    /* Make the QNX default explicit for readers. */
    if (pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT) != 0) {
        pthread_mutexattr_destroy(&attr);
        return -1;
    }
    int rc = pthread_mutex_init(mtx, &attr);
    pthread_mutexattr_destroy(&attr);
    return rc;
}

static int io_read_imu(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb) {
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);
    if (status != EOK) {
        return status;
    }

    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) return ENOSYS;
    if (ocb->offset > 0 || _IO_READ_GET_NBYTES(msg) == 0) {
        _IO_SET_READ_NBYTES(ctp, 0);
        return EOK;
    }

    imu_sample_t snap;
    pthread_mutex_lock(&g_sample_mtx);
    snap = g_latest_sample;
    snap.timestamp_cycles = ClockCycles();
    snap.seq++;
    g_latest_sample = snap;
    pthread_mutex_unlock(&g_sample_mtx);

    uint64_t cps = SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    uint64_t uptime_us = cps ? (snap.timestamp_cycles / cps) * 1000000ULL
        + ((snap.timestamp_cycles % cps) * 1000000ULL) / cps : 0ULL;

    char payload[160];
    int len = snprintf(payload, sizeof(payload),
        "{\"seq\":%llu,\"uptime_us\":%llu,\"accel_z\":%.3f,\"gyro_yaw\":%.4f}\n",
        (unsigned long long)snap.seq,
        (unsigned long long)uptime_us,
        snap.accel_z_mps2,
        snap.gyro_yaw_rps);

    if (len < 0 || (size_t)len >= sizeof(payload)) {
        return EIO;
    }
    if ((size_t)len > _IO_READ_GET_NBYTES(msg)) len = (int)_IO_READ_GET_NBYTES(msg);

    rcvid_t rcvid = ctp->rcvid;
    if (MsgReply(rcvid, len, payload, (size_t)len) == -1) {
        return errno;
    }

    ocb->offset += len;
    return _RESMGR_NOREPLY;
}

int main(void) {
    slog2_buffer_set_config_t cfg = {
        .num_buffers = 1,
        .verbosity_level = SLOG2_INFO,
        .buffer_set_name = "qnx8_sensor_resmgr",
        .buffer_config = {{ .buffer_name = "imu_rt", .num_pages = 4 }}
    };
    if (slog2_register(&cfg, &g_slog_buf, 0) != 0) return EXIT_FAILURE;

    if (init_rt_mutex(&g_sample_mtx) != 0) {
        slog2f(g_slog_buf, 100, SLOG2_CRITICAL, "Failed to initialize PTHREAD_PRIO_INHERIT mutex");
        return EXIT_FAILURE;
    }

    g_latest_sample.seq = 0;
    g_latest_sample.accel_z_mps2 = 9.807;
    g_latest_sample.gyro_yaw_rps = 0.0012;

    /* The launching policy supplies path attachment rights. No IRQ is used. */

    dispatch_t *dpp = dispatch_create();
    if (!dpp) {
        slog2f(g_slog_buf, 101, SLOG2_CRITICAL, "dispatch_create() failed: %s", strerror(errno));
        return EXIT_FAILURE;
    }

    resmgr_connect_funcs_t connect_funcs;
    resmgr_io_funcs_t      io_funcs;
    iofunc_attr_t          attr;
    resmgr_attr_t          resmgr_attr;

    memset(&resmgr_attr, 0, sizeof(resmgr_attr));
    resmgr_attr.nparts_max = 1;
    resmgr_attr.msg_max_size = 2048;

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read_imu;
    iofunc_attr_init(&attr, S_IFNAM | 0444, NULL, NULL);

    if (resmgr_attach(dpp, &resmgr_attr, DEVICE_PATH, _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr) == -1) {
        slog2f(g_slog_buf, 102, SLOG2_CRITICAL, "resmgr_attach(%s) failed: %s", DEVICE_PATH, strerror(errno));
        return EXIT_FAILURE;
    }

    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (!ctp) return EXIT_FAILURE;
    slog2f(g_slog_buf, 103, SLOG2_INFO, "QNX 8.0 IMU resource manager attached at %s", DEVICE_PATH);

    while (1) {
        ctp = dispatch_block(ctp);
        if (!ctp) {
            break;
        }
        dispatch_handler(ctp);
    }

    return EXIT_SUCCESS;
}
