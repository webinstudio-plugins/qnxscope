import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Folder, RotateCcw, Upload, X } from 'lucide-react';
import { analyzeProjectBundle } from '../core/index';
import { SAMPLE_BUNDLES, CODELAB_MODULES } from '../core/presets';
import { items, pillars, tabs } from './components/ui';
import Overview from './components/Overview';
import { Buildfile, Porting, Security } from './components/Analyzers';
import Trace from './components/Trace';
import Codelab, { useLabProgress } from './components/Codelab';

const presetNames = {
  'automotive-adas-71-to-80':'Automotive ADAS 7.1 → 8.0',
  'medical-infusion-rtos':'Medical Infusion RTOS',
  'qnx8-sensor-resmgr':'Robotics Sensor Node QNX 8.0',
};
const fileRoutes = { build:'buildfile', secpol:'secpol', csv:'trace', txt:'trace', c:'source', cpp:'source', mk:'source' };
function readTab() {
  const name = window.location.hash.slice(1);
  return tabs.some(t => t.id === name) ? name : 'overview';
}
function Brand() {
  return <a className="brand" href="#overview" aria-label="QNXScope 8.0 overview">
    <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><rect width="36" height="36" rx="7" fill="#0B5FFF"/><path d="M5 22h7v-9h6v13h6V10h7" fill="none" stroke="white" strokeWidth="2.4" strokeLinejoin="miter"/></svg>
    <div><strong>QNXScope <em>8.0</em></strong><small>QNX OS 8.0 Host Tooling</small></div></a>;
}
export default function App() {
  const [bundle,setBundle] = useState(SAMPLE_BUNDLES[0]);
  const [tab,setTab] = useState(readTab);
  const [inspect,setInspect] = useState(null);
  const [notice,setNotice] = useState('');
  const [revision,setRevision] = useState(0);
  const upload = useRef(null), version = useRef(0);
  const progress = useLabProgress();
  const audit = useMemo(() => analyzeProjectBundle(bundle), [bundle]);
  useEffect(() => {
    const route = () => { setTab(readTab()); window.scrollTo(0,0); };
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  function loadPreset(id) {
    version.current++;
    setBundle(SAMPLE_BUNDLES.find(p => p.id === id));
    setRevision(r => r + 1);
    setInspect(null);
    setNotice('');
  }
  function update(field,value) {
    setBundle(b => ({...b,[field]:value}));
    setInspect(null);
  }
  async function readFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const field = fileRoutes[file.name.split('.').pop().toLowerCase()];
    if (!field) { setNotice('Choose a .build, .secpol, .csv, .txt, .c, .cpp or .mk file.'); return; }
    const ticket = ++version.current;
    try {
      const source = await file.text();
      if (ticket !== version.current) return;
      setBundle(b => ({...b,[field]:source,[field + 'Name']:file.name}));
      setInspect(null);
      window.location.hash = pillars.find(p => p.buffer === field).id;
      setNotice('Loaded ' + file.name);
    } catch { setNotice('Could not read ' + file.name + '. Try selecting it again.'); }
  }
  const counts = Object.fromEntries(pillars.map(p => [p.id,items(audit[p.report]).length]));
  counts.overview = audit.totals.findings;
  counts.codelab = progress.completed.length + '/' + CODELAB_MODULES.length;
  const inputProps = field => ({ bundle, inspect, update:value => update(field,value) });

  return <><a href="#workbench" className="skip" onClick={e => {e.preventDefault(); document.getElementById('workbench').focus();}}>Skip to workbench</a>
    <header><div className="shell header-row"><Brand/><div className="header-controls">
      <label className="preset"><Folder size={15}/><span className="sr-only">Sample preset</span><select value={bundle.id} onChange={e => loadPreset(e.target.value)}>{SAMPLE_BUNDLES.map(p => <option key={p.id} value={p.id}>{presetNames[p.id] ?? p.name}</option>)}</select><ChevronDown size={14}/></label>
      <button className="btn" onClick={() => {loadPreset(bundle.id);setNotice('Preset restored.');}}><RotateCcw size={14}/>Reset Preset</button>
      <button className="btn upload" onClick={() => upload.current.click()}><Upload size={15}/>Upload Local File</button>
      <input ref={upload} hidden type="file" accept=".build,.secpol,.csv,.txt,.c,.cpp,.mk" onChange={readFile}/></div></div>
    <div className="nav-border"><nav className="shell">{tabs.map(t => <a key={t.id} href={'#' + t.id} onClick={() => setInspect(null)} aria-current={tab === t.id ? 'page' : undefined}><t.icon size={15}/>{t.nav}<span className="count">{counts[t.id]}</span></a>)}</nav></div></header>
    <main id="workbench" className="shell" tabIndex="-1" key={revision}>
      {tab === 'overview' && <Overview audit={audit} bundle={bundle} inspect={setInspect}/>}
      {tab === 'buildfile' && <Buildfile {...inputProps('buildfile')} report={audit.buildReport}/>}
      {tab === 'secpol' && <Security {...inputProps('secpol')} report={audit.secpolReport}/>}
      {tab === 'trace' && <Trace {...inputProps('trace')} report={audit.traceReport}/>}
      {tab === 'porting' && <Porting {...inputProps('source')} report={audit.portReport} defaults={audit.toolchain}/>}
      {tab === 'codelab' && <Codelab {...progress} launch={lab => {loadPreset(lab.presetId); window.location.hash = lab.targetTab;}}/>}
    </main>{notice && <div role="status" className="toast">{notice}<button aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14}/></button></div>}</>;
}

