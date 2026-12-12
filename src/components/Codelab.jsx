import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, CircleCheck, CircleDashed, CircleX, Clock3, FileDiff, ListChecks, Play, RotateCcw, X } from 'lucide-react';
import { CODELAB_MODULES as labs, verifyLab } from '../../core/codelab.js';
import { buildUnifiedDiff } from '../../core/diff.js';
import { Command, DiffRows, DownloadButton, Editor, PageHead, PanelHead } from './ui';

const storageKey = 'qnxscope.2.codelab';
export function linkedLab() {
  return labs.find(l => window.location.hash === '#codelab/' + l.step);
}
function initialState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const drafts = {};
    for (const lab of labs) {
      const item = saved?.drafts?.[lab.id];
      if (typeof item?.source === 'string' && item.source.length <= 100000) {
        drafts[lab.id] = { source: item.source, checked: item.checked === true };
      }
    }
    const last = labs.find(l => l.id === saved?.selected);
    return { drafts, selected: (linkedLab() ?? last ?? labs[0]).id };
  } catch { return { drafts: {}, selected: (linkedLab() ?? labs[0]).id }; }
}

export function useLabProgress() {
  const [state, setState] = useState(initialState);
  useEffect(() => {
    const change = () => {
      const target = linkedLab();
      if (target) setState(s => s.selected === target.id ? s : { ...s, selected: target.id });
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { /* In-memory drafts still work where persistent storage is disabled. */ }
  }, [state]);
  const { drafts, selected } = state;
  const lab = labs.find(l => l.id === selected);
  const source = drafts[selected]?.source ?? lab.starter;
  const results = useMemo(() => Object.fromEntries(labs.filter(l => drafts[l.id]?.checked)
    .map(l => [l.id, verifyLab(l, drafts[l.id].source)])), [drafts]);
  const completed = labs.filter(l => results[l.id]?.passed).map(l => l.id);
  function save(value, checked = false) {
    setState(s => ({ ...s, drafts: { ...s.drafts, [selected]: { source: value, checked } } }));
  }
  return {
    lab, source, completed, result: results[selected], save,
    select: id => { window.location.hash = 'codelab/' + labs.find(l => l.id === id).step; },
  };
}

export default function Codelab({ lab, source, result, completed, save, select, launch }) {
  const [show, setShow] = useState(false);
  const starter = useMemo(() => verifyLab(lab, lab.starter), [lab]);
  const diff = useMemo(() => show && buildUnifiedDiff(source, lab.solution, lab.filename), [show, source, lab]);
  const next = [...labs.slice(lab.step), ...labs.slice(0, lab.step - 1)].find(l => !completed.includes(l.id));
  function choose(id) {
    select(id);
    setShow(false);
    window.scrollTo(0, 0);
  }
  return <>
    <PageHead title="QNX 8.0 Codelab" path="Six hands-on labs · 50 min · Host only">
      <div className="lab-progress" aria-live="polite">
        <span>{completed.length === labs.length ? 'Course complete' : 'Lab completion'}<b>{completed.length}/{labs.length}</b></span>
        <progress aria-label="Lab completion" max={labs.length} value={completed.length}/>
      </div>
    </PageHead>
    <div className="lab-nav" role="group" aria-label="Choose lab">
      {labs.map(l => <button key={l.id} aria-current={l === lab ? 'step' : undefined}
        data-done={completed.includes(l.id)} onClick={() => choose(l.id)}>
        <b>{completed.includes(l.id) ? <Check size={15}/> : '0' + l.step}</b>{l.short}
      </button>)}
    </div>
    <section className="lab-intro">
      <div><div className="eyebrow">Lab 0{lab.step} <Clock3 size={12}/>{lab.duration}</div>
        <h2>{lab.title}</h2><p>{lab.summary}</p></div>
      <button className="btn" onClick={() => launch(lab, source)}>Open {lab.targetTab === 'aps' ? 'simulator' : 'sample'}<ArrowUpRight size={15}/></button>
    </section>
    <div className="lab-grid" key={lab.id}>
      <div className="lab-work">
        <Editor name={lab.filename} value={source} onChange={v => save(v)}
          tools={<button className="reset-editor" onClick={() => { save(lab.starter); setShow(false); }}><RotateCcw size={13}/>Reset lab</button>}/>
        <div className="lab-buttons">
          <button className="btn primary" onClick={() => { save(source, true); setShow(false); }}><Play size={15}/>Run Live Verifier</button>
          <button className="btn" aria-pressed={show} onClick={() => setShow(!show)}><FileDiff size={15}/>{show ? 'Hide' : 'Show'} Solution Diff</button>
          <DownloadButton name={lab.filename} content={source}>Save file</DownloadButton>
        </div>
      </div>
      <section className="panel lab-checks">
        {show ? <>
          <PanelHead icon={FileDiff} title="Your draft → solution">
            <button className="btn" onClick={() => { save(lab.solution); setShow(false); }}>Use solution</button>
            <button className="plain" aria-label="Close solution diff" onClick={() => setShow(false)}><X size={16}/></button>
          </PanelHead>
          <DiffRows diff={diff}/>
        </> : <>
          <PanelHead icon={ListChecks} title="Verification checklist">
            <span className={'check-status ' + (result ? result.passed ? 'ok' : 'review' : '')}>
              {result ? result.checks.filter(c => c.pass).length + '/' + result.checks.length + ' passed' : 'Ready to run'}
            </span>
          </PanelHead>
          <div aria-live="polite" className="check-content">
            <ul>{(result || starter).checks.map((c, i) => {
              const Icon = !result ? CircleDashed : c.pass ? CircleCheck : CircleX;
              return <li key={i} className={!result ? '' : c.pass ? 'ok' : 'failed'}><Icon size={16}/><span>{c.label}</span></li>;
            })}</ul>
            {result?.evidence && <div className="lab-evidence">{result.evidence}</div>}
            <p>{result && !result.passed ? result.hint || lab.checkpoint : lab.keyConcept}</p>
            {result?.passed && <div className="actions">
              {next && <button className="btn primary" onClick={() => choose(next.id)}>Next lab <ArrowRight size={14}/></button>}
              {result.artifacts.map(a => <DownloadButton key={a.name} {...a}>{a.name}</DownloadButton>)}
              {!next && <span className="success-msg"><CircleCheck size={16}/>All six labs passed</span>}
            </div>}
          </div>
        </>}
      </section>
    </div>
    <Command label={['Host CLI · full fixture','SDP host · compile your saved file','Host CLI · original fixture','SDP host · compile your saved file','QNX 8.0 target · example program','Host CLI · release gate and toolchain'][lab.step - 1]} value={lab.command}/>
  </>;
}
