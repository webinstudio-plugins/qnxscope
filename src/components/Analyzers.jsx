import React, { useState } from 'react';
import { Braces, FileDiff, ListChecks, Wrench } from 'lucide-react';
import { generateToolchainBundle } from '../../core/index';
import { Command, CopyButton, DownloadButton, Editor, Findings, PageHead, PanelHead, Severity } from './ui';

function Score({ value }) {
  return <span className="mini-score">Score <b>{value ?? '—'}</b> / 100</span>;
}
export function Buildfile({ bundle, report, update, inspect }) {
  const [view, setView] = useState('diagnostics');
  return <><PageHead title="mkifs Buildfile Migrator" path={bundle.buildfileName}><Score value={report?.readinessScore}/></PageHead>
    <div className="toolbar"><button className="btn primary" disabled={!report?.diff.changedLines} onClick={() => update(report.migratedSource)}><Wrench size={15}/>Apply QNX 8.0 Migration</button>
      <DownloadButton name={bundle.buildfileName} content={bundle.buildfile}>Download .build</DownloadButton><CopyButton value={report?.diff.unifiedText ?? ''}>Copy Unified Patch</CopyButton></div>
    <div className="split"><Editor value={bundle.buildfile} name={bundle.buildfileName} onChange={update}><span>Target <code>{report?.metadata.architecture ?? '—'}</code></span><span>Stack <code>{report?.metadata.networkStack ?? '—'}</code></span></Editor>
    <section className="panel"><div className="switches">{[['diagnostics','Diagnostics'],['patch','Unified Diff Patch']].map(([id,l]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{l}</button>)}</div>
    {view === 'diagnostics' ? <Findings list={report?.findings || []} inspect={inspect}/> : <div className="diff"><div className="diff-head"><FileDiff size={15}/>{report?.diff.changedLines ?? 0} changed lines</div>{report?.diff.hunks.map((h,i) => <div className={'diff-row ' + h.type} key={i}><span>{h.oldLine}</span><span>{h.newLine}</span><b>{({ add:'+', del:'−', context:' ' })[h.type]}</b><code>{h.text}</code></div>)}</div>}</section></div>
  </>;
}
export function Security({ bundle, report, update, inspect }) {
  return <><PageHead title="Security Policy Auditor" path={bundle.secpolName}><Score value={report?.securityScore}/></PageHead>
    <div className="toolbar"><button className="btn primary" disabled={!report || report.fixedSource === bundle.secpol} onClick={() => update(report.fixedSource)}><Wrench size={15}/>Fix interruptevent → interrupt</button>
    <DownloadButton name={bundle.secpolName} content={bundle.secpol}>Download .secpol</DownloadButton></div>
    <div className="split"><Editor value={bundle.secpol} name={bundle.secpolName} onChange={update}/>
    <div className="stack"><section className="panel"><PanelHead title="Type capability matrix"/><div className="table-wrap"><table><thead><tr>{['Type','Declared','Abilities','Attach paths','Risk'].map(l => <th key={l}>{l}</th>)}</tr></thead><tbody>{report?.matrix.map(t => <tr key={t.type}><td><code>{t.type}</code></td><td>{t.declared ? 'Yes' : 'No'}</td><td><code>{t.abilities.join(', ') || '—'}</code></td><td><code>{t.attachPaths.join(', ') || '—'}</code></td><td><Severity level={t.risk === 'elevated' ? 'high' : 'pass'}>{t.risk}</Severity></td></tr>)}</tbody></table></div>
    {!report?.matrix.length && <p className="empty">No type capabilities found.</p>}</section>
    <section className="panel"><PanelHead icon={ListChecks} title="Policy diagnostics"/><Findings list={report?.findings || []} inspect={inspect}/></section></div></div>
    <Command label="Host build command" value={report?.compileCommand || 'secpolcompile -o secpol.bin ' + bundle.secpolName}/></>;
}

function Toolchain({ bundle, defaults }) {
  const [arch,setArch] = useState(defaults.arch);
  const [kernel,setKernel] = useState(defaults.kernelBin);
  const [project,setProject] = useState(bundle.buildfileName.replace(/\.build$/i,'').replace(/[^A-Za-z0-9_-]/g,'_'));
  const [file,setFile] = useState('cmake');
  const valid = /^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(project);
  const result = generateToolchainBundle({arch, projectName: project, instrumented: kernel === 'procnto-smp-instr'});
  const files = { cmake:[result.cmakeFilename,result.cmakeToolchain], qemu:[result.qemuFilename,result.qemuScript], image:['build-image.sh',result.mkifsSnippet] };
  const [name,source] = files[file];
  return <section className="panel toolchain"><PanelHead icon={Braces} title="QNX SDP 8.0 cross-compile toolchain & QEMU"/>
    <div className="fields"><label><span id="arch-label">Target architecture</span><select aria-labelledby="arch-label" value={arch} onChange={e => setArch(e.target.value)}><option>aarch64le</option><option>x86_64</option></select></label>
    <label><span id="kernel-label">Kernel</span><select aria-labelledby="kernel-label" value={kernel} onChange={e => setKernel(e.target.value)}><option>procnto-smp-instr</option><option>procnto-smp</option></select></label>
    <label>Project name<input value={project} onChange={e => setProject(e.target.value)} aria-invalid={!valid}/></label></div>
    {valid ? <><div className="file-toolbar"><div className="switches">{Object.entries(files).map(([key,[filename]]) => <button key={key} aria-pressed={key === file} onClick={() => setFile(key)}>{filename}</button>)}</div>
    <div className="actions"><CopyButton value={source}/><DownloadButton name={name} content={source}/></div></div><pre className="generated">{source}</pre></> : <p className="empty">Enter a project identifier using letters, digits, underscores or internal hyphens.</p>}</section>;
}
export function Porting({ bundle, report, update, inspect, defaults }) {
  return <><PageHead title="C/C++ Porting Scanner" path={bundle.sourceName}><Score value={report?.portScore}/></PageHead>
    <div className="split"><Editor name={bundle.sourceName} value={bundle.source} onChange={update}/><section className="panel"><PanelHead icon={ListChecks} title="Porting diagnostics"><small>{report?.counts.total || 0} findings</small></PanelHead><Findings list={report?.findings || []} inspect={inspect}/></section></div>
    <Toolchain bundle={bundle} defaults={defaults}/></>;
}

