/**
 * QNX OS 8.0 System Analysis Toolkit (SAT) tracelogger / traceprinter RTOS Profiler
 * Parses traceprinter CSV/text logs, computes Ready-to-Run scheduling latency (p50/p95/p99/max),
 * detects priority inversions, APS partition overruns, IRQ storms, and IPC round-trip delays.
 */

function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1));
  return Number(sortedValues[idx].toFixed(2));
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parse traceprinter CSV or whitespace-formatted lines into normalized kernel events.
 * Expected CSV header:
 *   time_us,cpu,class,event,pid,tid,thread,prio,policy,partition,budget_pct,detail
 * Also supports standard QNX traceprinter text lines with time_us / class / event tokens.
 */
export function parseTraceLog(source) {
  const lines = String(source || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (!lines.length) return [];

  const events = [];
  let headers = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /time_us/i.test(line) && /event/i.test(line)) {
      headers = parseCsvLine(line).map((h) => h.toLowerCase());
      continue;
    }

    if (headers) {
      const cols = parseCsvLine(line);
      const row = {};
      headers.forEach((h, idx) => {
        row[h] = cols[idx] ?? '';
      });
      const timeUs = Number(row.time_us);
      if (!Number.isFinite(timeUs)) continue;
      events.push({
        timeUs,
        cpu: Number(row.cpu) || 0,
        cls: (row.class || 'THREAD').toUpperCase(),
        event: (row.event || '').toUpperCase(),
        pid: Number(row.pid) || 0,
        tid: Number(row.tid) || 1,
        thread: row.thread || `pid${row.pid}_t${row.tid}`,
        prio: Number(row.prio) || 10,
        policy: (row.policy || 'FIFO').toUpperCase(),
        partition: row.partition || 'System',
        budgetPct: row.budget_pct ? Number(row.budget_pct) : null,
        detail: row.detail || '',
      });
    } else {
      // Fallback parser for traceprinter text output:
      // e.g. t:120us CPU:00 THREAD THRUNNING pid=4101 tid=1 prio=63 name=adas_brake_ctrl
      const tMatch = line.match(/(?:t:|time=)?(\d+(?:\.\d+)?)\s*us/i);
      const cpuMatch = line.match(/CPU:?\s*(\d+)/i);
      const evMatch = line.match(/\b(THREADY|THRUNNING|THMUTEX|THCONDVAR|THREPLY|THNANOSLEEP|INT_ENTR|INT_EXIT|MSG_SENDV|MSG_REPLYV|APS_BUDGET)\b/i);
      if (!tMatch || !evMatch) continue;
      const pidMatch = line.match(/pid=(\d+)/i);
      const tidMatch = line.match(/tid=(\d+)/i);
      const prioMatch = line.match(/prio=(\d+)/i);
      const nameMatch = line.match(/name=([^\s,]+)/i);
      const partMatch = line.match(/partition=([^\s,]+)/i);
      events.push({
        timeUs: Number(tMatch[1]),
        cpu: cpuMatch ? Number(cpuMatch[1]) : 0,
        cls: evMatch[1].startsWith('INT_') ? 'INT' : evMatch[1].startsWith('MSG_') ? 'COMM' : 'THREAD',
        event: evMatch[1].toUpperCase(),
        pid: pidMatch ? Number(pidMatch[1]) : 1000,
        tid: tidMatch ? Number(tidMatch[1]) : 1,
        thread: nameMatch ? nameMatch[1] : `pid${pidMatch ? pidMatch[1] : 1000}`,
        prio: prioMatch ? Number(prioMatch[1]) : 10,
        policy: 'FIFO',
        partition: partMatch ? partMatch[1] : 'System',
        budgetPct: null,
        detail: line,
      });
    }
  }

  events.sort((a, b) => a.timeUs - b.timeUs);
  return events;
}

export function analyzeTrace(source, filename = 'traceprinter.csv') {
  const events = parseTraceLog(source);
  if (!events.length) {
    return {
      filename,
      eventCount: 0,
      windowUs: 0,
      cpuCount: 0,
      healthScore: 100,
      grade: 'NO_DATA',
      summary: { p50LatencyUs: 0, p95LatencyUs: 0, p99LatencyUs: 0, maxLatencyUs: 0, priorityInversions: 0, apsOverruns: 0, irqStorms: 0 },
      threads: [],
      partitions: [],
      anomalies: [],
      intervals: [],
      ipcStats: { count: 0, p95Us: 0, maxUs: 0 },
    };
  }

  const startUs = events[0].timeUs;
  const endUs = events[events.length - 1].timeUs;
  const windowUs = Math.max(1, endUs - startUs);
  const cpus = new Set(events.map((e) => e.cpu));

  const threadMap = new Map();
  const readyAt = new Map();
  const runningByCpu = new Map();
  const mutexOwners = new Map(); // mutexKey -> { threadKey, prio, sinceUs, thread }
  const blockedOnMutex = new Map(); // mutexKey -> [{ threadKey, prio, sinceUs, thread }]
  const irqStarts = new Map();
  const ipcStarts = new Map();
  const partitionBudgets = new Map();
  const partitionRuntimeUs = new Map();

  const intervals = [];
  const allLatencies = [];
  const ipcDurations = [];
  const irqDurations = [];
  const anomalies = [];
  const seenInversions = new Set();

  const ensureThread = (ev) => {
    const key = `${ev.pid}:${ev.tid}:${ev.thread}`;
    if (!threadMap.has(key)) {
      threadMap.set(key, {
        key,
        pid: ev.pid,
        tid: ev.tid,
        name: ev.thread,
        prio: ev.prio,
        policy: ev.policy,
        partition: ev.partition,
        latencies: [],
        runUs: 0,
        activations: 0,
      });
    }
    const rec = threadMap.get(key);
    if (ev.prio > rec.prio) rec.prio = ev.prio;
    return rec;
  };

  for (const ev of events) {
    if (ev.partition && ev.budgetPct !== null && !partitionBudgets.has(ev.partition)) {
      partitionBudgets.set(ev.partition, ev.budgetPct);
    }

    if (ev.cls === 'THREAD') {
      const t = ensureThread(ev);
      const tKey = t.key;

      // Close previous running interval on this CPU if another event switches thread state
      const prevRun = runningByCpu.get(ev.cpu);
      if (
        prevRun &&
        (ev.event === 'THRUNNING' || (prevRun.key === tKey && ['THMUTEX', 'THCONDVAR', 'THREPLY', 'THNANOSLEEP', 'THREADY'].includes(ev.event)))
      ) {
        const dur = Math.max(0, ev.timeUs - prevRun.startUs);
        if (dur > 0) {
          intervals.push({
            cpu: ev.cpu,
            thread: prevRun.thread,
            prio: prevRun.prio,
            partition: prevRun.partition,
            startUs: prevRun.startUs,
            endUs: ev.timeUs,
            durationUs: dur,
            state: 'RUNNING',
          });
          const prevRec = threadMap.get(prevRun.key);
          if (prevRec) prevRec.runUs += dur;
          partitionRuntimeUs.set(prevRun.partition, (partitionRuntimeUs.get(prevRun.partition) || 0) + dur);
        }
        if (prevRun.key === tKey && ev.event !== 'THRUNNING') {
          runningByCpu.delete(ev.cpu);
        }
      }

      if (ev.event === 'THREADY') {
        readyAt.set(tKey, ev.timeUs);
      } else if (ev.event === 'THRUNNING') {
        t.activations++;
        if (readyAt.has(tKey)) {
          const lat = Math.max(0, ev.timeUs - readyAt.get(tKey));
          t.latencies.push(lat);
          allLatencies.push(lat);
          readyAt.delete(tKey);

          // Flag high scheduling latency for real-time threads (prio >= 30)
          if (ev.prio >= 30 && lat >= 250) {
            anomalies.push({
              id: 'RTOS_HIGH_DISPATCH_LATENCY',
              severity: lat >= 800 ? 'critical' : 'high',
              timeUs: ev.timeUs,
              cpu: ev.cpu,
              thread: ev.thread,
              prio: ev.prio,
              durationUs: lat,
              title: `Real-time thread "${ev.thread}" (prio ${ev.prio}) suffered ${lat} us dispatch latency`,
              remediation: 'Verify mutex priority inheritance (PTHREAD_PRIO_INHERIT), check APS partition budget, and audit ISR duration on this CPU.',
            });
          }
        }

        // Check if this running thread is a medium-priority preemptor causing classic priority inversion!
        for (const [mtx, waiters] of blockedOnMutex.entries()) {
          const owner = mutexOwners.get(mtx);
          if (!owner || !waiters.length) continue;
          const highestWaiter = waiters.reduce((a, b) => (b.prio > a.prio ? b : a), waiters[0]);
          if (ev.prio > owner.prio && ev.prio < highestWaiter.prio && owner.threadKey !== tKey) {
            const invId = `${mtx}:${owner.thread}:${ev.thread}:${highestWaiter.thread}`;
            if (!seenInversions.has(invId)) {
              seenInversions.add(invId);
              const invStart = Math.max(highestWaiter.sinceUs, ev.timeUs);
              anomalies.push({
                id: 'RTOS_PRIORITY_INVERSION',
                severity: 'critical',
                timeUs: invStart,
                cpu: ev.cpu,
                thread: highestWaiter.thread,
                prio: highestWaiter.prio,
                durationUs: Math.max(1, ev.timeUs - highestWaiter.sinceUs),
                mutex: mtx,
                holder: `${owner.thread} (prio ${owner.prio})`,
                preemptor: `${ev.thread} (prio ${ev.prio})`,
                title: `Priority inversion on ${mtx}: "${highestWaiter.thread}" (prio ${highestWaiter.prio}) blocked by "${owner.thread}" (prio ${owner.prio}) while "${ev.thread}" (prio ${ev.prio}) preempted CPU ${ev.cpu}`,
                remediation: `Initialize ${mtx} with pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT) so "${owner.thread}" inherits priority ${highestWaiter.prio} during the critical section.`,
              });
            }
          }
        }

        // Track mutex acquire/release annotations in detail field
        const lockMatch = ev.detail.match(/lock=([a-zA-Z0-9_:-]+)/i);
        if (lockMatch) {
          mutexOwners.set(lockMatch[1], { threadKey: tKey, thread: ev.thread, prio: ev.prio, sinceUs: ev.timeUs });
        }
        const unlockMatch = ev.detail.match(/unlock=([a-zA-Z0-9_:-]+)/i);
        if (unlockMatch) {
          mutexOwners.delete(unlockMatch[1]);
          blockedOnMutex.delete(unlockMatch[1]);
        }

        runningByCpu.set(ev.cpu, {
          key: tKey,
          thread: ev.thread,
          prio: ev.prio,
          partition: ev.partition,
          startUs: ev.timeUs,
        });
      } else if (ev.event === 'THMUTEX') {
        const mtxMatch = ev.detail.match(/mutex=([a-zA-Z0-9_:-]+)/i);
        const mtx = mtxMatch ? mtxMatch[1] : 'sync_0x0';
        const holderMatch = ev.detail.match(/owner=([a-zA-Z0-9_.-]+):(\d+)/i);
        if (holderMatch && !mutexOwners.has(mtx)) {
          mutexOwners.set(mtx, {
            threadKey: `owner:${holderMatch[1]}`,
            thread: holderMatch[1],
            prio: Number(holderMatch[2]),
            sinceUs: ev.timeUs,
          });
        }
        const list = blockedOnMutex.get(mtx) || [];
        list.push({ threadKey: tKey, thread: ev.thread, prio: ev.prio, sinceUs: ev.timeUs });
        blockedOnMutex.set(mtx, list);

        intervals.push({
          cpu: ev.cpu,
          thread: ev.thread,
          prio: ev.prio,
          partition: ev.partition,
          startUs: ev.timeUs,
          endUs: ev.timeUs + 40,
          durationUs: 40,
          state: 'BLOCKED_MUTEX',
          label: mtx,
        });
      }
    } else if (ev.cls === 'INT') {
      const irqKey = `${ev.cpu}:${ev.detail.match(/irq=(\d+)/i)?.[1] || '0'}`;
      if (ev.event === 'INT_ENTR') {
        irqStarts.set(irqKey, ev.timeUs);
      } else if (ev.event === 'INT_EXIT' && irqStarts.has(irqKey)) {
        const dur = Math.max(0, ev.timeUs - irqStarts.get(irqKey));
        irqDurations.push({ timeUs: ev.timeUs, cpu: ev.cpu, irq: irqKey, durationUs: dur });
        intervals.push({
          cpu: ev.cpu,
          thread: `ISR ${irqKey}`,
          prio: 255,
          partition: 'Kernel',
          startUs: irqStarts.get(irqKey),
          endUs: ev.timeUs,
          durationUs: dur,
          state: 'IRQ',
        });
        irqStarts.delete(irqKey);

        if (dur >= 180) {
          anomalies.push({
            id: 'RTOS_ISR_LATENCY_SPIKE',
            severity: dur >= 400 ? 'critical' : 'high',
            timeUs: ev.timeUs,
            cpu: ev.cpu,
            thread: `ISR ${irqKey}`,
            prio: 255,
            durationUs: dur,
            title: `Long kernel ISR execution (${dur} us) on ${irqKey} stalls all user-space real-time threads`,
            remediation: 'Defer heavy driver work from InterruptAttach() ISR to a high-priority IST thread using InterruptAttachEvent() + PROCMGR_AID_INTERRUPT.',
          });
        }
      }
    } else if (ev.cls === 'COMM') {
      const chKey = ev.detail.match(/ch=([a-zA-Z0-9_:-]+)/i)?.[1] || `${ev.pid}:${ev.tid}`;
      if (ev.event === 'MSG_SENDV') {
        ipcStarts.set(chKey, ev.timeUs);
      } else if (ev.event === 'MSG_REPLYV' && ipcStarts.has(chKey)) {
        const dur = Math.max(0, ev.timeUs - ipcStarts.get(chKey));
        ipcDurations.push(dur);
        ipcStarts.delete(chKey);
      }
    }
  }

  // Close trailing running intervals
  for (const [cpu, run] of runningByCpu.entries()) {
    const dur = Math.max(0, endUs - run.startUs);
    if (dur > 0) {
      intervals.push({
        cpu,
        thread: run.thread,
        prio: run.prio,
        partition: run.partition,
        startUs: run.startUs,
        endUs: endUs,
        durationUs: dur,
        state: 'RUNNING',
      });
      const rec = threadMap.get(run.key);
      if (rec) rec.runUs += dur;
      partitionRuntimeUs.set(run.partition, (partitionRuntimeUs.get(run.partition) || 0) + dur);
    }
  }

  // Check IRQ storm density (>= 4 IRQs within 500 us)
  if (irqDurations.length >= 4) {
    for (let i = 0; i <= irqDurations.length - 4; i++) {
      const span = irqDurations[i + 3].timeUs - irqDurations[i].timeUs;
      if (span <= 500) {
        anomalies.push({
          id: 'RTOS_IRQ_STORM',
          severity: 'high',
          timeUs: irqDurations[i].timeUs,
          cpu: irqDurations[i].cpu,
          thread: irqDurations[i].irq,
          prio: 255,
          durationUs: span,
          title: `Interrupt storm burst: 4+ IRQs fired within ${span} us on CPU ${irqDurations[i].cpu}`,
          remediation: 'Enable hardware interrupt coalescing or rate-limit peripheral IRQ generation to protect deterministic scheduling.',
        });
        break;
      }
    }
  }

  // Compute APS Partition utilization vs configured budget
  const totalCpuCapacityUs = windowUs * Math.max(1, cpus.size);
  const partitions = Array.from(new Set([...partitionBudgets.keys(), ...partitionRuntimeUs.keys()])).map((name) => {
    const runUs = partitionRuntimeUs.get(name) || 0;
    const usedPct = Number(((runUs / totalCpuCapacityUs) * 100).toFixed(1));
    const budgetPct = partitionBudgets.has(name) ? partitionBudgets.get(name) : null;
    const overrun = budgetPct !== null && usedPct > budgetPct + 2;
    if (overrun) {
      anomalies.push({
        id: 'RTOS_APS_BUDGET_OVERRUN',
        severity: 'high',
        timeUs: endUs,
        cpu: 0,
        thread: `APS:${name}`,
        prio: 0,
        durationUs: runUs,
        title: `APS partition "${name}" consumed ${usedPct}% CPU capacity against ${budgetPct}% configured budget`,
        remediation: `Review <sys/sched_aps.h> budget allocation or move non-critical logging threads out of partition "${name}".`,
      });
    }
    return { name, runUs, usedPct, budgetPct, overrun };
  });

  // Per-thread statistics
  const threads = Array.from(threadMap.values())
    .map((t) => {
      const sorted = [...t.latencies].sort((a, b) => a - b);
      const p50 = percentile(sorted, 50);
      const p95 = percentile(sorted, 95);
      const p99 = percentile(sorted, 99);
      const max = sorted.length ? sorted[sorted.length - 1] : 0;
      const min = sorted.length ? sorted[0] : 0;
      return {
        pid: t.pid,
        tid: t.tid,
        name: t.name,
        prio: t.prio,
        policy: t.policy,
        partition: t.partition,
        activations: t.activations,
        runUs: t.runUs,
        cpuSharePct: Number(((t.runUs / totalCpuCapacityUs) * 100).toFixed(1)),
        p50Us: p50,
        p95Us: p95,
        p99Us: p99,
        maxUs: max,
        jitterUs: Number((max - min).toFixed(2)),
      };
    })
    .sort((a, b) => b.prio - a.prio || b.maxUs - a.maxUs);

  const sortedAll = [...allLatencies].sort((a, b) => a - b);
  const sortedIpc = [...ipcDurations].sort((a, b) => a - b);

  const sevOrder = { critical: 0, high: 1, medium: 2, info: 3 };
  anomalies.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.timeUs - b.timeUs);

  const penalty = anomalies.reduce((acc, a) => acc + (a.severity === 'critical' ? 28 : a.severity === 'high' ? 14 : 6), 0);
  const healthScore = Math.max(0, Math.min(100, 100 - penalty));

  return {
    filename,
    eventCount: events.length,
    startUs,
    endUs,
    windowUs,
    cpuCount: cpus.size,
    healthScore,
    grade: healthScore >= 90 ? 'DETERMINISTIC' : healthScore >= 60 ? 'JITTER_WARNING' : 'DEADLINE_RISK',
    summary: {
      p50LatencyUs: percentile(sortedAll, 50),
      p95LatencyUs: percentile(sortedAll, 95),
      p99LatencyUs: percentile(sortedAll, 99),
      maxLatencyUs: sortedAll.length ? sortedAll[sortedAll.length - 1] : 0,
      priorityInversions: anomalies.filter((a) => a.id === 'RTOS_PRIORITY_INVERSION').length,
      apsOverruns: anomalies.filter((a) => a.id === 'RTOS_APS_BUDGET_OVERRUN').length,
      irqStorms: anomalies.filter((a) => a.id === 'RTOS_IRQ_STORM' || a.id === 'RTOS_ISR_LATENCY_SPIKE').length,
    },
    threads,
    partitions,
    anomalies,
    intervals,
    ipcStats: {
      count: sortedIpc.length,
      p95Us: percentile(sortedIpc, 95),
      maxUs: sortedIpc.length ? sortedIpc[sortedIpc.length - 1] : 0,
    },
  };
}
