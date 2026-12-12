/**
 * Deterministic, single-CPU host experiment. APS is a QNX 7.1 migration model.
 * QNX OS 8.0 discontinued APS. Neither mode executes target code or predicts WCET.
 * Event boundaries: job release/completion, deadline, lock, 1 ms accounting tick,
 * normal budget exhaustion and critical time exhaustion. All time is integer µs.
 */
export const WINDOW_US = 10_000;
const TICK = 1000, DURATION = 4 * WINDOW_US;
export const PARTITIONS = ['System', 'critical_ctrl', 'sensor_fusion', 'telemetry_log'];
export const POLICIES = ['BASIC', 'CANCEL_BUDGET', 'REBOOT'];
export const SCENARIOS = {
  medical: { name: 'Medical infusion pump', fault: 'Priority inversion', priorities: [62, 60, 35, 18],
    threads: ['timer_work', 'bolus_pid_loop', 'ui_waveform', 'flash_sync'] },
  adas: { name: 'ADAS CAN bus', fault: 'IRQ storm', priorities: [63, 60, 36, 20],
    threads: ['can_ist', 'brake_ctrl', 'sensor_fusion', 'can_logger'] },
  telemetry: { name: 'Telemetry service', fault: 'CPU runaway', priorities: [63, 60, 35, 61],
    threads: ['timer_work', 'control_loop', 'sensor_fusion', 'telemetry_tx'] },
};

export function defaultApsConfig(scenario = 'medical') {
  if (!Object.hasOwn(SCENARIOS, scenario)) throw new Error('Unknown workload.');
  return {
    scenario, fault: true, isolation: true, inherit: true, policy: 'BASIC',
    partitions: PARTITIONS.map((name, i) => ({
      name, budgetPct: [10, 45, 30, 15][i], criticalMs: [null, 1, 0, 0][i],
      priority: SCENARIOS[scenario].priorities[i],
    })),
  };
}

function validate(config) {
  const { partitions, policy, fault, isolation, inherit } = config;
  if (!POLICIES.includes(policy)) throw new Error('Choose BASIC, CANCEL_BUDGET or REBOOT.');
  if (![fault, isolation, inherit].every(v => typeof v === 'boolean')) throw new Error('Fault, isolation and inheritance must be boolean values.');
  if (!Array.isArray(partitions) || partitions.length !== 4) throw new Error('Supply four partition definitions.');
  for (const [i, p] of partitions.entries()) {
    if (p?.name !== PARTITIONS[i]) throw new Error(`Expected partition ${PARTITIONS[i]}.`);
    if (!Number.isInteger(p.budgetPct) || p.budgetPct < 0 || p.budgetPct > 100) throw new Error('CPU shares must be whole percentages from 0 to 100.');
    if (i === 0) {
      if (p.criticalMs !== null) throw new Error('The legacy System partition has unlimited critical time.');
    } else if (!Number.isInteger(p.criticalMs) || p.criticalMs < 0 || p.criticalMs > WINDOW_US / 1000) {
      throw new Error('Critical time must be 0–10 whole ms per window.');
    }
    if (!Number.isInteger(p.priority) || p.priority < 1 || p.priority > 253) throw new Error('Use priorities 1–253. QNX OS 8.0 reserves 0, 254 and 255.');
  }
  const total = partitions.reduce((n, p) => n + p.budgetPct, 0);
  if (total !== 100) throw new Error(`CPU shares total ${total}%. Allocate exactly 100%.`);
}

function workload(config) {
  const { scenario, fault, partitions } = config;
  const jobs = [];
  function release(part, releaseUs, workUs, deadline = 0, mutex = null) {
    jobs.push({
      id: jobs.length, part, name: SCENARIOS[scenario].threads[part],
      priority: partitions[part].priority, releaseUs, workUs, remaining: workUs,
      // These System workers are ordinary threads. A child with a critical
      // allocation uses its configured priority as the critical threshold.
      deadlineUs: deadline ? releaseUs + deadline : null, mutex, critical: part !== 0 && partitions[part].criticalMs > 0,
      readySince: releaseUs, startedUs: null, finishedUs: null, blockedUs: 0, missed: false,
    });
  }
  for (let base = 0; base < DURATION; base += WINDOW_US) {
    if (scenario === 'adas') {
      // A burst releases IST work. Hardware IRQ service itself is outside the model.
      for (let k = 0; k < (fault ? 12 : 2); k++) release(0, base + k * 500, 400);
      release(3, base, 1200);
    }
    if (scenario === 'telemetry') release(3, base, fault ? 8000 : 500);
    for (const t of [base, base + 5000]) {
      if (scenario === 'medical') {
        release(3, t, 900, 0, 'owner');
        release(1, t + 200, 450, 1600, 'waiter');
        release(2, t + 250, fault ? 2350 : 150);
        release(0, t + 1200, 150);
      } else if (scenario === 'adas') {
        release(1, t + 200, 1200, 3000);
        release(2, t + 500, 1400);
      } else {
        release(0, t, 200);
        release(1, t, 1700, 3800);
        release(2, t, 2350);
      }
    }
  }
  return jobs.sort((a, b) => a.releaseUs - b.releaseUs || a.id - b.id);
}

const percentile99 = values => values.length ? [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.99) - 1] : null;

export function simulateAps(options = {}) {
  const config = { ...defaultApsConfig(options.scenario), ...options };
  validate(config);
  const jobs = workload(config);
  const pools = config.partitions.map(p => ({
    ...p, capacity: p.budgetPct * WINDOW_US / 100, limit: p.criticalMs == null ? Infinity : p.criticalMs * 1000,
    used: 0, extra: 0, totalUs: 0, criticalUs: 0, slackUs: 0,
    bankruptcies: 0, cancelled: false, suspended: false,
    slots: Array.from({ length: WINDOW_US / TICK }, () => ({ used: 0, extra: 0 })),
  }));
  const events = [], timeline = [], waits = [], ready = [];
  let now = 0, nextRelease = 0, current = null, owner = null, halted = false, tick = -1;
  const record = (type, job, data = {}) => events.push({ timeUs: now, type, jobId: job.id, thread: job.name, ...data });

  function retireTick() {
    const slot = Math.floor(now / TICK) % (WINDOW_US / TICK);
    if (tick === slot) return;
    tick = slot;
    for (const pool of pools) {
      const expired = pool.slots[slot];
      pool.used -= expired.used;
      pool.extra -= expired.extra;
      expired.used = expired.extra = 0;
      if (pool.used < pool.capacity) pool.suspended = false;
    }
  }

  function select() {
    const waiter = config.inherit && owner && ready.filter(j => j.blockedAt != null && j.priority > owner.priority)
      .sort((a, b) => b.priority - a.priority)[0];
    const choices = ready.filter(j => j.blockedAt == null).map(job => {
      // A mutex boost changes priority. Ordinary execution stays in the owner's
      // partition. Model a budget rescue only when the owner exhausts its share.
      const donor = job === owner && waiter ? waiter : job;
      const home = pools[job.part];
      const rescue = donor !== job && config.isolation && home.used >= home.capacity && pools[donor.part].capacity > 0;
      const pool = rescue ? pools[donor.part] : home;
      const regular = !config.isolation || pool.used < pool.capacity;
      const critical = (rescue ? donor : job).critical && !pool.cancelled && !pool.suspended && pool.extra < pool.limit;
      return { job, priority: donor.priority, inherited: donor !== job, pool, regular, critical };
    }).sort((a, b) => b.priority - a.priority || a.job.releaseUs - b.job.releaseUs || a.job.id - b.job.id);
    const competing = choices.some(c => c.regular);
    const choice = competing ? choices.find(c => c.regular || c.critical) : choices[0];
    if (!choice) return null;
    choice.billing = !config.isolation ? 'priority' : choice.regular ? 'budget' : competing ? 'critical' : 'spare';
    return choice;
  }

  function appendSlice(choice, durationUs) {
    const job = choice?.job;
    const slice = {
      startUs: now, endUs: now + durationUs, durationUs,
      jobId: job?.id ?? null, thread: job?.name ?? 'idle', part: job?.part ?? -1,
      partition: choice?.pool.name ?? null, priority: choice?.priority ?? 0,
      inherited: choice?.inherited ?? false, billing: choice?.billing ?? 'idle',
    };
    const prev = timeline.at(-1);
    if (prev && prev.jobId === slice.jobId && prev.billing === slice.billing && prev.priority === slice.priority && prev.partition === slice.partition) {
      prev.endUs = slice.endUs;
      prev.durationUs += durationUs;
    } else timeline.push(slice);
  }

  function checkDeadlines() {
    for (const job of ready) {
      if (job.deadlineUs != null && !job.missed && now >= job.deadlineUs) {
        job.missed = true;
        record('DEADLINE_MISS', job);
      }
    }
  }

  while (now < DURATION) {
    retireTick();
    while (nextRelease < jobs.length && jobs[nextRelease].releaseUs === now) {
      const job = jobs[nextRelease++];
      ready.push(job);
      record('RELEASE', job);
    }
    checkDeadlines();
    const choice = select();
    const job = choice?.job ?? null;
    if (current && current !== job) {
      current.readySince = now;
      record('PREEMPT', current);
      current = null;
    }
    if (job && !current) {
      const latencyUs = now - job.readySince;
      waits.push({ jobId: job.id, part: job.part, latencyUs, timeUs: now });
      job.startedUs ??= now;
      record('DISPATCH', job, { priority: choice.priority, latencyUs });
      if (job.mutex === 'waiter' && owner) {
        job.blockedAt = now;
        record('BLOCK', job, { holder: owner.name });
        if (config.inherit && owner.priority < job.priority) record('INHERIT', owner, { priority: job.priority });
        continue;
      }
      if (job.mutex === 'owner' && !owner) {
        owner = job;
        record('LOCK', job);
      }
      current = job;
    }
    const nextTick = (Math.floor(now / TICK) + 1) * TICK;
    let until = Math.min(DURATION, nextTick, jobs[nextRelease]?.releaseUs ?? Infinity);
    for (const task of ready) if (task.deadlineUs > now) until = Math.min(until, task.deadlineUs);
    const pool = choice?.pool;
    if (job) {
      until = Math.min(until, now + job.remaining);
      if (choice.billing === 'budget') until = Math.min(until, now + pool.capacity - pool.used);
      if (choice.billing === 'critical') until = Math.min(until, now + pool.limit - pool.extra);
    }
    const duration = until - now;
    if (!(duration > 0)) throw new Error('Invalid scheduler event boundary.');
    appendSlice(choice, duration);
    now = until;
    if (!job) continue;

    pool.totalUs += duration;
    pool.used += duration;
    pool.slots[tick].used += duration;
    if (choice.billing === 'spare') pool.slackUs += duration;
    if (choice.billing === 'critical') {
      pool.extra += duration;
      pool.criticalUs += duration;
      pool.slots[tick].extra += duration;
    }
    job.remaining -= duration;
    if (!job.remaining) {
      job.finishedUs = now;
      ready.splice(ready.indexOf(job), 1);
      record('COMPLETE', job);
      current = null;
      if (job === owner) {
        record('UNLOCK', job);
        owner = null;
        for (const waiting of ready.filter(j => j.blockedAt != null)) {
          waiting.blockedUs += now - waiting.blockedAt;
          waiting.blockedAt = null;
          waiting.readySince = now;
          record('UNBLOCK', waiting);
        }
      }
    }
    if (choice.billing === 'critical' && pool.extra >= pool.limit && job.remaining) {
      pool.bankruptcies++;
      record('BANKRUPTCY', job, { policy: config.policy, partition: pool.name });
      if (config.policy === 'CANCEL_BUDGET') pool.cancelled = true;
      if (config.policy === 'BASIC') pool.suspended = true;
      if (config.policy === 'REBOOT') { halted = true; break; }
    }
  }

  checkDeadlines();
  const control = jobs.filter(j => j.deadlineUs && j.releaseUs < now);
  const pathWaits = waits.filter(w => w.part === 1 || (config.scenario === 'medical' && w.part === 3));
  return {
    config, durationUs: now, windowUs: WINDOW_US, halted,
    timeline, events, waits, jobs: jobs.filter(j => j.releaseUs < now),
    partitions: pools.map(p => ({
      name: p.name, budgetPct: p.budgetPct, criticalMs: p.criticalMs, totalUs: p.totalUs,
      criticalUs: p.criticalUs, spareUs: p.slackUs, usedPct: Number((p.totalUs * 100 / now).toFixed(2)),
      bankruptcies: p.bankruptcies, cancelled: p.cancelled,
    })),
    summary: {
      deadlineMisses: control.filter(j => j.missed).length,
      deadlines: control.filter(j => j.deadlineUs <= now).length,
      p99ReadyUs: percentile99(pathWaits.map(w => w.latencyUs)),
      allThreadsP99Us: percentile99(waits.map(w => w.latencyUs)),
      readySamples: pathWaits.length,
      maxBlockedUs: Math.max(0, ...control.map(j => j.blockedUs + (j.blockedAt == null ? 0 : now - j.blockedAt))),
      bankruptcies: pools.reduce((n, p) => n + p.bankruptcies, 0),
      criticalUs: pools.reduce((n, p) => n + p.criticalUs, 0),
      idleUs: timeline.filter(s => s.jobId == null).reduce((n, s) => n + s.durationUs, 0),
    },
  };
}

export function compareAps(config = {}) {
  return {
    before: simulateAps({ ...config, isolation: false, inherit: false }),
    after: simulateAps(config),
  };
}

export function exportApsConfig(options = {}) {
  const config = { ...defaultApsConfig(options.scenario), ...options };
  validate(config);
  const { partitions, policy, scenario } = config;
  const children = partitions.slice(1);
  const settings = `aps modify -w ${WINDOW_US / 1000} -y ${policy.toLowerCase()}`;
  const thresholds = children.filter(p => p.criticalMs > 0).map(p => `aps modify -P ${p.priority} ${p.name}`);
  const legacy = '# QNX Neutrino 7.1 only. APS was discontinued in QNX OS 8.0.';
  const apps = SCENARIOS[scenario].threads;
  return {
    commands: [
      legacy, '# Requires the APS module, privileges and a fresh System partition.',
      settings,
      ...children.map(p => `aps create -b ${p.budgetPct} -B ${p.criticalMs} ${p.name}`), ...thresholds, 'aps show',
    ].join('\n'),
    mkifs: [
      legacy, '# In .bootstrap, add [module=aps] to the procnto launch line.',
      '# Merge these lines into the existing script. Package aps and replace the example programs.',
      '[+script] .script = {',
      '    ' + settings,
      ...children.map(p => `    sched_aps ${p.name} ${p.budgetPct} ${p.criticalMs}`),
      ...thresholds.map(line => '    ' + line),
      `    [pri=${partitions[0].priority}f] ${apps[0]} &`,
      ...children.map((p, i) => `    [pri=${p.priority}f sched_aps=${p.name}] ${apps[i + 1]} &`), '}',
    ].join('\n'),
    qnx8: [
      '# QNX OS 8.0 • FIFO launch example. No APS or CPU guarantees.',
      '# Replace the example programs. Priorities above 63 normally require PROCMGR_AID_PRIORITY.',
      '[+script] .script = {',
      ...partitions.map((p, i) => `    [pri=${p.priority}f] ${apps[i]} &`), '}',
      '# Review load limits and affinity. Use PTHREAD_PRIO_INHERIT for the contended mutex.',
    ].join('\n'),
  };
}
