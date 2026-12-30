import React, {useEffect,useRef,useState,useMemo} from "react";
import { Icon } from "./icons";
import type {PackageSource, GamePackage} from "./v2types";
import {downloadOptions} from "./package-matching";
import {sourceDiagnostics} from './download-health';
export function SourcePicker({sources,appId,title,platform,onClose,onChoose,onManage,onRefresh,onReport}: {sources:PackageSource[];appId?:string;title:string;platform:string;onClose:()=>void;onChoose:(s:PackageSource,p:GamePackage)=>Promise<void>;onManage:()=>void;onRefresh:()=>Promise<void>;onReport?:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null);
 const [search,setSearch]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const modal=dialog.current;modal?.showModal();return()=>{if(modal?.open)modal.close()}},[]);
 const options=useMemo(()=>downloadOptions(sources,appId,title,platform),[sources,appId,title,platform]);
 const rows=options.filter(({p})=>p.title.toLowerCase().includes(search.toLowerCase()));
 const act=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');try{await fn()}catch(e){setError(String(e))}finally{setBusy(false)}};
 return <dialog ref={dialog} className="download-picker" onCancel={onClose} aria-label="Choose Download Source">
  <div className="section-heading"><div><h2>Download {title}</h2><small className="muted">Packages from your enabled feeds</small></div><button className="icon-button" aria-label="Close download sources" onClick={onClose}><Icon name="x" size={18} /></button></div>
  <input autoFocus placeholder="Search packages" aria-label="Search download releases" value={search} onChange={e=>setSearch(e.target.value)} />
  <div className="actions"><span className="muted">{rows.length} {rows.length===1?"package":"packages"}</span><button disabled={busy} onClick={()=>void act(onRefresh)}>Sync feeds</button><button onClick={onManage}>Manage feeds</button></div>
  {error&&<p role="alert">{error}</p>}
  <div className="download-options">{rows.slice(0,200).map(({s,p})=><button className="download-option" disabled={busy} key={s.id+p.id} onClick={()=>void act(()=>onChoose(s,p))}>
    <strong>{p.title}</strong><span>{s.name}{p.version ? ` · ${p.version}` : ""} · {p.sizeLabel || (p.bytes ? (p.bytes/1024**3).toFixed(1)+' GB' : 'Size unknown')}{p.uploadDate&&Number.isFinite(Date.parse(p.uploadDate))?' · '+new Date(p.uploadDate).toLocaleDateString():''}</span>
    <small>{p.transport === 'torrent' ? 'Torrent · download in Ember; piece hashes checked by the torrent protocol' : p.transport === 'host' ? `File host · ${new URL(p.url).hostname} · browser step required` : `Direct download · SHA-256 verified · ${p.authorization.license}`}</small>
  </button>)}</div>
  {!rows.length&&<p className="empty">No package from your enabled feeds matches this game on this platform. Sync your feeds or add one in Settings.</p>}
  {!rows.length&&<div className="source-diagnostics"><p>{sources.filter(s=>s.enabled).length} enabled feeds with {sources.filter(s=>s.enabled).reduce((count,s)=>count+s.packages.length,0).toLocaleString()} packages. Disabled feeds and packages for other platforms aren't shown.</p>{onReport&&<button onClick={onReport}>Report missing game</button>}</div>}

 </dialog>;
}
export function SourceSettings({sources,call}: {sources:PackageSource[];call:(action:any,p?:any)=>Promise<any>}) {
 const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const run=async(action:string,p?:any)=>{setBusy(true);setError('');try{await call(action,p)}catch(e){setError(String(e))}finally{setBusy(false)}};
 return <section className="settings-panel"><h2>Download sources</h2><p>Ember includes the community JSON catalogs from earlier versions and supports publisher-verified package feeds. Community listings are provided by their publishers; Ember cannot verify their safety or distribution rights.</p>
 <div className="actions"><button disabled={busy} onClick={()=>void run('importSourceFile')}>Import feed file</button><button disabled={busy} onClick={()=>void run('syncSources')}>{busy?'Synchronizing…':'Sync all sources'}</button></div>
 <form className="inline-form" onSubmit={e=>{e.preventDefault();void run('addSource',{url}).then(()=>setUrl(''))}}><input aria-label="New source URL" type="url" required placeholder="https://example.com/source.json" value={url} onChange={e=>setUrl(e.target.value)} /><button disabled={busy}>Add source</button></form>
 {error&&<p role="alert">{error}</p>}{sources.map(s=><article className="source-package" key={s.id}><h3>{s.name} <span className="pill">{s.enabled?'Enabled':'Disabled'}</span></h3><p>{s.snapshotOrigin || (s.localSnapshot ? 'Local catalog' : s.updated ? 'Online catalog' : 'Not loaded')} · {s.packages.length.toLocaleString()} packages · {s.updated?new Date(s.updated).toLocaleString():'Not refreshed'}</p>
 <form className="inline-form" key={s.url} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void run('source',{id:s.id,action:'update',url:String(data.get('url'))})}}><input name="url" aria-label={`${s.name} source URL`} type="url" required defaultValue={s.url}/><button disabled={busy}>Update URL</button></form>
 <div className="source-diagnostics"><p>{sourceDiagnostics(s).status} · {sourceDiagnostics(s).groups.toLocaleString()} games</p><small>Last successful load: {sourceDiagnostics(s).success?new Date(sourceDiagnostics(s).success!).toLocaleString():'Not recorded'} · Last refresh attempt: {s.lastAttempt?new Date(s.lastAttempt).toLocaleString():s.localSnapshot?'Local imports refresh when imported again':'Not recorded'}</small></div>
 {s.resolvedUrl&&s.resolvedUrl!==s.url&&<small>Loaded mirror: {s.resolvedUrl}</small>}{s.error&&<details><summary>Refresh unavailable · {s.packages.length?'using the last loaded feed':'nothing loaded yet'}</summary><p className="muted">{s.error}</p><p>Retry the refresh or import the feed file. Packages already loaded are kept.</p></details>}
 <div className="actions">{['toggle','refresh','remove'].map(action=><button key={action} disabled={busy} onClick={()=>void run('source',{id:s.id,action})}>{action==='toggle'?(s.enabled?'Disable':'Enable'):action==='refresh'?'Refresh':'Remove'}</button>)}</div></article>)}
 </section>;
}



