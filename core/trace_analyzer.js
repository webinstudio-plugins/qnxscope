/**
 * QNX OS 8.0 System Analysis Toolkit (SAT) tracelogger / traceprinter RTOS Profiler
 * Reads normalized CSV and a subset of decoded text. Dispatch delays, annotated
 * budget excess and inversion evidence describe the observed capture only.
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
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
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
 * Parse the QNXScope interchange CSV, microsecond text, or the thread and IRQ
 * subset of decoded traceprinter text. Native low words are clock cycles, not us.
 * Never infer mutex identity, scheduling priority or cycle frequency from names.
 */
const states = /^(?:TH(?:READY|RUNNING|MUTEX|CONDVAR|REPLY|NANOSLEEP|RECEIVE|SEND|INTR|STOPPED|DEAD|DESTROY|SIGWAITINFO|WAITTHREAD|SEM|JOIN)|INT_(?:ENTR|EXIT)|MSG_(?:SENDV|REPLYV)|APS_BUDGET)$/;
const rounded = n => Number(n.toFixed(4));
const validPriority = v => /^\d+$/.test(v) && +v <= 255 ? Number(v) : null;
const eventClass = name => name.startsWith('INT_') ? 'INT' : name.startsWith('MSG_') ? 'COMM' : 'THREAD';

export function parseTraceLog(source) {
  const input = String(source ?? '');
  const hz = Number(input.match(/TRACE_CYCLES_PER_SEC::\s*(\d+)/)?.[1]);
  let header, high = 0, previous, origin;
  const events = [];
  const lines = input.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const raw = lines[index].trim();
    if (!raw || raw.startsWith('#')) continue;
    if (!header && /(?:^|,)"?time_us"?(?:,|$)/i.test(raw) && /event/i.test(raw)) {
      header = parseCsvLine(raw).map(h => h.toLowerCase());
      continue;
    }
    if (header) {
      const cols = parseCsvLine(raw);
      const row = Object.fromEntries(header.map((key, k) => [key, cols[k] ?? '']));
      const timeUs = Number(row.time_us);
      const event = row.event?.toUpperCase() ?? '';
      if (!row.time_us || !Number.isFinite(timeUs) || timeUs < 0 || !states.test(event)) continue;
      if ([row.cpu, row.pid, row.tid].some(v => v && (!/^\d+$/.test(v) || !Number.isSafeInteger(+v)))) continue;
      const budget = Number(row.budget_pct);
      events.push({
        line, timeUs, cpu: Number(row.cpu) || 0, cls: (row.class || eventClass(event)).toUpperCase(), event,
        pid: Number(row.pid) || 0, tid: Number(row.tid || 1),
        thread: row.thread || `pid${row.pid}_t${row.tid}`, prio: validPriority(row.prio),
        policy: (row.policy || 'unknown').toUpperCase(), partition: row.partition || 'System',
        budgetPct: row.budget_pct && budget >= 0 && budget <= 100 ? budget : null, detail: row.detail || '',
      });
      continue;
    }

    const low = raw.match(/\bt:(0x[0-9a-f]+)\b/i)?.[1];
    const micros = raw.match(/(?:t:|time=)?(\d+(?:\.\d+)?)\s*(?:us|µs)\b/i);
    let timeUs;
    if (low && hz > 0) {
      const value = Number(low);
      const msb = raw.match(/\bCONTROL\s*:TIME\s+msb:(0x[\da-f]+)/i);
      if (msb) high = Number(msb[1]);
      else if (previous != null && previous - value > 0x80000000) high++;
      previous = value;
      const cycles = (BigInt(high) << 32n) + BigInt(low);
      origin ??= cycles;
      timeUs = rounded(Number(cycles - origin) * 1e6 / hz);
    } else if (micros) timeUs = Number(micros[1]);
    else continue;
    const event = raw.toUpperCase().match(/\b(?:TH[A-Z_]+|INT_ENTR|INT_EXIT|MSG_SENDV|MSG_REPLYV|APS_BUDGET)\b/g)
      ?.find(token => states.test(token));
    if (!states.test(event) || !Number.isFinite(timeUs)) continue;
    if (low && event.startsWith('TH') && !/\bTHREAD\s*:\s*TH/i.test(raw)) continue;
    // Native KER_CALL arguments alone cannot correlate a send with a reply.
    if (low && event.startsWith('MSG_')) continue;
    const pid = Number(raw.match(/\bpid[:=]\s*(\d+)/i)?.[1] ?? 0);
    const tid = Number(raw.match(/\btid[:=]\s*(\d+)/i)?.[1] ?? 1);
    const irq = raw.match(/\bINT_(?:ENTR|EXIT):\s*(0x[\da-f]+)/i);
    events.push({
      line, timeUs, cpu: Number(raw.match(/\bCPU:?\s*(\d+)/i)?.[1] ?? 0),
      cls: eventClass(event), event, pid, tid,
      thread: raw.match(/\bname[:=]([^\s,]+)/i)?.[1] || `pid${pid}_t${tid}`,
      prio: validPriority(raw.match(/\bprio(?:rity)?[:=]\s*(\d+)/i)?.[1]),
      policy: 'UNKNOWN', partition: raw.match(/\bpartition[:=]([^\s,]+)/i)?.[1] || 'System',
      budgetPct: null, detail: irq ? `irq=${Number(irq[1])} ${raw}` : raw,
    });
  }
  return events.sort((a, b) => a.timeUs - b.timeUs);
}

export function analyzeTrace(source, filename = 'traceprinter.csv') {
  const events = parseTraceLog(source);
  const startUs = events[0]?.timeUs ?? 0;
  const endUs = events.at(-1)?.timeUs ?? 0;
  const windowUs = rounded(endUs - startUs);
  const cpus = new Set(events.map(e => e.cpu));
  const threadMap = new Map(), readyAt = new Map(), running = new Map(), runningCpu = new Map();
  const owners = new Map(), waiting = new Map(), irqStacks = new Map(), irqBursts = new Map(), ipcStarts = new Map();
  const partitionBudgets = new Map(), partitionRuntimeUs = new Map();
  const intervals = [], allLatencies = [], ipcDurations = [], anomalies = [];

  function endRun(cpu, timeUs) {
    const prev = running.get(cpu);
    if (!prev) return;
    running.delete(cpu);
    runningCpu.delete(prev.key);
    const durationUs = rounded(timeUs - prev.timeUs);
    if (durationUs <= 0) return;
    intervals.push({
      cpu, thread: prev.thread, prio: prev.prio, partition: prev.partition,
      startUs: prev.timeUs, endUs: timeUs, durationUs, state: 'RUNNING',
    });
    threadMap.get(prev.key).runUs += durationUs;
    partitionRuntimeUs.set(prev.partition, (partitionRuntimeUs.get(prev.partition) ?? 0) + durationUs);
  }
  function closeWait(key, timeUs, truncated = false) {
    const w = waiting.get(key);
    if (!w) return;
    const durationUs = rounded(timeUs - w.timeUs);
    if (durationUs > 0) intervals.push({
      cpu: w.cpu, thread: w.thread, prio: w.prio, partition: w.partition,
      startUs: w.timeUs, endUs: timeUs, durationUs, state: 'BLOCKED_MUTEX', label: w.mutex, truncated,
    });
    if (w.inversion) Object.assign(w.inversion, { blockedUs: durationUs, truncated });
    waiting.delete(key);
  }
  function detectInversion(ev) {
    for (const w of waiting.values()) {
      const holder = owners.get(w.mutex);
      if (!holder || w.inversion || ev.cpu !== w.cpu || holder.cpu !== ev.cpu || holder.thread === ev.thread ||
          w.prio == null || holder.prio == null || ev.prio == null || !(holder.prio < ev.prio && ev.prio < w.prio)) continue;
      w.inversion = {
        id: 'RTOS_PRIORITY_INVERSION', severity: 'critical', line: ev.line,
        timeUs: ev.timeUs, cpu: ev.cpu, thread: w.thread, prio: w.prio, mutex: w.mutex,
        holder: `${holder.thread} (prio ${holder.prio})`, preemptor: `${ev.thread} (prio ${ev.prio})`,
        title: `Possible priority inversion on ${w.mutex} · ${w.thread} blocked at priority ${w.prio}`,
        message: `${ev.thread} (${ev.prio}) ran on CPU ${ev.cpu} while ${w.thread} waited for ${holder.thread} (${holder.prio}). Check owner state, affinity and effective priorities.`,
        remediation: 'Check for PTHREAD_PRIO_NONE. Keep QNX’s default PTHREAD_PRIO_INHERIT, shorten the critical section and compare a new capture.',
      };
      anomalies.push(w.inversion);
    }
  }

  for (const ev of events) {
    const { timeUs, cpu, line, thread, event, prio, partition, detail } = ev;
    if (partition && ev.budgetPct !== null && !partitionBudgets.has(partition)) partitionBudgets.set(partition, ev);
    if (ev.cls === 'THREAD') {
      const key = `${ev.pid}:${ev.tid}:${thread}`;
      if (!threadMap.has(key)) threadMap.set(key, {
        key, pid: ev.pid, tid: ev.tid, name: thread, prio, policy: ev.policy, partition, latencies: [], runUs: 0, activations: 0,
      });
      const t = threadMap.get(key);
      if (prio != null && (t.prio == null || prio > t.prio)) t.prio = prio;
      // A migrating thread cannot keep accruing runtime on its previous CPU.
      const oldCpu = runningCpu.get(key);
      if (oldCpu !== undefined && oldCpu !== cpu) endRun(oldCpu, timeUs);
      if (event === 'THRUNNING' || running.get(cpu)?.key === key) endRun(cpu, timeUs);
      const unlock = detail.match(/\bunlock=([\w:-]+)/i)?.[1];
      if (unlock && owners.get(unlock)?.thread === thread) owners.delete(unlock);
      if (event === 'THREADY' || event === 'THRUNNING') closeWait(key, timeUs);
      if (event === 'THREADY') {
        if (!readyAt.has(key)) readyAt.set(key, ev);
      } else if (event === 'THRUNNING') {
        t.activations++;
        if (readyAt.has(key)) {
          const queued = readyAt.get(key);
          const latency = rounded(timeUs - queued.timeUs);
          // A completed READY wait is evidence of dispatch delay. It consumes no CPU time.
          if (latency > 0) intervals.push({
            cpu, thread, prio: prio ?? queued.prio, partition, state: 'READY',
            startUs: queued.timeUs, endUs: timeUs, durationUs: latency,
            readyCpu: queued.cpu, readyLine: queued.line, dispatchLine: line,
          });
          t.latencies.push(latency);
          allLatencies.push(latency);
          readyAt.delete(key);
          if (prio >= 30 && latency >= 250) anomalies.push({
            id: 'RTOS_HIGH_DISPATCH_LATENCY', severity: latency >= 800 ? 'critical' : 'high',
            line, timeUs, cpu, thread, prio, durationUs: latency,
            title: `${thread} waited ${latency} µs from READY to RUNNING`,
            remediation: 'Inspect CPU affinity, runnable competitors, priorities and interrupt activity in this dispatch interval.',
          });
        }
        const lock = detail.match(/\block=([\w:-]+)/i)?.[1];
        if (lock) owners.set(lock, ev);
        for (const [mutex, owner] of owners) if (owner.thread === thread) owners.set(mutex, ev);
        detectInversion(ev);
        running.set(cpu, { ...ev, key });
        runningCpu.set(key, cpu);
      } else {
        readyAt.delete(key);
        if (event === 'THMUTEX') {
          const mutex = detail.match(/\bmutex=([\w:-]+)/i)?.[1];
          const owner = detail.match(/\bowner=([\w.-]+):(\d+)/i);
          if (mutex && owner && !owners.has(mutex)) owners.set(mutex, { thread: owner[1], prio: +owner[2], cpu });
          waiting.set(key, { ...ev, mutex });
        }
      }
    } else if (ev.cls === 'INT') {
      const irq = detail.match(/\birq=(\d+)/i)?.[1] ?? 'unknown';
      const stack = irqStacks.get(cpu) ?? [];
      if (event === 'INT_ENTR') {
        const interrupted = running.get(cpu);
        endRun(cpu, timeUs);
        stack.push({ timeUs, irq, interrupted });
        irqStacks.set(cpu, stack);
      } else if (event === 'INT_EXIT' && stack.at(-1)?.irq === irq) {
        const start = stack.pop();
        const durationUs = rounded(timeUs - start.timeUs);
        const name = `IRQ ${irq} · CPU ${cpu}`;
        intervals.push({ cpu, thread: name, prio: null, partition: 'Kernel', startUs: start.timeUs, endUs: timeUs, durationUs, state: 'IRQ' });
        if (start.interrupted && !running.has(cpu) && !runningCpu.has(start.interrupted.key)) {
          running.set(cpu, { ...start.interrupted, timeUs });
          runningCpu.set(start.interrupted.key,cpu);
        }
        if (durationUs >= 180) anomalies.push({
          id: 'RTOS_ISR_LATENCY_SPIKE', severity: durationUs >= 400 ? 'critical' : 'high',
          line, timeUs, cpu, thread: name, durationUs,
          title: `Long interrupt interval (${durationUs} µs) on ${name}`,
          remediation: 'Correlate nested interrupts and IST activity on this CPU. Review driver work in the interrupt path.',
        });
        const burst = irqBursts.get(cpu) ?? [];
        burst.push(ev);
        if (burst.length > 4) burst.shift();
        irqBursts.set(cpu, burst);
        if (burst.length === 4 && timeUs - burst[0].timeUs <= 500 &&
            !anomalies.some(a => a.id === 'RTOS_IRQ_STORM' && a.cpu === cpu)) {
          const span = rounded(timeUs - burst[0].timeUs);
          anomalies.push({
            id: 'RTOS_IRQ_STORM', severity: 'high', line, timeUs, cpu, thread: name, durationUs: span,
            title: `Four interrupt completions in ${span} µs on CPU ${cpu}`,
            remediation: 'Check device interrupt rates, interrupt coalescing and IST scheduling on this CPU.',
          });
        }
      }
    } else if (ev.cls === 'COMM') {
      const channel = detail.match(/\bch=([\w:-]+)/i)?.[1] || `${ev.pid}:${ev.tid}`;
      if (event === 'MSG_SENDV') ipcStarts.set(channel, timeUs);
      else if (event === 'MSG_REPLYV' && ipcStarts.has(channel)) {
        ipcDurations.push(rounded(timeUs - ipcStarts.get(channel)));
        ipcStarts.delete(channel);
      }
    }
  }
  for (const cpu of running.keys()) endRun(cpu, endUs);
  for (const key of waiting.keys()) closeWait(key, endUs, true);
  intervals.sort((a, b) => a.startUs - b.startUs);

  // A trace annotation is a reference share. Spare CPU can legitimately be borrowed.
  const totalCpuCapacityUs = windowUs * cpus.size || 1;
  const partitions = Array.from(new Set([...partitionBudgets.keys(), ...partitionRuntimeUs.keys()])).map(name => {
    const runUs = rounded(partitionRuntimeUs.get(name) ?? 0);
    const usedPct = Number((runUs * 100 / totalCpuCapacityUs).toFixed(1));
    const budget = partitionBudgets.get(name);
    const budgetPct = budget?.budgetPct ?? null;
    const overrun = budgetPct !== null && usedPct > budgetPct + 2;
    if (overrun) anomalies.push({
      id: 'RTOS_APS_BUDGET_OVERRUN', severity: 'high', timeUs: endUs, line: budget.line,
      cpu: budget.cpu, thread: name, durationUs: runUs,
      title: `${name} used ${usedPct}% of observed CPU time against a ${budgetPct}% reference`,
      remediation: 'Check competing load and capture coverage. A share above the annotation alone cannot establish starvation or legacy APS bankruptcy.',
    });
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
        dispatchSamples: sorted.length,
        runUs: rounded(t.runUs),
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
  const observed = intervals.length > 0 || sortedAll.length > 0 || sortedIpc.length > 0;

  return {
    filename,
    eventCount: events.length,
    startUs,
    endUs,
    windowUs,
    cpuCount: cpus.size,
    healthScore: observed ? healthScore : null,
    grade: !observed ? 'NO_DATA' : healthScore >= 90 ? 'DETERMINISTIC' : healthScore >= 60 ? 'JITTER_WARNING' : 'DEADLINE_RISK',
    summary: {
      dispatchSamples: sortedAll.length,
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
