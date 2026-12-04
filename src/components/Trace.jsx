import React from 'react';
import { Activity, ChevronDown, FileCode2 } from 'lucide-react';
import { Editor, Findings, format, PageHead, PanelHead } from './ui';
import Timeline from './Timeline';

export default function Trace({ bundle, report, inspect, update }) {
  const summary = report?.summary || {};
  const kpis = [
    ['p50 dispatch',summary.p50LatencyUs,'us'], ['p95 dispatch',summary.p95LatencyUs,'us'], ['p99 dispatch',summary.p99LatencyUs,'us'],
    ['Max dispatch latency',summary.maxLatencyUs,'us'], ['Priority inversions',summary.priorityInversions], ['IRQ anomalies',summary.irqStorms], ['IPC p95',report?.ipcStats.p95Us,'us']
  ];
  return <><PageHead title="RTOS Trace Profiler" path={bundle.traceName}><span className="mini-score">Health <b>{report?.healthScore ?? '—'}</b> / 100</span></PageHead>
    <div className="kpi-strip panel">{kpis.map(([label,value,unit]) => <div key={label}><span>{label}</span><b>{report?.eventCount ? format(value) : '—'}<small>{unit}</small></b></div>)}</div>
    <Timeline report={report}/>
    <section className="panel"><PanelHead icon={Activity} title="RTOS anomaly diagnostics"><small>{report?.anomalies.length || 0} findings</small></PanelHead><Findings list={report?.anomalies || []} inspect={inspect} empty={report?.eventCount ? 'No scheduling anomalies detected.' : 'No recognized events. Check the raw trace input below.'}/></section>
    <section className="panel"><PanelHead title="Thread latency"><small>Dispatch time in us</small></PanelHead><div className="table-wrap"><table><thead><tr>{['Thread','Prio / policy','Partition','p50','p95','Max','Jitter','CPU %'].map(l => <th key={l}>{l}</th>)}</tr></thead><tbody>{report?.threads.map(t => <tr key={[t.pid,t.tid,t.name].join(':')}>{[t.name,t.prio + ' / ' + t.policy.replace(/^(SCHED_)?/,'SCHED_'),t.partition,t.p50Us,t.p95Us,t.maxUs,t.jitterUs,t.cpuSharePct + '%'].map((v,i) => <td className="mono" key={i}>{v}</td>)}</tr>)}</tbody></table></div></section>
    <section className="panel"><PanelHead title="APS partition budget utilization"/><div className="budgets">{report?.partitions.map(p => <div className="budget" key={p.name}><b>{p.name}</b><div className="budget-bar"><i style={{ width:Math.min(100,p.usedPct) + '%',background:p.overrun ? 'var(--warn)' : undefined }}/>{p.budgetPct != null && <span style={{ left:Math.min(100,p.budgetPct) + '%' }}/>}</div><code>{p.usedPct}% used · {p.budgetPct == null ? 'No budget' : p.budgetPct + '% budget'}</code></div>)}
    {!report?.partitions.length && <small>No partition samples.</small>}</div></section>
    <details className="raw panel"><summary><FileCode2 size={16}/>Raw traceprinter input<ChevronDown size={16}/></summary><Editor value={bundle.trace} onChange={update} name={bundle.traceName}/></details>
  </>;
}

