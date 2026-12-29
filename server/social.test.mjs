import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createClient} from '@libsql/client';
import {Accounts} from './service.mjs';
import {remoteAccounts} from './remote.mjs';
import {SocialHub} from './social-hub.mjs';
import {riskyFile,validInvite,validStats} from './social.mjs';
import {startService} from './index.mjs';
const PASSWORD='Fixture-only-password-2026';
const png=(size=0)=>'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d','hex'),Buffer.alloc(size)]).toString('base64');
const b64=text=>Buffer.from(text).toString('base64');
async function world(kind){
 const clock={now:1_800_000_000_000},now=()=>clock.now,dir=await mkdtemp(path.join(os.tmpdir(),'ember-social-'));
 const accounts=kind==='local'?new Accounts(path.join(dir,'a.sqlite'),'admin@example.com',now):await remoteAccounts({client:createClient({url:'file:'+path.join(dir,'b.sqlite').replaceAll('\\','/')}),adminEmail:'admin@example.com',now});
 await accounts.bootstrap(PASSWORD);const admin=(await accounts.login({identifier:'admin@example.com',password:PASSWORD})).token,hub=new SocialHub({now,holdMs:60}),people={};
 for(const name of ['ana','ben','cid']){await accounts.register({email:name+'@example.com',username:name,password:PASSWORD});const row=(await accounts.requests(admin)).find(u=>u.username===name);await accounts.decide(admin,row.id,'approved');const {token}=await accounts.login({identifier:name,password:PASSWORD});people[name]={id:Number(row.id),token,do:(action,p={})=>(async()=>accounts.social(token,action,p,hub))()};}
 return {...people,accounts,admin,hub,clock,close:()=>accounts.close()};
}
const refuses=(promise,status,pattern=/./)=>assert.rejects(promise,e=>e.status===status&&pattern.test(e.message));
for(const kind of ['local','hosted']){
 const run=(name,body)=>test(`${kind}: ${name}`,async()=>{const w=await world(kind);try{await body(w);}finally{await w.close();}});
 run('people are listed without private details; requests stay pending until accepted',async({ana,ben,hub})=>{
  const {users}=await ana.do('users');assert.deepEqual(users.map(u=>u.name),['ana','ben','cid','LOSMUNGALS']);assert.equal(users[0].relation,'self');
  assert.ok(!/example\.com|password|email/i.test(JSON.stringify([users,await ana.do('profile',{id:ben.id})])));
  assert.deepEqual((await ana.do('users',{query:'BE'})).users.map(u=>u.name),['ben']);assert.deepEqual((await ana.do('users',{query:'%'})).users,[]);
  assert.equal((await ana.do('request',{id:ben.id})).relation,'outgoing');assert.equal((await ana.do('request',{id:ben.id})).relation,'outgoing');
  assert.equal((await ben.do('friends')).incoming[0].name,'ana');assert.equal((await ana.do('friends')).outgoing[0].name,'ben');assert.equal((await ana.do('friends')).friends.length,0);
  await refuses(ana.do('accept',{id:ben.id}),404);assert.equal((await ben.do('accept',{id:ana.id})).relation,'friend');
  assert.equal((await ana.do('friends')).friends[0].name,'ben');assert.equal((await ana.do('profile',{id:ben.id})).friends,1);
  assert.deepEqual(hub.entry(ben.id).events.map(e=>e.type),['request','friends']);await refuses(ana.do('request',{id:ana.id}),400);
  await ana.do('remove',{id:ben.id});assert.equal((await ben.do('friends')).friends.length,0);
 });
 run('requesting each other makes a friendship, and blocking hides both sides',async({ana,ben,cid})=>{
  await ana.do('request',{id:ben.id});assert.equal((await ben.do('request',{id:ana.id})).relation,'friend');
  await ana.do('send',{id:ben.id,text:'hi'});await ana.do('block',{id:ben.id});
  await refuses(ben.do('profile',{id:ana.id}),404);await refuses(ben.do('request',{id:ana.id}),404);await refuses(ben.do('send',{id:ana.id,text:'hey'}),403);await refuses(ben.do('messages',{id:ana.id}),403);
  assert.ok(!(await ben.do('users')).users.some(u=>u.name==='ana'));assert.equal((await ana.do('friends')).blocked[0].name,'ben');assert.equal((await ben.do('friends')).blocked.length,0);
  await ana.do('unblock',{id:ben.id});assert.equal((await ben.do('profile',{id:ana.id})).relation,'none');assert.ok(cid);
 });
 run('profiles save, validate and respect who may see games',async({ana,ben,cid})=>{
  await ana.do('stats',{games:[{name:'Early',minutes:9}],days:{'2026-11-30':20,'2026-12-01':30}});assert.equal((await cid.do('profile',{id:ana.id})).gamesHidden,true,'Nothing is shown before a choice is made');
  await ana.do('stats',{games:[{appId:'620',name:'Portal 2',minutes:900,last:1700000000,total:51,unlocked:51,everflame:1700000000},{name:'Local',minutes:5},{appId:'620',name:'Again',minutes:1},{name:''}],days:{'2026-12-01':90,'2026-12-02':9999,nope:5,'2026-12-03':-1}});
  const save=extra=>ana.do('saveProfile',{bio:'Hello',accent:'#FF7B3A',visibility:'friends',sections:[{kind:'games',title:'Favorites',games:[{appId:'620',name:'Portal 2'}]},{kind:'text',title:'Genre',text:'Puzzle'}],...extra});await save();
  const mine=await ana.do('profile');assert.equal(mine.games.length,2);assert.deepEqual(mine.days,{'2026-11-30':20,'2026-12-01':90,'2026-12-02':1440});assert.equal(mine.accent,'#ff7b3a');assert.equal(mine.sections[0].games[0].appId,'620');
  const seen=await cid.do('profile',{id:ana.id});assert.equal(seen.gamesHidden,true);assert.deepEqual(seen.games,[]);assert.deepEqual(seen.days,{});assert.equal(seen.bio,'Hello');assert.equal(seen.presence,null);
  await ana.do('request',{id:ben.id});await ben.do('accept',{id:ana.id});assert.equal((await ben.do('profile',{id:ana.id})).games.length,2);
  await save({visibility:'private'});assert.equal((await ben.do('profile',{id:ana.id})).gamesHidden,true);
  await refuses(save({accent:'red;}'}),400);await refuses(save({bio:'x'.repeat(301)}),400);await refuses(save({visibility:'all'}),400);await refuses(save({sections:Array(9).fill({kind:'text',title:'A',text:''})}),400);
  const {version}=await ana.do('setImage',{kind:'avatar',data:png()});assert.equal((await cid.do('image',{id:ana.id,kind:'avatar'})).data,png());assert.equal((await cid.do('profile',{id:ana.id})).avatar,version);
  await refuses(ana.do('setImage',{kind:'avatar',data:'data:image/svg+xml;base64,'+b64('<svg/>')}),400);await refuses(ana.do('setImage',{kind:'avatar',data:png(500*1024)}),400);
  await ana.do('setImage',{kind:'avatar',data:null});assert.equal((await cid.do('image',{id:ana.id,kind:'avatar'})).data,null);
 });
 run('only friends chat; unread counts, history, files, voice and deletion work',async({ana,ben,cid,hub,clock})=>{
  await refuses(ana.do('send',{id:ben.id,text:'hi'}),403);await ana.do('request',{id:ben.id});await ben.do('accept',{id:ana.id});
  for(let i=0;i<35;i++)await ana.do('send',{id:ben.id,text:'message '+i});
  for(let i=0;i<5;i++)await ana.do('typing',{id:ben.id});await assert.rejects((async()=>{for(let i=0;i<10;i++)await ana.do('send',{id:ben.id,text:' '});})());clock.now+=61000;await ben.do('send',{id:ana.id,text:'😀 <b>'});
  assert.equal((await ben.do('friends')).friends[0].unread,35);assert.equal((await ana.do('friends')).friends[0].unread,1);
  const {message:file}=await ana.do('send',{id:ben.id,kind:'file',file:{name:'../no\u202etes.txt',data:b64('hello')}});assert.equal(file.meta.name,'.._no_tes.txt');assert.equal(file.meta.image,undefined);
  const {message:voice}=await ben.do('send',{id:ana.id,kind:'voice',file:{name:'voice.webm',data:Buffer.from('1a45dfa3aabb','hex').toString('base64'),seconds:900}});assert.equal(voice.meta.seconds,120);
  assert.equal((await ben.do('file',{id:file.id})).data,b64('hello'));await refuses(cid.do('file',{id:file.id}),404);await refuses(cid.do('messages',{id:ana.id}),403);
  for(const name of ['game.exe','run.BAT ','a.png.scr','x.lnk.'])await refuses(ana.do('send',{id:ben.id,kind:'file',file:{name,data:b64('x')}}),400,/Programs/);
  await refuses(ana.do('send',{id:ben.id,kind:'voice',file:{name:'v.webm',data:b64('nope')}}),400);await refuses(ana.do('send',{id:ben.id,text:'  '}),400);await refuses(ana.do('send',{id:ben.id,text:'x'.repeat(4001)}),400);
  const page=await ben.do('messages',{id:ana.id});assert.equal(page.more,false);assert.equal(page.messages.length,38);assert.equal(page.messages[35].body,'😀 <b>');
  await ben.do('read',{id:ana.id,last:page.messages.at(-1).id});await ben.do('read',{id:ana.id,last:1});assert.equal((await ben.do('friends')).friends[0].unread,0);
  await refuses(ben.do('deleteMessage',{id:file.id}),404);await ana.do('deleteMessage',{id:file.id});await refuses(ben.do('file',{id:file.id}),404);assert.ok(hub.entry(ben.id).events.some(e=>e.type==='deleted'));
  await ana.do('remove',{id:ben.id});await refuses(ben.do('file',{id:voice.id}),403);
 });
 run('one invite per friend every 60 seconds, carrying only safe join details',async({ana,ben,cid,clock})=>{
  for(const friend of [ben,cid]){await ana.do('request',{id:friend.id});await friend.do('accept',{id:ana.id});}
  const invite={name:'Lethal Company',appId:'1966720',lobby:'109775241234567890',host:'76561198000000000',url:'steam://uninstall/1'},send=to=>ana.do('send',{id:to.id,kind:'invite',invite});
  const {message}=await send(ben);assert.deepEqual(message.meta,{name:'Lethal Company',appId:'1966720',lobby:'109775241234567890',host:'76561198000000000'});
  await refuses(send(ben),429,/again in 60 seconds/);await send(cid);clock.now+=59000;await refuses(send(ben),429,/1 seconds/);clock.now+=1000;await send(ben);
  await refuses(ana.do('send',{id:ben.id,kind:'invite',invite:{name:'No id'}}),400);
 });
 run('revoked accounts disappear and lose access at once',async({ana,ben,accounts,admin})=>{
  await ana.do('request',{id:ben.id});await ben.do('accept',{id:ana.id});await accounts.decide(admin,ben.id,'revoked');
  await refuses(ben.do('friends'),401);assert.equal((await ana.do('friends')).friends.length,0);await refuses(ana.do('profile',{id:ben.id}),404);
 });
}
test('join details and statistics are rebuilt from known fields',()=>{
 assert.deepEqual(validInvite({name:'G',appId:'10',lobby:'1; rm',host:'76561198000000000',server:'1.2.3.4:27015'}),{name:'G',appId:'10',server:'1.2.3.4:27015'});
 assert.deepEqual(validInvite({name:'G',appId:'10',server:'evil.com:1/x'}),{name:'G',appId:'10'});
 assert.deepEqual(validStats([{name:'A',minutes:-5,total:10,unlocked:99}]),[{name:'A',minutes:0,total:10,unlocked:10}]);
 assert.ok(!riskyFile('photo.png')&&!riskyFile('exe notes.txt')&&!riskyFile('mod.zip')&&riskyFile('a.exe...'));
});
test('waiting clients wake on events, reload after gaps, and go offline when quiet',async()=>{
 const clock={now:1000},hub=new SocialHub({now:()=>clock.now,holdMs:4000}),first=await hub.wait(1,undefined);assert.equal(first.reset,true);
 const waiting=hub.wait(1,first),started=Date.now();hub.notify(1,{type:'a'});const got=await waiting;assert.deepEqual(got.events.map(e=>e.type),['a']);assert.ok(Date.now()-started<500);
 for(let i=0;i<150;i++)hub.notify(1,{type:'x'});assert.equal((await hub.wait(1,got)).reset,true);assert.equal((await hub.wait(1,{boot:'old',seq:1})).reset,true);
 assert.equal(hub.beat(1,{game:{name:'G'}}),true);assert.equal(hub.beat(1,{game:{name:'G'}}),false);assert.equal(hub.beat(1,{game:null}),true);
 clock.now+=60000;assert.equal(hub.see(1),null);assert.deepEqual(hub.expired(),[1]);assert.deepEqual(hub.expired(),[]);
 // The same account on two computers: friends see the game, without flickering.
 assert.equal(hub.beat(3,{game:{name:'G'}},'pc'),true);for(let i=0;i<3;i++){assert.equal(hub.beat(3,{game:null,away:true},'laptop'),false);assert.equal(hub.beat(3,{game:{name:'G'}},'pc'),false);}
 assert.equal(hub.leave(3,'laptop'),false);assert.equal(hub.see(3).game.name,'G');assert.equal(hub.leave(3,'pc'),true);assert.equal(hub.see(3),null);
 const last=await hub.wait(2,undefined),held=hub.wait(2,last);hub.close();await held;
});
test('over HTTP: live messages, presence for friends only, and clean shutdown',async()=>{
 const service=await startService({directory:await mkdtemp(path.join(os.tmpdir(),'ember-social-http-')),port:0,adminEmail:'admin@example.com'});
 const call=async(token,action,body={})=>{const r=await fetch(service.url+'/api/social/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 try{
  await service.accounts.bootstrap(PASSWORD);const admin=(await service.accounts.login({identifier:'admin@example.com',password:PASSWORD})).token;await service.accounts.register({email:'a@example.com',username:'ana',password:PASSWORD});
  const ana=(await service.accounts.requests(admin)).find(u=>u.username==='ana').id;await service.accounts.decide(admin,ana,'approved');const token=(await service.accounts.login({identifier:'ana',password:PASSWORD})).token,boss=(await call(token,'users',{query:'LOSM'})).users[0].id;
  assert.equal((await call('bad','users')).status,401);assert.equal((await call(token,'nope')).status,404);
  let cursor=await call(token,'poll',{game:{appId:'620',name:'Portal 2'}});assert.equal(cursor.reset,true);assert.equal((await call(admin,'profile',{id:ana})).presence,null);
  await call(admin,'request',{id:ana});await call(token,'accept',{id:boss});assert.equal((await call(admin,'friends')).friends[0].presence.game.name,'Portal 2');
  cursor=await call(token,'poll',{cursor,game:null});const held=call(token,'poll',{cursor,game:null}),at=Date.now();await new Promise(r=>setTimeout(r,60));await call(admin,'send',{id:ana,text:'live'});
  const live=await held;assert.equal(live.events[0].message.body,'live');assert.ok(Date.now()-at<2000);
  await call(token,'poll',{leave:true});assert.equal((await call(admin,'friends')).friends[0].presence,null);
  const open=call(token,'poll',{cursor:live}).catch(()=>{});await new Promise(r=>setTimeout(r,50));void open;
 }finally{const at=Date.now();await service.close();assert.ok(Date.now()-at<3000,'Waiting clients must not block shutdown');}
});
