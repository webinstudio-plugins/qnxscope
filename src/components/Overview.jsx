import React, { useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleCheck, CircleGauge, ListOrdered, Network, Cpu, Wrench, X, FileDiff, Download, ChevronDown } from 'lucide-react';
import Timeline from './Timeline';
import { Command, download, DiffRows, findingKey, format, InspectLink, items, PageHead, pillars, Severity, severityOrder } from './ui';

import { formatReport, fixSummary } from '../../core/index.js';

function Exports({ plans, audit, bundle }) {
  const [format, setFormat] = useState('json');
  const extensions = {json:'json',sarif:'sarif',junit:'xml',markdown:'md'};
  function save() {
    const content = format === 'json' ? JSON.stringify(audit, null, 2) : formatReport(plans,format);
    download(bundle.id + '-audit.' + extensions[format], content + '\n');
  }
  return <div className="exports">
    <label><select aria-label="Report format" value={format} onChange={e => setFormat(e.target.value)}>
      <option value="json">JSON</option><option value="sarif">SARIF 2.1.0</option>
      <option value="junit">JUnit XML</option><option value="markdown">Markdown</option>
    </select><ChevronDown size={14}/></label>
    <button className="btn" onClick={save} disabled={audit.incomplete}><Download size={15}/>Export report</button>
  </div>;
}

function Preview({ plans, apply }) {
  const dialog = useRef(null);
  const [file,setFile] = useState(0);
  const changes = plans.filter(p => p.changed);
  const summary = fixSummary(plans);
  const current = changes[file] || changes[0];
  if (!current) return null;
  return <>
    <button className="btn primary" onClick={() => dialog.current.showModal()}><Wrench size={15}/>Preview fixes · {changes.length} {changes.length === 1 ? 'file' : 'files'}</button>
    <dialog className="fix-modal" ref={dialog} aria-label="Review proposed fixes">
      <div className="panel-head"><h2><FileDiff size={16}/>Migration preview</h2>
        <button className="plain" aria-label="Close preview" onClick={() => dialog.current.close()}><X size={17}/></button>
      </div>
      <div className="preview-metrics">
        <span>Readiness <b>{summary.before.overallScore} → {summary.after.overallScore}</b></span>
        <span>Critical <b>{summary.before.totals.critical} → {summary.after.totals.critical}</b></span>
        <span>Trace preserved</span>
      </div>
      <div className="switches">{changes.map((p,i) => <button key={p.kind} aria-pressed={p === current} onClick={() => setFile(i)}>{p.filename}</button>)}</div>
      <DiffRows diff={current.diff}/>
      <div className="modal-foot"><small>Review disabled grants, BSP choices and remaining critical findings. Files on disk stay unchanged.</small>
        <div className="actions"><button className="btn" onClick={() => download('qnxscope.patch',summary.unifiedDiff)}><Download size={15}/>Download patch</button>
        <button className="btn primary" onClick={() => { dialog.current.close(); apply(changes); }}>Apply fixes</button></div>
      </div>
    </dialog>
  </>;
}

function ScoreGauge({ score }) {
  const arc = r => {
    const y = 64 + r * Math.SQRT1_2;
    return 'M' + (64 - r * Math.SQRT1_2) + ' ' + y + ' A' + r + ' ' + r + ' 0 1 1 ' + (64 + r * Math.SQRT1_2) + ' ' + y;
  };
  return <svg viewBox="0 0 128 120" className="gauge" aria-label={'Overall score ' + score + ' out of 100'}>
    <path d={arc(52)} fill="none" stroke="#E3E9EF" strokeWidth="8"/>
    <path d={arc(52)} fill="none" stroke={score < 60 ? '#eb4f4f' : score < 90 ? '#e9913d' : '#118460'} strokeWidth="8" pathLength="100" strokeDasharray={score + ' 100'}/>
    {Array.from({ length: 25 }, (_,i) => <line key={i} x1="64" x2="64" y1="3" y2={i%4 ? 6 : 8} stroke="#A9B5C4" transform={'rotate(' + (-135 + 270 * i / 24) + ' 64 64)'}/>)}
    <text x="64" y="76" textAnchor="middle" className="gauge-value">{score}</text><text x="64" y="97" textAnchor="middle" className="gauge-unit">/ 100</text>
  </svg>;
}
export default function Overview({ audit, bundle, inspect, plans, apply }) {
  const [page, setPage] = useState(0);
  const queue = pillars.flatMap(p => items(audit[p.report]).map(f => ({ p, f }))).sort((a,b) => severityOrder[a.f.severity] - severityOrder[b.f.severity]);
  const size = 5, last = Math.max(0, Math.ceil(queue.length / size) - 1), current = Math.min(page,last);
  const meta = audit.buildReport?.metadata;
  const status = audit.verdict === 'NO_DATA' ? 'high' : audit.totals.critical ? 'critical' : audit.totals.high ? 'high' : 'pass';
  return <>
    <PageHead title="Release overview" path={(bundle.edited ? 'Local workspace · ' : 'samples / ') + bundle.id}>
      <Exports plans={plans} audit={audit} bundle={bundle}/><Preview plans={plans} apply={apply}/>
    </PageHead>
    {audit.incomplete && <div role="alert" className="form-warning">Complete all four inputs with readable data to export this audit. Scores cover available inputs only.</div>}
    <div className="overview-top">
      <section className="panel gate"><div className="panel-head"><h2><CircleGauge size={18}/>Release gate</h2><Severity level={status}>{audit.verdict}</Severity></div>
      <div className="gate-body"><div className="score"><ScoreGauge score={audit.overallScore}/><span className="eyebrow">Overall score</span></div>
        <div className="gate-counts">{[['Critical',audit.totals.critical,'critical'],['High',audit.totals.high,'high'],['Total findings',audit.totals.findings,'']].map(([l,v,c]) => <div key={l}><span><i className={'dot ' + c}/>{l}</span><b>{v}</b></div>)}</div></div>
      <div className="gate-foot"><span><Cpu size={14}/>Target <code>{meta?.architecture || '—'}</code></span><span><Network size={14}/>Stack <code>{meta?.networkStack || '—'}</code></span></div></section>
      <Timeline report={audit.traceReport} compact/>
    </div>
    <div className="section-heading"><h2>Analyzer results</h2><span>{plans.filter(p => p.before.grade !== 'NO_DATA').length} inputs · host checks</span></div>
    <div className="pillars">{pillars.map(p => {
      const r = audit[p.report], list = items(r), score = r?.[p.score], top = list[0];
      return <a href={'#' + p.id} className="pillar panel" key={p.id}><div className="pillar-head"><span className="icon-box"><p.icon size={18}/></span><ArrowUpRight size={15}/></div>
        <h3>{p.name}</h3><div className="pillar-metric"><div><b>{score ?? '—'}</b><small>/100</small></div><span className={'grade ' + (top?.severity || (score == null ? 'high' : 'pass'))}>{r?.grade.replaceAll('_',' ').toLowerCase() || 'No input'}</span></div>
        <div className="score-line"><i style={{width:(score || 0) + '%'}}/></div>
        <p title={top?.title}>{top?.title || (r ? 'No findings reported.' : 'Awaiting source input.')}</p></a>;
    })}</div>
    <section className="panel queue"><div className="panel-head"><h2><ListOrdered size={18}/>Priority action queue</h2><small>Highest severity first</small></div>
    {queue.length ? <><div className="table-wrap"><table><thead><tr><th>Severity</th><th>Finding</th><th>Analyzer</th><th>Location</th><th><span className="sr-only">Action</span></th></tr></thead>
      <tbody>{queue.slice(current * size,(current + 1) * size).map(({p,f},i) => <tr key={i}><td><Severity level={f.severity}/></td><td>{f.title}<small className="rule">{f.id}</small></td><td>{p.nav}</td><td className="mono nowrap">{f.timeUs != null ? format(f.timeUs) + ' µs' : 'L' + f.line}</td><td><InspectLink id={p.id} onClick={() => inspect(findingKey(f))}/></td></tr>)}</tbody></table></div>
      <div className="pager"><span>{current * size + 1}–{Math.min((current + 1) * size,queue.length)} of {queue.length} findings</span><div><button aria-label="Previous findings" disabled={!current} onClick={() => setPage(current-1)}><ChevronLeft size={15}/></button><button aria-label="Next findings" disabled={current === last} onClick={() => setPage(current+1)}><ChevronRight size={15}/></button></div></div></> :
      <p className="empty"><CircleCheck size={16}/>No findings in the current audit.</p>}</section>
    <Command label="Host CLI · sample bundle" value={'node bin/qnxscope.mjs audit samples/' + bundle.id + ' --fail-on-critical'}/>
  </>;
}

