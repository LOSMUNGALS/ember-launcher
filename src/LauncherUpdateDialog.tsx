import React,{useEffect,useRef,useState} from 'react';
import { Icon } from "./icons";
import type {LauncherUpdateState} from './launcher-update-types';
import {RichText} from './RichText';
export function LauncherUpdateDialog({state,onClose}:{state:LauncherUpdateState;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[error,setError]=useState(''),[submitting,setSubmitting]=useState(false);
 useEffect(()=>{dialog.current?.showModal();},[]);
 const busy=submitting||['downloading','downloaded','installing'].includes(state.phase);
 return <dialog ref={dialog} className="launcher-update-dialog" aria-label="Ember launcher update" onCancel={e=>{if(busy)e.preventDefault();else onClose();}}>
  <header><h2>{state.release?.title||'Ember '+(state.release?.version||'update')}</h2><button type="button" aria-label="Close launcher update" disabled={busy} onClick={onClose}><Icon name="x" size={18} /></button></header>
  <p>Version number: <strong>{state.release?.version||state.currentVersion}</strong></p>
  <div className="launcher-release-notes"><RichText text={state.release?.notes||'No release notes were published for this version.'}/></div>
  <p>{state.testOnly?'Local test only: Ember will pause game downloads, save their progress, and refresh its window. No installer runs and the version stays the same.':'Ember will pause game downloads, download and verify this update, then close, install it, and reopen automatically. Your library and download records are kept.'}</p>
  <p className="muted">Paused downloads resume after Ember reopens.</p>
  {!state.supported&&!state.testOnly&&<p>{state.reason}</p>}
  {(state.error||error)&&<p role="alert">{state.error||error}</p>}
  {busy&&<div role="status"><p>{state.testOnly?'Refreshing Ember…':state.phase==='installing'?'Installing update and restarting Ember…':'Preparing launcher update…'}</p><progress max={100} value={state.phase==='downloading'?state.percent:undefined}/>{state.phase==='downloading'&&<span> {Math.round(state.percent||0)}%</span>}</div>}
  <button className="primary" disabled={busy||(!state.supported&&!state.testOnly)||!state.release} onClick={async()=>{setSubmitting(true);setError('');try{await window.ember2.call('installLauncherUpdate');}catch(e){setError(String(e));}finally{setSubmitting(false);}}}>{busy?(state.testOnly?'Refreshing Ember…':'Updating Ember…'):'Update Ember'}</button>
 </dialog>;
}
