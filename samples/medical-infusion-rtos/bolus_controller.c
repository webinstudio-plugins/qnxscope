/* Medical Infusion Pump Bolus Control Loop (QNX 8.0) */
#include <pthread.h>
#include <sys/neutrino.h>
#include <sys/slog2.h>

static pthread_mutex_t valve_state_mtx;

int init_valve_sync(void) {
    /* BUG: Missing PTHREAD_PRIO_INHERIT causes 960us priority inversion under UI load */
    return pthread_mutex_init(&valve_state_mtx, NULL);
}
