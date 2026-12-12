import React, { useEffect, useMemo, useState } from 'react';
import { Activity, CarFront, ChartGantt, CircleAlert, Gauge, HeartPulse, Pause, Play, RadioTower, RotateCcw, Settings2, StepForward, Terminal } from 'lucide-react';
import { compareAps, defaultApsConfig, exportApsConfig, POLICIES, SCENARIOS } from '../../core/aps_simulator.js';
import { CopyButton, DownloadButton, PageHead, PanelHead, format } from './ui';

const colors = ['#ffbd68', '#41e1c0', '#7fb1ff', '#c3a0ff'];
const faults = [
  ['medical', HeartPulse, 'Infusion pump'], ['adas', CarFront, 'ADAS CAN bus'], ['telemetry', RadioTower, 'Telemetry'],
];
const ms = us => format(us / 1000) + ' ms';
const measure = n => n === null ? '—' : format(n);

function Toggle({ label, active, onClick }) {
  return <button className="toggle" role="switch" aria-checked={active} onClick={onClick}><i/>{label}</button>;
}

function Comparison({ before, after }) {
  const partial = before.deadlines !== after.deadlines;
  const metrics = [
    ['Deadline misses', 'deadlineMisses', 'of ' + after.deadlines],
    ['Control path p99', 'p99ReadyUs', 'µs'],
    ['Max mutex wait', 'maxBlockedUs', 'µs'],
    ['Bankruptcies', 'bankruptcies', 'events'],
  ];
  return <div className="comparison panel" aria-live="polite">
    <div><span className="eyebrow">40 ms experiment</span><strong>Baseline <span>→</span> Current</strong><small>Same jobs and priorities</small></div>
    {metrics.map(([label, field, unit]) => <div key={label}>
      <span>{label}</span>
      <div className="values"><s>{measure(before[field])}{partial && field === 'deadlineMisses' && '/' + before.deadlines}</s><span>→</span>
        <b className={partial || after[field] == null || before[field] == null ? '' : after[field] < before[field] ? 'improved' : after[field] > before[field] ? 'worse' : ''}>{measure(after[field])}</b><small>{unit}</small></div>
    </div>)}
  </div>;
}

function Schedule({ before, after }) {
  const [zoom, setZoom] = useState(40);
  const [cursor, setCursor] = useState(300);
  const [playing, setPlaying] = useState(false);
  const end = zoom * 1000;
  const max = Math.min(end,after.durationUs) - 1;
  const at = Math.min(cursor, max);
  useEffect(() => {
    if (!playing) return;
    // Playback is a view over precomputed events. The scheduler never reads the wall clock.
    const from = at >= max ? 0 : at, start = performance.now();
    const id = setInterval(() => {
      const next = Math.min(max, from + Math.floor((performance.now() - start) * 5));
      setCursor(next);
      if (next === max) setPlaying(false);
    }, 32);
    return () => clearInterval(id);
  }, [playing, max, after]);
  function seek(value) {
    setPlaying(false);
    setCursor(Math.max(0,Math.min(value,max)));
  }
  const selected = after.timeline.find(s => s.startUs <= at && s.endUs > at);
  const x = us => us / end * 1000;
  const rows = [
    { name: 'Baseline CPU', slices: before.timeline, compare: true },
    ...SCENARIOS[after.config.scenario].threads.map((name,i) => ({
      name, priority: after.config.partitions[i].priority, slices: after.timeline.filter(s => s.part === i), part: i,
    })),
  ];
  function scrub(e) {
    if (playing && !e.buttons) return;
    const bounds = e.currentTarget.getBoundingClientRect();
    seek(Math.floor((e.clientX - bounds.left) * end / bounds.width));
  }
  return <section className="panel monitor schedule">
    <PanelHead title="CPU dispatch timeline" icon={ChartGantt}>
      <div className="switches">{[10, 20, 40].map(t => <button key={t} aria-pressed={zoom === t} onClick={() => {setPlaying(false);setZoom(t);}}>{t} ms</button>)}</div>
    </PanelHead>
    <div className="scope">
      <div className="scope-top"><div className="scope-label">THREAD / PRIO</div>
        <div className="ruler">{[0,1,2,3,4].map(n => <span key={n}>{zoom * n / 4}{n === 4 ? ' ms' : ''}</span>)}</div>
      </div>
      {rows.map(({ name, priority, slices, compare, part }) => <div key={name} className={'scope-row' + (compare ? ' baseline-row' : '')}>
        <span className="lane-name">{!compare && <i style={{ background: colors[part] }}/>}<span title={name}>{name}</span>{!compare && <b>{priority}</b>}</span>
        <svg className="lane" viewBox="0 0 1000 36" preserveAspectRatio="none" role="img"
          aria-label={name + ' scheduling intervals'} onPointerMove={scrub} onPointerDown={scrub}>
          {Array.from({ length: 21 }, (_,i) => <line key={i} x1={i*50} x2={i*50} y1="0" y2="36" className={i%5 ? 'subtick' : 'tick'}/>)}
          <line x1="0" x2="1000" y1="27" y2="27" className="baseline"/>
          {slices.filter(s => s.startUs < end && s.part >= 0).map(s => <g key={s.startUs}>
            <rect x={x(s.startUs)} width={x(s.durationUs)} y={compare ? 11 : 9} height={compare ? 12 : 18}
              fill={colors[s.part]} opacity={compare ? 0.85 : 1} className={selected === s && !compare ? 'selected-slice' : ''}/>
            {!compare && (s.inherited || s.billing === 'critical') && <rect x={x(s.startUs)} width={x(s.durationUs)} y="4" height="3" fill={s.inherited ? '#fff' : '#ff846e'}/>}
            <title>{s.thread} · {s.durationUs} µs · {s.billing}</title>
          </g>)}
          {(compare || part === 1) && (compare ? before : after).events.filter(e => e.type === 'DEADLINE_MISS' && e.timeUs <= end)
            .map(e => <path key={e.jobId} d={`M${x(e.timeUs)-5} 1h10l-5 7z`} fill="#ff776e"/>)}
          <line x1={x(at)} x2={x(at)} y1="0" y2="36" className="cursor-line"/>
        </svg>
      </div>)}
      <div className="scrub"><div className="playback">
        <button type="button" title="5 ms of simulated time per second" aria-label={playing ? 'Pause timeline' : 'Play timeline'} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={14}/> : <Play size={14}/>}</button>
        <button type="button" title="Next CPU interval" aria-label="Next CPU interval" onClick={() => seek(after.timeline.find(s => s.startUs > at && s.startUs <= max)?.startUs ?? 0)}><StepForward size={14}/></button>
        <label htmlFor="timeline-cursor">{ms(at)}</label>
      </div>
        <input id="timeline-cursor" aria-label="Timeline cursor in microseconds" type="range" min="0" max={max} value={at} onChange={e => seek(+e.target.value)}/>
      </div>
    </div>
    <div className="slice-inspector">
      <Activity size={15}/><b>{selected.thread}</b><span>{ms(selected.startUs)} → {ms(selected.endUs)}</span>
      <span>Prio {selected.priority}</span><span>{selected.inherited ? 'Inherited' : selected.billing}</span>
      {selected.partition && <span>{selected.partition}</span>}
      <b>{selected.durationUs} µs</b>
    </div>
    <div className="legend"><span><i style={{ background: '#ff776e' }}/>Missed deadline</span><span><i style={{ background:'#fff' }}/>Inherited priority</span>
      {after.summary.criticalUs > 0 && <span><i style={{ background:'#ff846e' }}/>{after.summary.criticalUs} µs critical</span>}
      <span>Idle {ms(after.summary.idleUs)}</span><span>{after.summary.readySamples} dispatch samples</span></div>
  </section>;
}

function BudgetControl({ config, set, report }) {
  const total = config.partitions.reduce((n, p) => n + Number(p.budgetPct), 0);
  const input = (index, label, key, min, max) => <input type="number" aria-label={config.partitions[index].name + ' ' + label}
    min={min} max={max} value={config.partitions[index][key]} onChange={e => {
      const value = e.target.value === '' ? '' : Number(e.target.value);
      set({ partitions: config.partitions.map((p,i) => i === index ? { ...p, [key]: value } : p) });
    }}/>;
  return <section className="panel budget-controls">
    <PanelHead icon={Gauge} title="Partition budgets">
      <span className={'check-status ' + (total === 100 ? 'ok' : 'review')}>{total}% allocated</span>
    </PanelHead>
    <div className="budget-inputs">
      <div className="allocation-head"><span>Partition · CPU used</span><span>CPU %</span><span>Crit. ms</span><span>Prio</span></div>
      {config.partitions.map((p,i) => {
        const measured = report?.partitions[i];
        return <div className="allocation" key={p.name}>
          <div><div className="allocation-name"><b>{p.name}</b><small>{measured ? measure(measured.usedPct) + '%' : '—'}</small></div>
            <div className="budget-bar">
              <i style={{ width: (measured?.usedPct ?? 0) + '%', background: colors[i] }}/>
              {p.budgetPct <= 100 && p.budgetPct >= 0 && <span style={{ left: p.budgetPct + '%' }}/>}
            </div>
          </div>
          {input(i, 'CPU percent', 'budgetPct', 0, 100)}
          {i === 0 ? <input aria-label="System critical time" value="∞" readOnly title="The System partition cannot go bankrupt."/> :
            input(i, 'critical milliseconds', 'criticalMs', 0, 10)}
          {input(i, 'priority', 'priority', 1, 253)}
        </div>;
      })}
      <label className="bankruptcy">Bankruptcy policy
        <select value={config.policy} onChange={e => set({policy:e.target.value})}>{POLICIES.map(p => <option key={p}>{p}</option>)}</select>
      </label>
      <small>10 ms window · 1 ms accounting ticks · Priorities 0–255, with 0, 254 and 255 reserved on QNX 8.0.</small>
    </div>
  </section>;
}

function Export({ config }) {
  const [tab, setTab] = useState('qnx8');
  const { qnx8, commands, mkifs } = exportApsConfig(config);
  const files = {
    qnx8: ['8.0 · FIFO launch', 'qnx8-priorities.build', qnx8],
    commands: ['7.1 · aps create', 'legacy-aps-71.sh', commands],
    mkifs: ['7.1 · mkifs', 'legacy-aps-71.build', mkifs],
  };
  const [, name, text] = files[tab];
  return <section className="panel snippets">
    <div className="file-toolbar">
      <h2><Terminal size={16}/> Configuration export</h2>
      <div className="switches">{Object.entries(files).map(([id,[label]]) =>
        <button key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>{label}</button>)}</div>
      <div className="actions"><CopyButton value={text}/><DownloadButton content={text + '\n'} name={name}/></div>
    </div>
    {tab !== 'qnx8' && <p className="legacy-note">For a 7.1 APS-enabled image only. Check the critical priority thresholds and service assignments.
      {config.policy === 'REBOOT' && ' REBOOT can crash an actual legacy target. Review offline.'}</p>}
    <pre className="generated">{text}</pre>
  </section>;
}

export default function ApsSimulator({ config, change }) {
  const scenario = SCENARIOS[config.scenario];
  const set = values => change({ ...config, ...values });
  const { before, after, error } = useMemo(() => {
    try { return compareAps(config); }
    catch (e) { return { error: e.message }; }
  }, [config]);
  return <>
    <PageHead title="APS & priority inheritance" path="Single-CPU host simulation · QNX OS 8.0 discontinued APS. Budget controls model 7.1.">
      {after && <DownloadButton name={config.scenario + '-replay.json'} type="application/json" content={JSON.stringify({version:'2.0.0', model:'Single CPU host simulation', before, after}, null, 2) + '\n'}>Export replay</DownloadButton>}
      <button className="btn" onClick={() => change(defaultApsConfig(config.scenario))}><RotateCcw size={15}/>Reset scenario</button>
    </PageHead>
    <div className="panel scenario-controls">
      <div className="switches" aria-label="Fault scenario">{faults.map(([id,Icon,name]) =>
        <button key={id} aria-pressed={config.scenario === id} onClick={() => change(defaultApsConfig(id))}>
          <Icon size={16}/>{name}</button>)}</div>
      <div className="toggle-set">
        <Toggle active={config.fault} label={scenario.fault} onClick={() => set({fault: !config.fault})}/>
        <Toggle active={config.inherit} label="PTHREAD_PRIO_INHERIT" onClick={() => set({inherit: !config.inherit})}/>
        <Toggle active={config.isolation} label="APS isolation" onClick={() => set({isolation: !config.isolation})}/>
      </div>
    </div>
    {error ? <div className="form-warning" role="alert"><CircleAlert size={16}/>{error}</div> :
      <Comparison before={before.summary} after={after.summary}/>}
    {after?.halted && <div className="form-warning" role="alert"><CircleAlert size={16}/>Simulated REBOOT at {ms(after.durationUs)}. Metrics cover the elapsed interval only.</div>}
    <div className="sim-grid">
      {after ? <Schedule key={config.scenario} before={before} after={after}/> :
        <section className="panel form-empty"><Settings2 size={24}/><h2>Check the allocation</h2><p>{error}</p></section>}
      <BudgetControl config={config} set={set} report={after}/>
    </div>
    {after && <Export config={config}/>}
    <details className="panel raw model-doc"><summary><Settings2 size={16}/>Model assumptions and measurement details</summary>
      <p>The baseline uses FIFO priorities with inheritance and partitioning disabled. The current replay applies the switches above. A boosted mutex owner keeps its own budget until depletion. The model then lets it finish on the waiting thread’s budget. CPU use can exceed a share when peers have spare time.</p>
      <p>Control path p99 uses the nearest rank of completed READY-to-RUNNING samples, including resumes and the medical mutex owner. Blocking is measured separately. A dash means there were no dispatches. Only control jobs have deadlines.</p>
      <p>System has unlimited critical time. Its timer and CAN workers run as ordinary threads here. Each child with a critical budget uses its thread priority as the critical threshold. Under contention, exhausting critical time with work left triggers a bankruptcy event. BASIC suspends critical eligibility until CPU budget returns, CANCEL_BUDGET cancels it and REBOOT ends the simulation.</p>
      <p>This teaching model omits SMP, scheduler overhead and hardware timing. <a href="https://www.qnx.com/developers/docs/relnotes8.0/com.qnx.doc.discontinuation_notice/topic/general.html" target="_blank" rel="noreferrer">QNX 8.0 discontinuation notice ↗</a></p>
    </details>
  </>;
}
