import React, { useMemo, useState } from 'react';
import { Activity, ScanLine } from 'lucide-react';
import { format, InspectLink } from './ui';

const colors = { blocked: '#ff776e', ready: '#d3a9ff', irq: '#ffbd68', rt: '#45e2c7', normal: '#80abff' };
function colorOf(slice) {
  if (slice.state === 'IRQ') return colors.irq;
  if (slice.state === 'BLOCKED_MUTEX') return colors.blocked;
  if (slice.state === 'READY') return colors.ready;
  return slice.prio >= 50 ? colors.rt : colors.normal;
}
const laneKey = (name, prio) => JSON.stringify([name, prio]);

export default function Timeline({ report, compact = false }) {
  const [index, setIndex] = useState(0);
  const intervals = report?.intervals ?? [];
  const rows = useMemo(() => {
    const lanes = new Map();
    function lane(name, prio) {
      const key = laneKey(name, prio);
      if (!lanes.has(key)) lanes.set(key, { name, prio, slices: [] });
      return lanes.get(key);
    }
    for (const t of report?.threads ?? []) lane(t.name, t.prio);
    report?.intervals.forEach((s, i) => lane(s.thread, s.prio).slices.push({ s, i }));
    return [...lanes.values()].sort((a, b) => (b.prio ?? (b.name.startsWith('IRQ ') ? 256 : -1)) - (a.prio ?? (a.name.startsWith('IRQ ') ? 256 : -1)) || a.name.localeCompare(b.name));
  }, [report]);
  const selected = intervals[index] ?? intervals[0];
  const begin = report?.startUs ?? 0;
  const duration = Math.max(report?.windowUs ?? 0, 1);
  const ticks = [0, 1, 2, 3, 4].map(n => begin + duration * n / 4);
  const scale = t => 1000 * (t - begin) / duration;
  return <section className={'timeline panel monitor' + (compact ? ' compact' : '')}>
    <div className="panel-head"><h2><Activity size={18}/>{compact ? 'Scheduling snapshot' : 'Scheduling timeline'}</h2>
    {compact ? <InspectLink id="trace">Open profiler</InspectLink> : <small className="mono">{report?.eventCount || 0} events</small>}</div>
    {rows.length ? <div className="scope">
      <div className="scope-top"><div className="scope-label">THREAD / PRIO</div><div className="ruler">{ticks.map((v,i) => <span key={i}>{format(v)}{i === 4 ? ' µs' : ''}</span>)}</div></div>
      {rows.map(({name,prio,slices}) => <div className="scope-row" data-selected={!compact && selected?.thread === name && selected?.prio === prio} key={laneKey(name, prio)}>
        <span className="lane-name" title={name}><span>{name}</span><b>{prio ?? '—'}</b></span>
        <svg className="lane" viewBox="0 0 1000 28" preserveAspectRatio="none" role="group" aria-label={name + ', priority ' + prio}>
          {Array.from({length:21}, (_,i) => <line key={'sub'+i} x1={i*50} x2={i*50} y1="0" y2="28" className="subtick"/>)}
          {ticks.map((v,i) => <line key={i} x1={scale(v)} x2={scale(v)} y1="0" y2="28" className="tick"/>)}
          <line x1="0" x2="1000" y1="19" y2="19" className="baseline"/>
          {slices.map(({s,i}) => <rect key={i} x={scale(s.startUs)} y={s.state === 'READY' ? 10 : 6} height={s.state === 'READY' ? 6 : 14} width={1000 * s.durationUs / duration} fill={colorOf(s)} className={!compact && selected === s ? 'selected-slice' : ''} tabIndex={compact ? undefined : 0}
            role={compact ? undefined : 'button'} aria-label={s.thread + ' ' + s.state + ', ' + s.startUs + ' to ' + s.endUs + ' us'}
            onFocus={() => setIndex(i)} onMouseEnter={() => !compact && setIndex(i)} onClick={() => !compact && setIndex(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIndex(i); } }}>
            <title>{s.thread} · {s.state} · {s.durationUs} µs</title></rect>)}
        </svg></div>)}
    </div> : <p className="empty">No scheduling lanes in this capture.</p>}
    {compact ? <div className="scope-foot legend">
      <span><i style={{background: colors.rt}}/>High priority</span><span><i style={{background:colors.normal}}/>Running</span>
      <span><i style={{background:colors.blocked}}/>Mutex wait</span><span><i style={{background:colors.irq}}/>IRQ</span>
      <span><i style={{background:colors.ready}}/>Ready</span>
      <span>{format(report?.windowUs || 0)} µs</span></div> : <>
      <div className="legend">{[['Priority ≥ 50',colors.rt],['Running',colors.normal],['Mutex wait',colors.blocked],['Ready to run',colors.ready],['IRQ',colors.irq]].map(([label,color]) => <span key={label}><i style={{ background:color }}/>{label}</span>)}</div>
      {selected && <div className="slice-inspector"><ScanLine size={16}/><b>{selected.thread}</b><span>{selected.state}</span><span>Prio {selected.prio ?? '—'}</span><span>CPU {selected.cpu}</span><span>{selected.partition}</span><span>{format(selected.startUs)} → {format(selected.endUs)} µs</span><b>{format(selected.durationUs)} µs</b></div>}
    </>}
  </section>;
}

