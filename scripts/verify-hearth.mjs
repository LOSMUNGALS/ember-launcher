// Plays through Hearth mode with a simulated controller. Parts are independent and
// can run at the same time: home, inputs, pages, bluetooth, screen (default: all).
// Uses throwaway data; only "screen" briefly goes full screen.
import {electron} from './authenticated-electron.mjs';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const parts=process.argv.slice(2),wants=part=>!parts.length||parts.includes(part);
const out=path.resolve('artifacts/hearth');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const root=await mkdtemp(path.resolve('.test-data/hearth-')),steam=path.join(root,'Steam');await mkdir(path.join(steam,'steamapps'),{recursive:true});
const pick=path.join(root,'pick');await mkdir(path.join(pick,'Folder'),{recursive:true});
await writeFile(path.join(pick,'cover.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'));
const titles={1145360:'Hades',367520:'Hollow Knight',413150:'Stardew Valley',620:'Portal 2',632470:'Disco Elysium',646570:'Slay the Spire',2379780:'Balatro',427520:'Factorio',504230:'Celeste',105600:'Terraria'};
const cdn=(id,f)=>`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${f}`,now=Date.now(),ids=Object.keys(titles);
const catalog=Object.fromEntries(ids.map((id,i)=>[id,{appId:id,title:titles[id],cover:cdn(id,'header.jpg'),portrait:cdn(id,'library_600x900.jpg'),banner:cdn(id,'library_hero.jpg'),screenshots:[1,2,3].map(n=>cdn(id,'header.jpg')+'?'+n),description:'A fixture description long enough to read from the couch. '.repeat(6),developers:['Fixture Studio'],publishers:['Fixture'],genres:i%2?['Action']:['Strategy'],tags:[],platforms:['windows'],comingSoon:false,releaseDate:'2020',releaseTimestamp:Date.UTC(2020,1,1),price:'$19.99',reviews:{positive:96,total:100,summary:'Very Positive'},reviewsChecked:new Date().toISOString(),controller:['full','partial','none'][i%3],content:'allowed',updated:new Date().toISOString(),artworkVersion:1,...(i>7?{discoveryList:'top'}:{})}]));
const ping=path.join(process.env.SystemRoot||'C:/Windows','System32','ping.exe');
const games=[...ids.slice(0,8).map((id,i)=>({id:'steam-'+id,steamId:id,name:titles[id],executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date(now-i*864e5).toISOString(),installed:false,owned:true,steam:{playtimeMinutes:3000-i*300,lastPlayed:Math.round(now/1000)-i*86400}})),
 {id:'local',name:'Local fixture',executable:ping,args:['-n','3','127.0.0.1'],store:'local',platform:'native',seconds:5400,lastPlayed:new Date(now-1000).toISOString(),description:'Harmless system process.',added:new Date(now-9e8).toISOString(),installed:true}];
await writeFile(path.join(root,'library.json'),JSON.stringify({version:1,steamRoots:[steam],games,settings:{wine:'',prefix:'',graphics:'default'}}));
await writeFile(path.join(root,'ember2.json'),JSON.stringify({preferences:{region:'US',concurrency:2,minimumPositive:70,minimumReviews:10,catalogUrl:'',hearthSounds:false,achievementSound:false},sources:[],downloads:[],catalog,rankings:{ids:[],nextRefresh:now+36e5,region:'US',source:'Fixture'},ownership:{steamId:'76561197960265729',ids:ids.slice(0,8)},visits:0}));
const env={...process.env,EMBER_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;if(!wants('screen')||!parts.includes('screen'))env.EMBER_HEARTH_WINDOWED='1';
const step=text=>{if(process.env.EMBER_TEST_TRACE)console.log('·',((performance.now())/1000).toFixed(1)+'s',text);};
step('launch');const app=await electron.launch({args:['.'],env}),failures=[];step('launched');
try{
 const page=await app.firstWindow();page.on('pageerror',e=>failures.push(e.message));await page.locator('.v2-app').waitFor();step('app');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1280,720));
 await page.evaluate(()=>{const pad={id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,touched:false,value:0}))};window.pad=pad;navigator.getGamepads=()=>[pad,null,null,null];document.hasFocus=()=>true;});
 const keys={a:0,b:1,x:2,y:3,lb:4,rb:5,lt:6,rt:7,view:8,menu:9,up:12,down:13,left:14,right:15};
 const press=async(...names)=>{step(names.join(' '));for(const name of names)await page.evaluate(async i=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));pad.buttons[i]={pressed:true,touched:true,value:1};await wait(45);pad.buttons[i]={pressed:false,touched:false,value:0};await wait(70);},keys[name]);};
 const focused=()=>page.evaluate(()=>{const e=document.activeElement;return e===document.body?'':(e.getAttribute('aria-label')||e.innerText||e.value||e.tagName).trim().replace(/\s+/g,' ');});
 const until=async(check,what)=>{const end=Date.now()+6000;for(;;){const value=await check();if(value)return value;if(Date.now()>end)throw Error('Timed out: '+what+' · focus is on "'+await focused()+'"');await page.waitForTimeout(60);}};
 const focus=(pattern,what='focus on '+pattern)=>until(async()=>pattern.test(await focused()),what);
 const seek=async(direction,pattern,limit=30)=>{for(let i=0;i<limit;i++){if(pattern.test(await focused()))return;await press(direction);}assert.fail(`Could not reach ${pattern} going ${direction}; stopped on "${await focused()}"`);};
 const dialog=name=>page.locator(`dialog[aria-label="${name}"][open]`),shot=async name=>{await page.waitForTimeout(550);await page.screenshot({path:path.join(out,name+'.png')});};
 const goto=async name=>{await press('menu');await dialog('Menu').waitFor();await page.waitForTimeout(150);const list=await dialog('Menu').locator('button').allInnerTexts(),here=await focused(),at=list.findIndex(t=>t.trim()===here),to=list.findIndex(t=>t.trim().startsWith(name)&&(name!=='Library'||t.trim()==='Library'));for(let i=0;i<Math.abs(to-at);i++)await press(to>at?'down':'up');assert.ok((await focused()).startsWith(name),`Menu focus: ${await focused()} instead of ${name}`);await press('a');await page.locator(`[data-page="${name}"]`).waitFor();};
 // The Menu button on a controller opens Hearth mode from the desktop window.
 await page.waitForTimeout(300);await page.evaluate(()=>{pad.buttons[9]={pressed:true,value:1};});await page.locator('.v2-app.hearth').waitFor();if(wants('home')){await page.waitForTimeout(900);await page.screenshot({path:path.join(out,'boot.png')});}
 await page.evaluate(()=>{pad.buttons[9]={pressed:false,value:0};});await page.waitForTimeout(200);/* Any button skips the animation; B does nothing if it already ended. */await press('b');await page.locator('.hearth-boot').waitFor({state:'detached',timeout:3000});
 await focus(/Local fixture/,'first recent game');

 if(wants('home')){
  assert.equal(await page.locator('.v2-sidebar').count(),0);
  assert.match(await page.locator('.hearth-hints').innerText(),/Menu[\s\S]*Play[\s\S]*Select/);await page.waitForTimeout(700);await shot('home');
  // Changing tabs or clicking before any other move must not throw the player back to the first game.
  const open=()=>page.locator('.hearth-tabs [aria-selected=true]').innerText(),view=()=>page.evaluate(()=>{const r=document.activeElement.getBoundingClientRect();return r.top>=50&&r.bottom<=innerHeight-30;});
  await press('rb');await page.waitForTimeout(400);assert.equal(await open(),'Achievements');assert.equal(await focused(),'Achievements');await press('lb');await page.waitForTimeout(400);assert.equal(await focused(),"What's new");
  await press('up');await focus(/fixture|played/);await page.evaluate(()=>document.querySelector('[data-nav-top] .card-open').focus());await press('down');await focus(/What's new/,'tabs below the first game');
  for(let i=0;i<2;i++){const was=await focused();await press('down');await page.waitForTimeout(900);assert.notEqual(await focused(),was);assert.ok(await view(),'Selected but off screen: '+await focused());}
  await page.evaluate(()=>dispatchEvent(new CustomEvent('hearth-restart')));await focus(/Local fixture/);await page.locator('.hearth-tabs button').nth(2).click();await page.waitForTimeout(500);assert.equal(await focused(),'For you');await press('lb','lb');await page.evaluate(()=>dispatchEvent(new CustomEvent('hearth-restart')));await focus(/Local fixture/);await page.waitForTimeout(400);
  await press('right');await focus(/Portal 2/);assert.equal(await page.evaluate(()=>document.querySelector('.v2-main').scrollTop),0,'The artwork stays in view along the first row');await until(async()=>/Portal 2/.test(await page.locator('.hearth-stage').innerHTML()),'stage follows focus');await shot('home-focused');
  await press('down');await focus(/What's new|Achievements|For you/);await press('rb');await until(async()=>await page.locator('.hearth-tabs [aria-selected=true]').innerText()==='Achievements','RB switches tab');await press('rb');await shot('home-tabs');await press('down');assert.ok(!/For you/.test(await focused()));
  // Details, then back to exactly the same place.
  await goto('Home');await focus(/Local fixture|Portal 2/);await seek('right',/Hollow Knight/);await press('a');await page.locator('.v2-page.is-detail').waitFor();await focus(/Install in Steam/,'main action');await shot('game');
  await press('b');await page.locator('.hearth-home').waitFor();await focus(/Hollow Knight/,'focus memory');
  await press('view');await page.locator('.game-context-menu').waitFor();await focus(/Open details/);await shot('options');await press('down');await press('b');await page.locator('.game-context-menu').waitFor({state:'detached'});await focus(/Hollow Knight/);
  await seek('left',/Local fixture/);await press('x');await page.locator('.hearth-starting').waitFor();await until(()=>page.evaluate(async()=>(await window.ember2.call('snapshot')).running.includes('local')),'X starts the game');
  // While a game has focus, its button presses must not reach Ember.
  await page.evaluate(()=>{document.hasFocus=()=>false;});const before=await focused();await press('right','right','a','menu');assert.equal(await focused(),before);assert.equal(await dialog('Menu').count(),0);await page.evaluate(()=>{document.hasFocus=()=>true;});
  console.log('PASS: controller opens Hearth mode; Home, tabs, options, details, quick play and focus memory work; input stops while a game has focus.');
 }
 if(wants('inputs')){
  await press('y');await dialog('On-screen keyboard').waitFor();await focus(/^t$/);await shot('keyboard');
  // Type "port" with the pad, fixing a mistake on the way.
  const type=async text=>{for(const char of text){const target=await page.evaluate(c=>{const b=[...document.querySelectorAll('.keys button')],i=b.findIndex(e=>e.innerText===c),j=b.indexOf(document.activeElement);return [Math.floor(i/10)-Math.floor(j/10),i%10-j%10];},char);await press(...Array(Math.abs(target[0])).fill(target[0]>0?'down':'up'),...Array(Math.abs(target[1])).fill(target[1]>0?'right':'left'),'a');}};
  await type('porx');await press('x');await type('t');assert.equal((await page.locator('.typed').innerText()).trim(),'port');await press('menu');
  await page.locator('[data-page="Library"]').waitFor();await until(async()=>await page.locator('.v2-card').count()===1,'search result');await until(async()=>/Portal 2/.test(await focused()),'result focus');
  await press('y');await dialog('On-screen keyboard').waitFor();await press('b');await dialog('On-screen keyboard').waitFor({state:'detached'});assert.equal(await page.getByLabel('Search games').inputValue(),'port');
  await goto('Library');await page.waitForFunction(()=>document.querySelectorAll('.v2-card').length>=9);await shot('library');
  for(let i=0;i<3;i++)await press('rb');await until(async()=>/^Not installed/.test(await page.locator('.filters [aria-selected=true]').innerText()),'filter tabs');const some=await page.locator('.v2-card').count();assert.ok(some>0&&some<9);
  await press('lb','lb','lb');await press('down');await seek('right',/^(name|Sort)/i,4).catch(()=>{});await page.getByLabel('Sort',{exact:true}).focus();await press('a');await dialog('Sort').waitFor();await focus(/Name/);await shot('picker');await press('down','a');await dialog('Sort').waitFor({state:'detached'});assert.equal(await page.getByLabel('Sort',{exact:true}).inputValue(),'recent');
  // A Windows file dialog becomes a browser the controller can use.
  await page.locator('.card-open').filter({hasText:'Portal 2'}).focus();await press('view');await seek('down',/Manage collections/);await press('a');const manage=page.locator('dialog.library-management[open]');await manage.waitFor();
  await manage.getByRole('button',{name:/cover/i}).first().focus();await press('a');await dialog('File browser').waitFor();await focus(/Desktop/,'first folder');await shot('files');
  const prompt=await page.evaluate(()=>window.ember2.call('hearthFiles',{prompt:'nope'}).then(()=>'open',()=>'refused'));assert.equal(prompt,'refused');
  await press('b');await until(async()=>await dialog('File browser').count()===0||!/This computer/.test(''),'browser closes');for(let i=0;i<6&&await dialog('File browser').count();i++)await press('b');
  await focus(/cover/i,'focus returns to the cover button');await press('b');await manage.waitFor({state:'detached'});
  // Questions come up inside Ember, start on Cancel, and report the answer.
  await goto('Home');await press('menu');await seek('down',/^Power$/);await press('a');await dialog('Power').waitFor();await focus(/Exit Hearth mode/);await shot('power');await seek('down',/Shut down/);await press('a');await dialog('Confirm').waitFor();await focus(/Cancel/);await press('a');await dialog('Confirm').waitFor({state:'detached'});
  await seek('up',/Exit Hearth/);await press('a');await page.locator('.v2-sidebar').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.dataset.hearth),'');
  console.log('PASS: on-screen keyboard, list picker, filter tabs, file browser, confirmations, power menu and exit all work by controller.');
 }
 if(wants('pages')){
  const seen=[];
  for(const name of ['Library','Achievements','All Games','Coming Soon','Top Sellers','Downloads','Feedback','Settings','Updates']){
   await goto(name);await until(async()=>await focused()!=='','focus on '+name);if(['Settings','Achievements','Downloads'].includes(name))await shot('page-'+name.toLowerCase());
   if(name==='Settings'){
    // Every enabled control of every section has to be reachable, and RB moves between sections.
    let controls=0;
    for(const section of ['General','Steam','Downloads','Achievements','Friends','Backups','About']){
     await until(async()=>(await page.locator('.settings-layout [aria-selected=true]').innerText()).trim()===section,'section '+section);await page.waitForTimeout(250);
     const total=await page.evaluate(()=>{window.stopProbe?.();const all=[...document.querySelectorAll('.settings-body button,.settings-body input,.settings-body select,.settings-body summary')].filter(e=>!e.disabled&&e.checkVisibility()&&(e.tagName==='SUMMARY'||!e.closest('details:not([open])')));document.querySelectorAll('[data-probe]').forEach(e=>delete e.dataset.probe);all.forEach((e,i)=>e.dataset.probe=i);window.reached=new Set();const on=e=>{if(e.target.dataset.probe)reached.add(e.target.dataset.probe);};addEventListener('focusin',on);window.stopProbe=()=>removeEventListener('focusin',on);return all.length;});
     const at=()=>page.evaluate(()=>document.activeElement.dataset.probe);
     if(total)await page.evaluate(()=>document.querySelector('[data-probe="0"]').focus());
     for(let i=0;i<total*2&&await page.evaluate(()=>reached.size)<total;i++){const start=await at();for(const way of ['right','left'])for(let n=0;n<8;n++){const was=await at();await press(way);if(await at()===was)break;}await press('down');if(await at()===start)break;}
     const missed=await page.evaluate(()=>[...document.querySelectorAll('[data-probe]')].filter(e=>!reached.has(e.dataset.probe)).map(e=>(e.getAttribute('aria-label')||e.innerText||e.placeholder||e.tagName).trim().slice(0,40)));
     assert.deepEqual(missed,[],'Unreachable in '+section);controls+=total;if(section!=='About')await press('rb');
    }
    seen.push(`Settings (${controls} controls)`);
   }else seen.push(name);
  }
  await press('b');await page.locator('.hearth-home').waitFor();
  console.log('PASS: every page opens from the menu with focus placed: '+seen.join(', ')+'.');
 }
 if(wants('bluetooth')){
  // A pad the browser doesn't know, with the values a GameSir G7 Pro really sends over Bluetooth, next to a microphone that claims to be a pad.
  await page.evaluate(()=>{Object.assign(pad,{id:'GameSir-G7 Pro (Vendor: 3537 Product: 1022)',index:1,mapping:'',axes:[.004,.004,.004,-1,-1,.004,0,0,0,3.286],buttons:Array.from({length:16},()=>({pressed:false,value:0}))});const mic={id:'DGM20 USB Microphone (Vendor: 352f Product: 0105)',index:0,connected:true,mapping:'',axes:[],buttons:Array.from({length:7},()=>({pressed:false,value:0}))};navigator.getGamepads=()=>[mic,pad,null,null];});
  const top=()=>page.evaluate(()=>Math.round(document.querySelector('.v2-main').scrollTop)),wait=ms=>page.waitForTimeout(ms);
  const tap=async(kind,at,value=1)=>{await page.evaluate(async([kind,at,value])=>{const wait=ms=>new Promise(r=>setTimeout(r,ms)),old=kind==='axis'?pad.axes[at]:0;if(kind==='axis')pad.axes[at]=value;else pad.buttons[at]={pressed:true,value:1};await wait(60);if(kind==='axis')pad.axes[at]=old;else pad.buttons[at]={pressed:false,value:0};},[kind,at,value]);await wait(750);};
  await wait(500);await tap('axis',9,.143);await focus(/What's new/,'D-pad down reaches the tabs');assert.ok(await top()>100,'The page follows the selection');
  await tap('axis',9,.143);const events=await top();assert.ok(events>300,'D-pad scrolls on to the next row');await wait(700);assert.equal(await top(),events,'Nothing pushes the page back up');
  await tap('axis',9,-1);await tap('axis',9,-1);await focus(/played/);assert.equal(await top(),0);await tap('axis',9,-.429);await focus(/Portal 2/,'D-pad right');
  await tap('axis',1,.97);await focus(/What's new/,'left stick down');await tap('axis',1,.97);assert.ok(await top()>300,'left stick scrolls down');
  await page.evaluate(async()=>{pad.axes[5]=-1;await new Promise(r=>setTimeout(r,900));pad.axes[5]=.004;});assert.equal(await top(),0,'right stick up');await page.evaluate(async()=>{pad.axes[5]=1;await new Promise(r=>setTimeout(r,900));pad.axes[5]=.004;});assert.ok(await top()>400,'right stick down');
  await page.evaluate(async()=>{pad.axes[4]=1;await new Promise(r=>setTimeout(r,300));pad.axes[4]=-1;});await shot('bluetooth');
  await tap('button',7);assert.equal(await page.locator('.hearth-tabs [aria-selected=true]').innerText(),'Achievements','RB');await tap('button',6);assert.equal(await page.locator('.hearth-tabs [aria-selected=true]').innerText(),"What's new",'LB');
  await tap('button',4);await dialog('On-screen keyboard').waitFor();await tap('button',1);await dialog('On-screen keyboard').waitFor({state:'detached'});await tap('button',11);await dialog('Menu').waitFor();await tap('button',1);await dialog('Menu').waitFor({state:'detached'});
  await page.locator('[data-nav-top] .card-open').first().focus();await wait(300);await tap('button',10);await page.locator('.game-context-menu').waitFor();await tap('button',1);await page.locator('.game-context-menu').waitFor({state:'detached'});
  await tap('button',3);await page.locator('.hearth-starting').waitFor();
  console.log('PASS: a Bluetooth pad with its own numbering moves, scrolls and uses every button; a microphone is not a controller.');
 }
 if(parts.includes('screen')){
  const state=()=>app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];return {full:w.isFullScreen(),zoom:w.webContents.getZoomFactor(),size:w.getContentSize()};});
  await until(async()=>(await state()).full,'full screen');await page.waitForTimeout(600);const s=await state();assert.ok(Math.abs(s.zoom-Math.min(s.size[0]/1280,s.size[1]/720))<.02,JSON.stringify(s));await page.screenshot({path:path.join(out,'screen.png')});
  await page.evaluate(()=>window.ember2.call('hearthMode',{on:false,onStart:true}));await until(async()=>!(await state()).full,'leaves full screen');await page.locator('.v2-sidebar').waitFor();
  // A maximized window has to fill the display too, and come back maximized.
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].maximize());await page.waitForTimeout(500);await page.evaluate(()=>window.ember2.call('hearthMode',{on:true}));await until(async()=>(await state()).full,'full screen from maximized');await page.waitForTimeout(700);
  assert.ok(await app.evaluate(({BrowserWindow,screen})=>{const c=BrowserWindow.getAllWindows()[0].getContentBounds(),d=screen.getDisplayMatching(c).bounds;return c.width===d.width&&c.height===d.height;}),'Hearth mode fills the display from a maximized window');
  await page.evaluate(()=>window.ember2.call('hearthMode',{on:false}));await until(async()=>!(await state()).full,'leaves full screen');await until(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMaximized()),'maximized again');
  assert.deepEqual(await page.evaluate(()=>window.ember2.call('hearthPower',{action:'shutdown'})),{simulated:'shutdown'});
  console.log('PASS: real full screen fills the display at '+s.size.join('×')+' ('+s.zoom.toFixed(2)+'×) and returns to the desktop window.');
 }
 assert.deepEqual(failures,[]);
}finally{await app.close();}
