/* Legacy QNX 7.1 ADAS CAN-Ethernet Resource Manager */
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
    struct ifreq ifr = {0};
    pthread_mutex_init(&can_bus_mtx, NULL);

    procmgr_ability(0,
        PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_INTERRUPTEVENT,
        PROCMGR_AID_EOL);

    InterruptAttach(48, NULL, NULL, 0, 0);
    slogf(_SLOG_SETCODE(1, 0), _SLOG_INFO, "ADAS gateway listening on %s", ifr.ifr_name);

    int rcvid = MsgReceive(chid, &ifr, sizeof(ifr), NULL);
    if (rcvid == -1) return -1;
    if (rcvid == 0) return 0;  /* pulse */
    return MsgReply(rcvid, 0, NULL, 0);
}
