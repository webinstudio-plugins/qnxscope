import React, { useState } from 'react';
import { ArrowUpRight, Clock3 } from 'lucide-react';
import { CODELAB_MODULES } from '../../core/presets';
import { Command, PageHead } from './ui';

const storageKey = 'qnxscope.8.completedLabs';
export function useLabProgress() {
  const [completed,setCompleted] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return CODELAB_MODULES.filter(l => Array.isArray(saved) && saved.includes(l.id)).map(l => l.id);
    } catch { return []; }
  });
  function toggle(id) {
    const next = completed.includes(id) ? completed.filter(v => v !== id) : [...completed,id];
    setCompleted(next);
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { /* Session progress still works when storage is unavailable. */ }
  }
  return {completed,toggle};
}
export default function Codelab({ completed, toggle, launch }) {
  return <><PageHead title="QNX 8.0 Codelab" path="Host-side migration and RTOS analysis"><div className="lab-progress">{completed.length} / {CODELAB_MODULES.length} labs completed<progress max={CODELAB_MODULES.length} value={completed.length}/></div></PageHead>
    <div className="labs">{CODELAB_MODULES.map(lab => <article className="panel lab" key={lab.id}><div className="lab-meta"><span className="eyebrow">Lab {String(lab.step).padStart(2,'0')}</span><span><Clock3 size={13}/>{lab.duration}</span></div>
      <h2>{lab.title}</h2><p>{lab.keyConcept}</p><Command value={lab.command}/><div className="checkpoint"><div className="eyebrow">Verification checkpoint</div><p>{lab.checkpoint}</p></div>
      <div className="lab-actions"><label><input type="checkbox" checked={completed.includes(lab.id)} onChange={() => toggle(lab.id)}/>Completed</label><button className="btn primary" onClick={() => launch(lab)}>Launch Lab in Workbench<ArrowUpRight size={14}/></button></div>
    </article>)}</div></>;
}

