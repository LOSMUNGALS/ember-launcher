import {randomBytes} from 'node:crypto';
// Live state that never needs to survive a restart: who is online, what they are
// playing, and events waiting to be picked up. Clients keep one request open and
// get answered the moment something happens, so nobody has to poll the database.
const KEEP=100,ONLINE_MS=50000;
export class SocialHub {
 constructor({now=()=>Date.now(),holdMs=25000}={}){this.now=now;this.holdMs=holdMs;this.boot=randomBytes(8).toString('hex');this.users=new Map();this.presence=new Map();this.rates=new Map();this.closed=false;}
 entry(id){let e=this.users.get(id);if(!e)this.users.set(id,e={seq:0,events:[],waiting:new Set()});return e;}
 notify(id,event){
  const e=this.entry(Number(id));e.events.push({...event,seq:++e.seq});if(e.events.length>KEEP)e.events.shift();
  for(const wake of [...e.waiting])wake();
 }
 /** Resolves with new events, or with none after the hold time. */
 async wait(id,cursor,signal){
  const e=this.entry(id),known=cursor?.boot===this.boot&&Number.isSafeInteger(cursor.seq)&&cursor.seq<=e.seq&&(e.seq===cursor.seq||e.events[0]?.seq<=cursor.seq+1);
  const answer=()=>({boot:this.boot,seq:e.seq,events:e.events.filter(x=>x.seq>cursor.seq)});
  // A restarted server or a long gap: the client reloads instead of missing something.
  if(!known)return {boot:this.boot,seq:e.seq,events:[],reset:true};
  if(e.seq>cursor.seq||this.closed)return answer();
  await new Promise(resolve=>{
   const done=()=>{clearTimeout(timer);e.waiting.delete(done);signal?.removeEventListener('abort',done);resolve();};
   const timer=setTimeout(done,this.holdMs);e.waiting.add(done);signal?.addEventListener('abort',done,{once:true});
  });
  return answer();
 }
 /** Records a heartbeat and says whether friends should hear about a change. */
 beat(id,{game=null,away=false}={},device=''){
  return this.changes(id,()=>{
   let devices=this.presence.get(id);if(!devices)this.presence.set(id,devices=new Map());
   devices.delete(device);devices.set(device,{game,away,at:this.now()});if(devices.size>5)devices.delete(devices.keys().next().value);
  });
 }
 changes(id,update){const before=JSON.stringify(this.see(id));update();return JSON.stringify(this.see(id))!==before;}
 /** What friends see: the computer with a game wins, then any that is in use. */
 see(id){
  const active=[...(this.presence.get(Number(id))?.values()||[])].filter(p=>this.now()-p.at<ONLINE_MS);if(!active.length)return null;
  const p=active.find(p=>p.game)||active.find(p=>!p.away)||active[0];return {game:p.game,away:p.away};
 }
 leave(id,device=''){return this.changes(id,()=>{const devices=this.presence.get(id);devices?.delete(device);if(!devices?.size)this.presence.delete(id);});}
 /** Users with a computer that went quiet since the last sweep. */
 expired(){const gone=[];for(const [id,devices] of this.presence){let quiet=false;for(const [device,p] of devices)if(this.now()-p.at>=ONLINE_MS){devices.delete(device);quiet=true;}if(!devices.size)this.presence.delete(id);if(quiet)gone.push(id);}return gone;}
 allow(key,limit,windowMs){
  const now=this.now();if(this.rates.size>20000)for(const [k,v] of this.rates)if(v.until<now)this.rates.delete(k);
  const r=this.rates.get(key);if(!r||r.until<now){this.rates.set(key,{count:1,until:now+windowMs});return true;}
  return ++r.count<=limit;
 }
 close(){this.closed=true;for(const e of this.users.values())for(const wake of [...e.waiting])wake();}
}
