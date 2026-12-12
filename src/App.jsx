import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Folder, RotateCcw, Upload, X, Undo2 } from 'lucide-react';
import { analyzeProjectBundle, defaultApsConfig, fileKind, planFix, simulateAps } from '../core/index.js';
import { SAMPLE_BUNDLES, CODELAB_MODULES } from '../core/presets.js';
import { labBudgetConfig } from '../core/codelab.js';
import { items, pillars, tabs } from './components/ui';
import Overview from './components/Overview';
import { Buildfile, Porting, Security } from './components/Analyzers';
import Trace from './components/Trace';
import ApsSimulator from './components/ApsSimulator';
import Codelab, { linkedLab, useLabProgress } from './components/Codelab';

const presetNames = {
  'automotive-adas-71-to-80': 'Automotive ADAS 7.1 → 8.0',
  'medical-infusion-rtos': 'Medical Infusion RTOS',
  'qnx8-sensor-resmgr': 'Robotics Sensor Node QNX 8.0',
};
function readTab() {
  if (linkedLab()) return 'codelab';
  const name = window.location.hash.slice(1);
  return tabs.some(t => t.id === name) ? name : 'overview';
}
function Brand() {
  return <a className="brand" href="#overview" aria-label="QNXScope 8.0 overview">
    <svg viewBox="0 0 38 38" width="37" height="37" aria-hidden="true">
      <rect width="38" height="38" rx="9" fill="#1455ee"/>
      <path d="M4 21h8v-8h6v13h7V10h8" fill="none" stroke="white" strokeWidth="2.5" strokeLinejoin="round"/>
      <circle cx="32" cy="10" r="2.5" fill="#6ff3da"/>
    </svg>
    <div><strong>QNXScope <em>8.0</em></strong><small>Host workbench</small></div>
    <span className="version">v2.0</span>
  </a>;
}

export default function App() {
  const [bundle,setBundle] = useState(SAMPLE_BUNDLES[0]);
  const [tab,setTab] = useState(readTab);
  const [inspect,setInspect] = useState(null);
  const [notice,setNotice] = useState('');
  const [revision,setRevision] = useState(0);
  const [backup,setBackup] = useState(null);
  const [aps,setAps] = useState(() => defaultApsConfig());
  const upload = useRef(null), version = useRef(0);
  const progress = useLabProgress();
  const audit = useMemo(() => analyzeProjectBundle(bundle), [bundle]);
  const plans = useMemo(() => pillars.filter(p => audit[p.report]).map(p =>
    planFix(bundle[p.buffer], bundle[p.buffer + 'Name'], p.buffer, audit[p.report])), [bundle, audit]);
  useEffect(() => {
    const route = () => { setTab(readTab()); window.scrollTo(0,0); };
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  function loadPreset(id) {
    version.current++;
    setBundle(SAMPLE_BUNDLES.find(p => p.id === id));
    setRevision(r => r + 1);
    setAps(defaultApsConfig(({ 'automotive-adas-71-to-80':'adas', 'medical-infusion-rtos':'medical', 'qnx8-sensor-resmgr':'telemetry' })[id]));
    setInspect(null);
    setBackup(null);
    setNotice('');
  }
  function update(field,value) {
    setBundle(b => ({...b, [field]:value, edited:true}));
    setBackup(null);
    setInspect(null);
  }
  function apply(changes) {
    setBackup(bundle);
    setBundle({ ...bundle, ...Object.fromEntries(changes.map(p => [p.kind,p.fixedSource])), edited:true });
    setInspect(null);
    setNotice('Updated in memory. Review remaining findings before saving.');
  }
  function launch(lab,source) {
    if (lab.targetTab === 'aps') {
      try { const { config } = labBudgetConfig(source); simulateAps(config); setAps(config); }
      catch { setAps(defaultApsConfig('telemetry')); setNotice('Using defaults until the JSON is valid.'); }
    } else loadPreset(lab.presetId);
    window.location.hash = lab.targetTab;
  }
  async function readFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const field = fileKind(file.name);
    if (!field) { setNotice('Choose a .build, .secpol, .csv, .txt, .c, .cpp or .mk file.'); return; }
    if (file.size > 5 * 1024 * 1024) { setNotice('Use the CLI for inputs larger than 5 MiB.'); return; }
    const ticket = ++version.current;
    try {
      const source = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
      if (!source.trim() || source.includes('\0')) throw new Error('Expected text.');
      if (ticket !== version.current) return;
      setBundle(b => ({...b,[field]:source,[field + 'Name']:file.name,edited:true}));
      setInspect(null);
      setBackup(null);
      window.location.hash = pillars.find(p => p.buffer === field).id;
      setNotice('Loaded ' + file.name);
    } catch { setNotice('Could not read ' + file.name + '. Try selecting it again.'); }
  }
  const counts = Object.fromEntries(pillars.map(p => [p.id,items(audit[p.report]).length]));
  counts.overview = audit.totals.findings;
  counts.codelab = progress.completed.length + '/' + CODELAB_MODULES.length;
  const inputProps = field => ({ bundle, inspect, update:value => update(field,value), apply:() => apply(plans.filter(p => p.kind === field)) });

  return <><a href="#workbench" className="skip" onClick={e => {e.preventDefault(); document.getElementById('workbench').focus();}}>Skip to workbench</a>
    <header><div className="shell header-row"><Brand/><div className="header-controls">
      <span className="engine"><i/>Local analysis</span>
      {backup && <button className="btn" aria-label="Undo fixes" onClick={() => {setBundle(backup); setBackup(null); setNotice('Previous inputs restored.');}}><Undo2 size={15}/>Undo fixes</button>}
      <label className="preset"><Folder size={15}/><span className="sr-only">Sample preset</span><select value={bundle.id} onChange={e => loadPreset(e.target.value)}>{SAMPLE_BUNDLES.map(p => <option key={p.id} value={p.id}>{presetNames[p.id] ?? p.name}</option>)}</select><ChevronDown size={14}/></label>
      <button className="btn" aria-label="Reset Preset" onClick={() => {loadPreset(bundle.id);setNotice('Preset restored.');}}><RotateCcw size={14}/>Reset Preset</button>
      <button className="btn primary upload" aria-label="Upload Local File" onClick={() => upload.current.click()}><Upload size={15}/><span>Upload<span className="long-name"> Local File</span></span></button>
      <input ref={upload} hidden type="file" accept=".build,.secpol,.csv,.txt,.trace,.c,.cpp,.cc,.cxx,.h,.hh,.hpp,.hxx,.mk" onChange={readFile}/></div></div>
    <div className="nav-border"><nav className="shell" aria-label="Workbench">{tabs.map(t => <a key={t.id} href={'#' + t.id} onClick={() => setInspect(null)} aria-current={tab === t.id ? 'page' : undefined}><t.icon size={15}/><span className="nav-name">{t.nav}</span>{counts[t.id] !== undefined && <span className="count">{counts[t.id]}</span>}</a>)}</nav></div></header>
    <main id="workbench" className="shell" tabIndex="-1" key={revision}>
      {tab === 'overview' && <Overview plans={plans} apply={apply} audit={audit} bundle={bundle} inspect={setInspect}/>}
      {tab === 'buildfile' && <Buildfile {...inputProps('buildfile')} report={audit.buildReport}/>}
      {tab === 'secpol' && <Security {...inputProps('secpol')} report={audit.secpolReport} defaults={audit.toolchain}/>}
      {tab === 'trace' && <Trace {...inputProps('trace')} report={audit.traceReport}/>}
      {tab === 'porting' && <Porting {...inputProps('source')} report={audit.portReport} defaults={audit.toolchain}/>}
      {tab === 'aps' && <ApsSimulator config={aps} change={setAps}/>}
      {tab === 'codelab' && <Codelab key={progress.lab.id} {...progress} launch={launch}/>}
      <footer><span>QNXScope 8.0 · v2.0</span><span>Host analysis · Synthetic sample traces · No target execution</span></footer>
    </main>{notice && <div role="status" className="toast">{notice}<button aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14}/></button></div>}</>;
}

