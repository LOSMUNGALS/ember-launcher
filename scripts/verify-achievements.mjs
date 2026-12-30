// Drives the achievement system end to end: Steam's local stats files change, the
// overlay shows each unlock in turn, and store pages list games nobody here owns.
// Parts are independent and can run at the same time: unlocks, store, previews (default: all).
// Uses a throwaway Steam folder; needs a connection for Steam's public list.
import {electron} from './authenticated-electron.mjs';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);require('tsx/cjs');
const {writeSchema,writeStats}=require('../tests/steam-stats-fixture.ts');
const parts=process.argv.slice(2),wants=part=>!parts.length||parts.includes(part);
const out=path.resolve('artifacts/achievements');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const root=await mkdtemp(path.resolve('.test-data/achievements-')),steam=path.join(root,'Steam'),APP='2379780',ACCOUNT='1234';
const list=(await (await fetch(`https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid=${APP}&language=english`)).json()).response.achievements;
assert.ok(list.length<=32,'Fixture game must fit one stat');
await mkdir(path.join(steam,'steamapps'),{recursive:true});await mkdir(path.join(steam,'config'),{recursive:true});
await writeFile(path.join(steam,'config','loginusers.vdf'),`"users"\n{\n"${76561197960265728n+BigInt(ACCOUNT)}"\n{\n"AccountName" "fixture"\n"MostRecent" "1"\n}\n}\n`);
await writeSchema(steam,APP,list.map(a=>a.internal_name));
const now=Math.floor(Date.now()/1000),old=Object.fromEntries(list.slice(0,-3).map((_,i)=>[i,now-864000+i*3600]));
await writeStats(steam,ACCOUNT,APP,old);
await writeFile(path.join(root,'library.json'),JSON.stringify({version:1,steamRoots:[steam],settings:{wine:'',prefix:'',graphics:'default'},games:[{id:'steam-'+APP,steamId:APP,name:'Balatro',executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date().toISOString(),installed:false,saved:true}]}));
await writeFile(path.join(root,'ember2.json'),JSON.stringify({preferences:{region:'US',concurrency:2,minimumPositive:70,minimumReviews:10,catalogUrl:'',achievementSound:process.env.EMBER_TEST_SOUND==='1'},sources:[],downloads:[],catalog:{},rankings:{ids:[],nextRefresh:Date.now()+3600000,region:'US',source:'Fixture'},ownership:{ids:[]},visits:0}));
const env={...process.env,EMBER_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({args:['.'],env}),failures=[];
try{
 const page=await app.firstWindow();page.on('pageerror',e=>failures.push(e.message));await page.locator('.v2-app').waitFor();
 if(wants('unlocks')){
 await page.locator('nav').getByTitle('Achievements',{exact:true}).click();
 await page.getByRole('button',{name:/Balatro/}).first().waitFor();
 await page.waitForTimeout(4000);assert.equal(app.windows().length,1,'Existing unlocks must not pop up');
 await page.screenshot({path:path.join(out,'page.png')});
 // The page may hide while the game runs; pop-ups must still work.
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.minimize();w.focusProbe=0;w.on('focus',()=>w.focusProbe++);});
 const opened=app.waitForEvent('window',{timeout:15000}),n=list.length,at=Math.floor(Date.now()/1000)+1;
 await writeStats(steam,ACCOUNT,APP,{...old,[n-3]:at,[n-2]:at+1,[n-1]:at+2});
 const overlay=await opened;overlay.on('pageerror',e=>failures.push('overlay: '+e.message));
 const traits=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.getTitle()==='Ember achievement');return w&&{top:w.isAlwaysOnTop(),focused:w.isFocused(),focusable:w.isFocusable(),count:BrowserWindow.getAllWindows().length};});
 assert.deepEqual(traits,{top:true,focused:false,focusable:false,count:2});
 const seen=[],started=Date.now();let shots=0;
 while(!overlay.isClosed()&&Date.now()-started<60000){
  const state=await overlay.evaluate(()=>({hidden:document.getElementById('stage').hidden,kind:document.getElementById('stage').dataset.kind,text:document.getElementById('title').textContent,toasts:document.querySelectorAll('#toast').length,description:document.getElementById('description').textContent,name:+getComputedStyle(document.getElementById('names')).opacity,detail:+getComputedStyle(document.getElementById('description')).opacity,width:document.getElementById('capsule').offsetWidth})).catch(()=>null);
  if(!state)break;assert.equal(state.toasts,1);
  if(!state.hidden){
   const key=state.kind+':'+state.text;if(seen.at(-1)?.key!==key){seen.push({key,at:Date.now()});shots=0;}
   // The name comes first and fades out completely before the description fades in.
   const entry=seen.at(-1);entry.description=state.description;entry.widths=(entry.widths||new Set()).add(state.width);
   assert.ok(state.name===0||state.detail===0,'The name and description must not overlap');
   if(!entry.named&&state.name===1&&Date.now()-entry.at>1500)entry.named=Date.now();
   if(state.detail===1)entry.described??=Date.now();
   const age=Date.now()-seen.at(-1).at,marks=state.kind==='everflame'?[500,1000,1500,2100,2700,3600,6000]:[150,450,800,1800,3900,5200];
   if(shots<marks.length&&age>=marks[shots]){const file=path.join(out,`popup-${seen.length}-${marks[shots]}.png`);shots++;await overlay.screenshot({path:file,omitBackground:true}).catch(()=>{});}
  }
  await new Promise(r=>setTimeout(r,25));
 }
 const names=list.slice(-3).map(a=>'achievement:'+a.localized_name);
 assert.deepEqual(seen.map(s=>s.key),[...names,'everflame:Balatro']);
 for(const [i,entry] of seen.entries()){
  assert.equal(entry.widths.size,1,'The pop-up must keep its size');
  if(entry.key.startsWith('everflame'))assert.ok(!entry.described&&!entry.description);
  else{assert.equal(entry.description,list.at(i-3).localized_desc);assert.ok(entry.named&&entry.described>entry.named,'The description follows the name');}
 }
 await page.waitForTimeout(500);assert.equal(app.windows().length,1,'The overlay closes when the queue is empty');
 console.log('PASS: three simultaneous unlocks and the Everflame appeared one at a time, in order, name then description, without taking focus:',seen.map(s=>s.key).join(' → '));
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].restore());
 await page.getByRole('button',{name:/Balatro/}).filter({hasText:'Everflame'}).first().click();
 await page.getByText('Earned',{exact:false}).first().waitFor();await page.waitForTimeout(1500);await page.screenshot({path:path.join(out,'game.png')});
 }
 if(wants('store')){
 // A game that is neither owned nor installed, found through the store.
 await page.locator('nav').getByTitle('All Games',{exact:true}).click();await page.getByLabel('Search games',{exact:true}).fill('Rust');
 await page.locator('.card-open').filter({has:page.locator('strong',{hasText:/^Rust$/})}).first().click({timeout:60000});
 await page.locator('.achievement-list').waitFor({timeout:30000});await page.getByLabel('Show achievements',{exact:true}).selectOption('secret');
 assert.equal(await page.locator('.achievement-text > strong').first().innerText(),'Secret achievement');
 const hidden=await page.locator('.achievement-list').innerText();assert.doesNotMatch(hidden,/Glutton/);
 await page.locator('.achievement-list').scrollIntoViewIfNeeded();await page.waitForTimeout(800);
 const clear=await page.evaluate(()=>{const m=document.querySelector('.detail-main').getBoundingClientRect(),s=document.querySelector('.detail-side').getBoundingClientRect(),l=document.querySelector('.achievement-list').getBoundingClientRect();return l.right<=s.left&&m.right<=s.left;});assert.ok(clear,'Achievements must not run under the info panel');
 await page.screenshot({path:path.join(out,'store-secrets.png')});
 const count=await page.getByRole('button',{name:'Reveal',exact:true}).count();await page.getByRole('button',{name:'Reveal',exact:true}).first().click();
 assert.equal(await page.getByRole('button',{name:'Reveal',exact:true}).count(),count-1);
 await page.getByRole('button',{name:/^Reveal \d+ secrets$/}).click();assert.match(await page.locator('.achievement-list').innerText(),/Glutton/);
 await page.waitForTimeout(800);await page.screenshot({path:path.join(out,'store-revealed.png')});
 console.log('PASS: an unowned game lists its achievements; secrets stay hidden until revealed one at a time or together.');
 }
 if(wants('previews')){
 await page.locator('nav').getByTitle('Settings',{exact:true}).click();await page.getByRole('tab',{name:'Achievements',exact:true}).click();
 for(const kind of ['Easy','Medium','Hard','Very hard','Brutal','Everflame']){
  const opening=app.waitForEvent('window');await page.locator('.preview-row').getByRole('button',{name:kind,exact:true}).click();const preview=await opening;await preview.waitForFunction(()=>typeof compose==='function');
  if(kind==='Easy'){
   // Render every sound offline: each must be audible, unclipped and unlike the others.
   const sounds=await preview.evaluate(async()=>{const result={};for(const type of ['easy','medium','hard','veryhard','brutal','unrated','everflame']){const ctx=new OfflineAudioContext(1,44100*8,44100);compose(ctx,type,0);const data=(await ctx.startRendering()).getChannelData(0);let peak=0,end=0;const shape=[];for(let i=0;i<data.length;i++){const v=Math.abs(data[i]);if(v>peak)peak=v;if(v>.004)end=i;}for(let s=0;s<16;s++){let sum=0;for(let i=s*5000;i<(s+1)*5000;i++)sum+=data[i]**2;shape.push(Math.round(Math.sqrt(sum/5000)*1000));}result[type]={peak:+peak.toFixed(2),seconds:+(end/44100).toFixed(1),shape:shape.join()};}return result;});
   console.log('Sounds:',Object.entries(sounds).map(([k,v])=>`${k} ${v.seconds}s peak ${v.peak}`).join(' | '));
   for(const [type,s] of Object.entries(sounds))assert.ok(s.peak>.08&&s.peak<=1&&s.seconds>.4,type+' must be audible and unclipped: '+JSON.stringify(s));
   assert.equal(new Set(Object.values(sounds).map(s=>s.shape)).size,7);
  }
  await preview.waitForTimeout(kind==='Everflame'?1750:1500);await preview.screenshot({path:path.join(out,`preview-${kind.toLowerCase().replace(' ','-')}.png`),omitBackground:true});
  if(kind==='Everflame'){await preview.waitForTimeout(2600);await preview.screenshot({path:path.join(out,'preview-everflame-open.png'),omitBackground:true});}
  await preview.waitForEvent('close',{timeout:30000});
 }
 await page.getByLabel('Show achievement pop-ups').uncheck();await page.waitForFunction(async()=>(await window.ember2.call('achievementSettings')).popups===false);
 console.log('PASS: pop-ups can be previewed and turned off.');
 }
 assert.deepEqual(failures,[]);
}finally{await app.close();}
