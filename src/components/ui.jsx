import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChartGantt, ArrowUpRight, BookOpen, Braces, Check, Copy, Cpu, Download, FileCode2, LayoutDashboard, ShieldCheck, Terminal } from 'lucide-react';

export const pillars = [
  { id: 'buildfile', name: 'mkifs buildfile', nav: 'Buildfile', icon: Cpu, report: 'buildReport', score: 'readinessScore', buffer: 'buildfile' },
  { id: 'secpol', name: 'Security policy', nav: 'Security Policy', icon: ShieldCheck, report: 'secpolReport', score: 'securityScore', buffer: 'secpol' },
  { id: 'trace', name: 'RTOS trace', nav: 'RTOS Trace', icon: Activity, report: 'traceReport', score: 'healthScore', buffer: 'trace' },
  { id: 'porting', name: 'C/C++ porting', nav: 'Porting', icon: Braces, report: 'portReport', score: 'portScore', buffer: 'source' },
];
export const tabs = [{ id: 'overview', nav: 'Overview', icon: LayoutDashboard }, ...pillars, { id: 'aps', nav: 'APS Simulator', icon: ChartGantt }, { id: 'codelab', nav: 'Codelab', icon: BookOpen }];
export const severityOrder = { critical: 0, high: 1, medium: 2, info: 3 };
export const items = report => report?.findings ?? report?.anomalies ?? [];
export const findingKey = f => f.id + '-' + (f.line ?? f.timeUs);
export const format = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });

export function download(name, content, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function DownloadButton({ name, content, children, type, primary }) {
  return <button className={primary ? 'btn primary' : 'btn'} onClick={() => download(name, content, type)}><Download size={15}/>{children ?? 'Download'}</button>;
}
export function CopyButton({ value, children = 'Copy' }) {
  const [state, setState] = useState('');
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setState('Copied'); }
    catch { setState('Copy unavailable'); }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(''), 1900);
  }
  return <button className="btn copy" onClick={copy}>{state === 'Copied' ? <Check size={14}/> : <Copy size={14}/>}<span aria-live="polite">{state || children}</span></button>;
}
export function Command({ value, label }) {
  return <div className="command"><Terminal size={16}/><div>{label && <div className="eyebrow">{label}</div>}<code>{value}</code></div><CopyButton value={value}/></div>;
}
export function PageHead({ title, path, children }) {
  return <div className="page-head"><div><h1>{title}</h1>{path && <div className="path">{path}</div>}</div><div className="actions">{children}</div></div>;
}
export function PanelHead({ icon: Icon, title, children }) {
  return <div className="panel-head"><h2>{Icon && <Icon size={17}/>} {title}</h2>{children}</div>;
}
export function Severity({ level, children }) {
  return <span className={'severity ' + level}><i/>{children || level}</span>;
}
export function Editor({ value, onChange, name, children, tools }) {
  const gutter = useRef(null);
  const lines = value.split('\n').length;
  return <section className="panel editor"><PanelHead icon={FileCode2} title={name}><div className="actions"><small className="mono">{lines} lines</small>{tools}</div></PanelHead>
    {children && <div className="editor-meta">{children}</div>}
    <div className="editing"><div ref={gutter} className="gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</div>
    <textarea aria-label={'Edit ' + name} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" value={value} onChange={e => onChange(e.target.value)} onScroll={e => { gutter.current.scrollTop = e.currentTarget.scrollTop; }}/></div></section>;
}
export function Findings({ list, inspect, empty = 'No findings in this input.' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!inspect) return;
    const el = Array.from(ref.current?.children || []).find(el => el.dataset.issue === inspect);
    if (el) { el.open = true; el.scrollIntoView({ block: 'center' }); el.querySelector('summary')?.focus({ preventScroll: true }); }
  }, [inspect]);
  return <div ref={ref} className="findings">{list.length ? list.map((f, i) =>
    <details data-issue={findingKey(f)} key={findingKey(f) + '-' + i} open={i === 0 || undefined}>
      <summary><span className="finding-meta"><Severity level={f.severity}/><code>{f.timeUs != null ? format(f.timeUs) + ' µs · L' + f.line : 'L' + f.line}</code></span><strong>{f.title}</strong><span className="expand">⌄</span></summary>
      <div className="finding-body"><code className="rule">{f.id}</code>{f.message && <p>{f.message}</p>}{f.snippet && <pre>{f.snippet}</pre>}
      <div className="eyebrow">Remediation</div><p>{f.remediation}</p>{f.docRef && <small>{f.docRef}</small>}</div>
    </details>) : <p className="empty">{empty}</p>}</div>;
}
export function InspectLink({ id, children = 'Inspect', onClick }) {
  return <a className="inspect" href={'#' + id} onClick={onClick}>{children}<ArrowUpRight size={14}/></a>;
}


export function DiffRows({ diff }) {
  return <div className="diff">
    <div className="diff-head">{diff?.changedLines ?? 0} changed lines
      {diff?.changedLines > 0 && <span>+ {diff.hunks.filter(h => h.type === 'add').length} / − {diff.hunks.filter(h => h.type === 'del').length}</span>}
    </div>
    {diff?.changedLines ? diff.hunks.map((h,i) => <div className={'diff-row ' + h.type} key={i}>
      <span>{h.oldLine}</span><span>{h.newLine}</span><b>{({ add:'+', del:'−', context:' ' })[h.type]}</b><code>{h.text}</code>
    </div>) : <p className="empty">No changes to display.</p>}
  </div>;
}
