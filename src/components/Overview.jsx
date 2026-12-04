import React, { useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleCheck, CircleGauge, ListOrdered, Network, Cpu } from 'lucide-react';
import Timeline from './Timeline';
import { Command, DownloadButton, findingKey, format, InspectLink, items, PageHead, pillars, Severity, severityOrder } from './ui';

function ScoreGauge({ score }) {
  const arc = r => {
    const y = 64 + r * Math.SQRT1_2;
    return 'M' + (64 - r * Math.SQRT1_2) + ' ' + y + ' A' + r + ' ' + r + ' 0 1 1 ' + (64 + r * Math.SQRT1_2) + ' ' + y;
  };
  return <svg viewBox="0 0 128 120" className="gauge" aria-label={'Overall score ' + score + ' out of 100'}>
    <path d={arc(52)} fill="none" stroke="#E3E9EF" strokeWidth="8"/>
    <path d={arc(52)} fill="none" stroke="#0B5FFF" strokeWidth="8" pathLength="100" strokeDasharray={score + ' 100'}/>
    {Array.from({ length: 25 }, (_,i) => <line key={i} x1="64" x2="64" y1="3" y2={i%4 ? 6 : 8} stroke="#A9B5C4" transform={'rotate(' + (-135 + 270 * i / 24) + ' 64 64)'}/>)}
    <text x="64" y="76" textAnchor="middle" className="gauge-value">{score}</text><text x="64" y="97" textAnchor="middle" className="gauge-unit">/ 100</text>
  </svg>;
}
export default function Overview({ audit, bundle, inspect }) {
  const [page, setPage] = useState(0);
  const queue = pillars.flatMap(p => items(audit[p.report]).map(f => ({ p, f }))).sort((a,b) => severityOrder[a.f.severity] - severityOrder[b.f.severity]);
  const size = 5, last = Math.max(0, Math.ceil(queue.length / size) - 1), current = Math.min(page,last);
  const meta = audit.buildReport?.metadata;
  const status = audit.totals.critical ? 'critical' : audit.totals.high ? 'high' : 'pass';
  return <>
    <PageHead title="Release overview" path={'samples / ' + bundle.id}><DownloadButton primary name={bundle.id + '-audit.json'} content={JSON.stringify(audit, null, 2)} type="application/json">Export JSON Audit Report</DownloadButton></PageHead>
    <div className="overview-top">
      <section className="panel gate"><div className="panel-head"><h2><CircleGauge size={18}/>Release gate</h2><Severity level={status}>{audit.verdict}</Severity></div>
      <div className="gate-body"><div className="score"><ScoreGauge score={audit.overallScore}/><span className="eyebrow">Overall score</span></div>
        <div className="gate-counts">{[['Critical',audit.totals.critical,'critical'],['High',audit.totals.high,'high'],['Total findings',audit.totals.findings,'']].map(([l,v,c]) => <div key={l}><span><i className={'dot ' + c}/>{l}</span><b>{v}</b></div>)}</div></div>
      <div className="gate-foot"><span><Cpu size={14}/>Target <code>{meta?.architecture || '—'}</code></span><span><Network size={14}/>Stack <code>{meta?.networkStack || '—'}</code></span></div></section>
      <Timeline report={audit.traceReport} compact/>
    </div>
    <div className="section-heading"><h2>Analysis pillars</h2><span>4 analyzers</span></div>
    <div className="pillars">{pillars.map(p => {
      const r = audit[p.report], list = items(r), score = r?.[p.score], top = list[0];
      return <a href={'#' + p.id} className="pillar panel" key={p.id}><div className="pillar-head"><span className="icon-box"><p.icon size={18}/></span><ArrowUpRight size={15}/></div>
        <h3>{p.name}</h3><div className="pillar-metric"><div><b>{score ?? '—'}</b><small>/100</small></div><span className={'grade ' + (top?.severity || 'pass')}>{r?.grade.replaceAll('_',' ').toLowerCase() || 'No input'}</span></div>
        <div className="score-line"><i style={{width:(score || 0) + '%'}}/></div>
        <p title={top?.title}>{top?.title || (r ? 'No findings reported.' : 'Awaiting source input.')}</p></a>;
    })}</div>
    <section className="panel queue"><div className="panel-head"><h2><ListOrdered size={18}/>Priority action queue</h2><small>Highest severity first</small></div>
    {queue.length ? <><div className="table-wrap"><table><thead><tr><th>Severity</th><th>Finding</th><th>Analyzer</th><th>Location</th><th><span className="sr-only">Action</span></th></tr></thead>
      <tbody>{queue.slice(current * size,(current + 1) * size).map(({p,f},i) => <tr key={i}><td><Severity level={f.severity}/></td><td>{f.title}<small className="rule">{f.id}</small></td><td>{p.nav}</td><td className="mono nowrap">{f.line ? 'L' + f.line : format(f.timeUs) + ' us'}</td><td><InspectLink id={p.id} onClick={() => inspect(findingKey(f))}/></td></tr>)}</tbody></table></div>
      <div className="pager"><span>{current * size + 1}–{Math.min((current + 1) * size,queue.length)} of {queue.length} findings</span><div><button aria-label="Previous findings" disabled={!current} onClick={() => setPage(current-1)}><ChevronLeft size={15}/></button><button aria-label="Next findings" disabled={current === last} onClick={() => setPage(current+1)}><ChevronRight size={15}/></button></div></div></> :
      <p className="empty"><CircleCheck size={16}/>No findings in the current audit.</p>}</section>
    <Command label="Host CLI · sample bundle" value={'node bin/qnxscope.mjs audit samples/' + bundle.id + ' --fail-on-critical'}/>
  </>;
}

