/* Medical Infusion Pump Bolus Control Loop (QNX 8.0) */
#include <pthread.h>
#include <sys/neutrino.h>
#include <sys/slog2.h>

static pthread_mutex_t valve_state_mtx;

int init_valve_sync(void) {
    /* Synthetic fault. QNX defaults to inheritance. This explicitly disables it. */
    pthread_mutexattr_t attr;
    int rc = pthread_mutexattr_init(&attr);
    if (rc != 0) return rc;
    rc = pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_NONE);
    if (rc == 0) rc = pthread_mutex_init(&valve_state_mtx, &attr);
    pthread_mutexattr_destroy(&attr);
    return rc;
}
