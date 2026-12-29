// Two real copies of Ember, two accounts, one local account service. Parts are
// independent: profile, friends, chat, invite, hearth, old (default: all). Uses throwaway data.
import {_electron} from 'playwright';
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {deflateSync,crc32} from 'node:zlib';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {startService} from '../server/index.mjs';
const parts=process.argv.slice(2),wants=part=>!parts.length||parts.includes(part),PASSWORD='Fixture-only-password-2026';
const out=path.resolve('artifacts/social');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const root=await mkdtemp(path.resolve('.test-data/social-')),started=performance.now(),step=text=>{if(process.env.EMBER_TEST_TRACE)console.log('·',((performance.now()-started)/1000).toFixed(1)+'s',text);};
const png=(w,h,color)=>{const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(color(x/w,y/h).map(Math.round),y*(w*3+1)+1+x*3);
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE(crc32(body));return Buffer.concat([n,body,c]);},head=Buffer.alloc(13);head.writeUInt32BE(w);head.writeUInt32BE(h,4);head.set([8,2],8);
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);};
const files={avatar:path.join(root,'avatar.png'),banner:path.join(root,'banner.png'),note:path.join(root,'notes.txt'),program:path.join(root,'game.exe'),big:path.join(root,'big.zip')};
await writeFile(files.avatar,png(700,500,(x,y)=>[40+x*60,90+y*90,150+x*70]));await writeFile(files.banner,png(1500,500,(x,y)=>[25+y*30,60+x*50+(Math.sin(x*18)*.5+.5)*30*(y>.6),90+(1-y)*90]));
await writeFile(files.note,'hello');await writeFile(files.program,'MZ');await writeFile(files.big,Buffer.alloc(2.2*1024*1024,1));
const service=await startService({directory:path.join(root,'accounts'),port:0,adminEmail:'test@example.com'}),apps=[],failures=[];
try{
 await service.accounts.bootstrap(PASSWORD);const admin=(await service.accounts.login({identifier:'test@example.com',password:PASSWORD})).token,ids={};
 for(const name of ['maya','theo','sam_plays']){await service.accounts.register({email:name+'@example.com',username:name,password:PASSWORD});ids[name]=Number((await service.accounts.requests(admin)).find(u=>u.username===name).id);await service.accounts.decide(admin,ids[name],'approved');}
 const titles={1145360:['Hades',5200],413150:['Stardew Valley',9100],620:['Portal 2',900],105600:['Terraria',2600],1966720:['Lethal Company',1400],3527290:['PEAK',3642],253230:['Steam game 253230',2880]},now=Math.round(Date.now()/1000);
 const launch=async(name,{url=service.url,game,login=name,preferences={}}={})=>{
  const data=path.join(root,name),steam=path.join(data,'Steam');await mkdir(path.join(steam,'steamapps'),{recursive:true});
  const games=Object.entries(titles).map(([id,[title,minutes]],i)=>({id:'steam-'+id,steamId:id,name:title,executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date().toISOString(),installed:false,owned:true,steam:{playtimeMinutes:minutes,lastPlayed:now-i*86400*3}}));
  games.push({id:'local',name:'Local fixture',executable:path.join(process.env.SystemRoot||'C:/Windows','System32','ping.exe'),args:[],store:'local',platform:'native',seconds:6000,description:'',added:new Date().toISOString(),installed:true});
  games.push({id:'hidden',steamId:'10',name:'Hidden game',executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date().toISOString(),installed:false,owned:true,hidden:true,steam:{playtimeMinutes:77777}});
  await writeFile(path.join(data,'library.json'),JSON.stringify({version:1,steamRoots:[steam],games,settings:{wine:'',prefix:'',graphics:'default'}}));
  const days={};for(let i=0;i<300;i++)if((i*7919)%5<3){const d=new Date(Date.now()-i*864e5);days[`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`]=((i*3571)%200+10)*60;}
  await writeFile(path.join(data,'play-days.json'),JSON.stringify(days));
  await writeFile(path.join(data,'ember2.json'),JSON.stringify({preferences:{region:'US',concurrency:2,minimumPositive:70,minimumReviews:10,catalogUrl:'',hearthSounds:false,achievementSound:false,...preferences},sources:[],downloads:[],catalog:{},rankings:{ids:[],nextRefresh:Date.now()+864e5},ownership:{ids:[]}}));
  const env={...process.env,EMBER_DATA_DIR:data,EMBER_ACCOUNT_URL:url,EMBER_HEARTH_WINDOWED:'1',...(game?{EMBER_FAKE_GAME:JSON.stringify(game)}:{})};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({args:['.','--use-fake-device-for-media-stream'],env});apps.push(app);const page=await app.firstWindow();page.on('pageerror',e=>failures.push(name+': '+e.message));
  await page.waitForFunction(()=>Boolean(window.ember2));await page.evaluate(([identifier,password])=>window.ember2.call('accountLogin',{identifier,password}),[login==='admin'?'test@example.com':login,PASSWORD]);
  await page.locator('.v2-app').waitFor();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));page.setDefaultTimeout(9000);step(name+' ready');
  return {app,page,nav:item=>page.locator('nav').getByTitle(item,{exact:true}).click(),act:(action,body={})=>page.evaluate(([action,body])=>window.ember2.call('social',{action,body}),[action,body]),shot:async file=>{await page.waitForTimeout(450);await page.screenshot({path:path.join(out,file+'.png')});}};
 };
 const until=async(check,what)=>{const end=Date.now()+9000;for(;;){const value=await check();if(value)return value;if(Date.now()>end)throw Error('Timed out: '+what);await new Promise(r=>setTimeout(r,70));}};
 const befriend=async()=>{const tokens={};for(const name of ['maya','theo'])tokens[name]=(await service.accounts.login({identifier:name,password:PASSWORD})).token;const call=(name,action,body)=>fetch(service.url+'/api/social/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+tokens[name]},body:JSON.stringify(body)});await call('maya','request',{id:ids.theo});await call('theo','accept',{id:ids.maya});};

 if(wants('profile')){
  const [maya,theo]=await Promise.all([launch('maya'),launch('theo')]),{page}=maya;
  await page.getByRole('button',{name:'Your profile'}).click();await page.getByRole('heading',{name:'maya'}).waitFor();
  // Nothing leaves the computer before the player chose an audience.
  assert.equal((await theo.act('profile',{id:ids.maya})).games.length,0);await page.getByText('Who can see your games?').waitFor();await page.getByRole('button',{name:'Everyone on Ember'}).click();
  await until(async()=>(await theo.act('profile',{id:ids.maya})).games.length===8,'games shared');const seen=await theo.act('profile',{id:ids.maya});assert.ok(!JSON.stringify(seen).includes('Hidden game')&&!JSON.stringify(seen).includes('@example.com'));
  await page.locator('.played-games li').first().getByText('Stardew Valley').waitFor();
  // Games without artwork get a placeholder, which must stay inside its own small frame.
  const contained=async p=>{const loose=await p.locator('.cover-fallback').evaluateAll(all=>all.filter(e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return a.width>b.width+1||a.height>b.height+1;}).length);assert.equal(loose,0,'Placeholder covers something else');};
  await page.locator('.played-games .cover-fallback').first().waitFor();await contained(page);
  // Newer games keep their covers at addresses only the store knows, and numbered stand-in names are replaced.
  const row=(p,name)=>p.locator('.played-games li').filter({hasText:name});await until(async()=>await row(page,'PEAK').locator('img').evaluateAll(all=>all.some(i=>i.complete&&i.naturalWidth>0&&/3527290\/[0-9a-f]{20,}/.test(i.src))),'PEAK cover');await row(page,'A Hat in Time').waitFor();assert.equal(await page.getByText('Steam game 253230').count(),0);await maya.shot('profile-own');
  await page.getByRole('button',{name:'Edit profile'}).click();await page.getByLabel('Choose profile picture').setInputFiles(files.avatar);await page.getByLabel('Choose banner').setInputFiles(files.banner);
  await page.locator('.profile-banner.preview .user-avatar img').waitFor();await page.locator('.profile-banner.preview > img').waitFor();
  const size=await page.locator('.profile-banner.preview .user-avatar img').evaluate(i=>[i.naturalWidth,i.naturalHeight]);assert.deepEqual(size,[512,512]);
  await page.getByRole('button',{name:'Teal'}).click();await page.getByLabel('Bio').fill('Farming by day, dungeons by night.');
  await page.getByRole('button',{name:'Favorite games',exact:true}).click();for(const g of ['hades','Portal 2','A game without art']){await page.getByLabel('Add a game').fill(g);await page.getByLabel('Add a game').press('Enter');}
  await page.getByRole('button',{name:'Favorite genre'}).click();await page.locator('.section-editor').nth(1).getByLabel('Text').fill('Roguelikes');await contained(page);await maya.shot('profile-edit');
  await page.getByRole('button',{name:'Save profile'}).click();await page.locator('.profile-page').waitFor();await page.locator('.profile-sections .cover-row li').nth(1).waitFor();await page.locator('.account-link img').waitFor();
  const accent=()=>page.locator('.v2-app').evaluate(e=>getComputedStyle(e).getPropertyValue('--accent').trim());assert.equal(await accent(),'#2fb5c4');await contained(page);await maya.shot('profile-saved');await maya.nav('Library');assert.equal(await accent(),'#ff7b3a','The color stays on the profile');
  // Another player sees it, in that color, from the user list.
  await theo.nav('Users');await theo.page.locator('.person-row').nth(3).waitFor();assert.deepEqual((await theo.page.locator('.person strong').allInnerTexts()),['theo','LOSMUNGALS','maya','sam_plays']);await theo.shot('users');await theo.page.getByLabel("View maya's profile").click();
  await theo.page.getByText('Farming by day').waitFor();await until(async()=>await theo.page.locator('.v2-app').evaluate(e=>getComputedStyle(e).getPropertyValue('--accent').trim())==='#2fb5c4','visitor sees the color');assert.equal(await theo.page.getByRole('button',{name:'Edit profile'}).count(),0);await theo.shot('profile-visitor');
  await theo.page.locator('.played-games button').first().click();await theo.page.locator('.v2-page.is-detail').waitFor();await theo.page.getByRole('button',{name:'Back',exact:true}).click();await theo.page.getByText('Farming by day').waitFor();await theo.page.getByRole('button',{name:'Users'}).last().click();await theo.page.getByRole('heading',{name:'Users'}).waitFor();
  // Everflames are shown from what a player shared.
  const sam=(await service.accounts.login({identifier:'sam_plays',password:PASSWORD})).token,post=(action,body)=>fetch(service.url+'/api/social/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sam},body:JSON.stringify(body)});
  await post('saveProfile',{bio:'',accent:'#8e6cf0',visibility:'everyone',sections:[]});await post('stats',{games:[[1145360,'Hades',49],[367520,'Hollow Knight',63],[620,'Portal 2',51],[3527290,'PEAK',64],[999999999998,'Gone from Steam',9]].map(([id,name,n],i)=>({appId:String(id),name,minutes:4000-i*700,last:now-i*86400,total:n,unlocked:i!==2?n:20,...(i!==2?{everflame:now-i*864000}:{})})),days:{}});
  await theo.page.getByLabel("View sam_plays's profile").click();await until(async()=>await theo.page.locator('.flames li').count()===4,'Everflames');await until(async()=>await theo.page.locator('.flames li img').count()===3,'covers');const sizes=await theo.page.locator('.flames button > span').evaluateAll(all=>all.map(e=>{const r=e.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height);}));assert.equal(new Set(sizes).size,1,'Covers are not the same size: '+sizes);await theo.page.locator('.flames').scrollIntoViewIfNeeded();assert.equal((await theo.page.locator('.flame-count').innerText()).trim(),'4');await theo.shot('profile-everflames');await theo.nav('Users');
  await maya.page.getByRole('button',{name:'Your profile'}).click();await maya.page.getByLabel('Who can see your games and playtime').selectOption('private');await until(async()=>(await theo.act('profile',{id:ids.maya})).gamesHidden,'made private');
  await theo.page.getByLabel("View maya's profile").click();await theo.page.getByText('keeps their games and playtime private').waitFor();
  // Someone else signing in on the same computer is asked again, and shares nothing until then.
  await maya.page.getByRole('button',{name:'Log out'}).click();await maya.page.locator('.account-card').waitFor();await until(async()=>(await theo.act('users',{query:'maya'})).users.length===1,'still listed');
  await maya.page.evaluate(password=>window.ember2.call('accountLogin',{identifier:'test@example.com',password}),PASSWORD);await maya.page.locator('.v2-app').waitFor();await maya.page.getByRole('button',{name:'Your profile'}).click();await maya.page.getByText('Who can see your games?').waitFor();await maya.page.waitForTimeout(700);
  const boss=(await theo.act('users',{query:'LOSM'})).users[0],hidden=await theo.act('profile',{id:boss.id});assert.equal(hidden.gamesHidden,true);assert.equal(hidden.games.length,0);
  console.log('PASS: profiles share only what was chosen; picture, banner, color, sections and privacy work for both players.');
 }
 if(wants('friends')){
  const [maya,theo]=await Promise.all([launch('maya'),launch('theo')]);await maya.nav('Users');await maya.page.getByLabel('Search users').fill('THE');await until(async()=>await maya.page.locator('.person-row').count()===1,'search');
  await maya.page.getByRole('button',{name:'Add friend'}).click();await maya.page.getByText('Request pending').waitFor();
  await until(async()=>await theo.page.locator('nav').getByTitle('Friends',{exact:true}).locator('em').count()===1,'request arrives live');await theo.nav('Friends');await theo.page.getByRole('tab',{name:/Requests/}).click();await theo.page.getByText('Wants to be friends').waitFor();await theo.shot('requests');
  await theo.page.getByRole('button',{name:'Accept'}).click();await maya.page.locator('.person-row').getByRole('button',{name:'Chat'}).waitFor();await maya.nav('Friends');await maya.page.locator('small.online').waitFor();await maya.shot('friends');
  await theo.app.close();apps.splice(apps.indexOf(theo.app),1);await maya.page.locator('small.offline').waitFor();
  await maya.page.getByRole('button',{name:'Remove friend'}).click();await maya.page.getByRole('alertdialog').waitFor();await maya.shot('remove');await maya.page.getByRole('alertdialog').getByRole('button',{name:'Remove friend'}).click();await maya.page.getByText("You haven't added anyone yet").waitFor();
  await maya.nav('Users');await maya.page.getByLabel("View sam_plays's profile").click();await maya.page.getByRole('button',{name:'Block'}).click();await maya.page.getByRole('alertdialog').getByRole('button',{name:'Block'}).click();await maya.page.getByText('This user is not available').waitFor();
  await maya.nav('Friends');await maya.page.getByRole('tab',{name:/Blocked/}).click();await maya.page.getByRole('button',{name:'Unblock'}).click();await maya.page.getByText("You haven't blocked anyone").waitFor();
  console.log('PASS: requests stay pending until accepted, online status is live, and removing and blocking work.');
 }
 if(wants('chat')){
  await befriend();const [maya,theo]=await Promise.all([launch('maya'),launch('theo')]);const mc=maya.page.locator('.chat-window'),tc=theo.page.locator('.chat-window');
  for(const p of [maya,theo]){await p.nav('Friends');await p.page.evaluate(()=>{document.hasFocus=()=>true;});}
  await maya.page.locator('.person-row').getByRole('button',{name:'Chat'}).click();await mc.getByText('This is the start').waitFor();
  const box=mc.getByLabel('Message theo');await box.fill('up for a run?');await until(async()=>true,'');await box.press('Enter');await mc.locator('.mine').getByText('up for a run?').waitFor();assert.equal(await mc.locator('.chat-message').count(),1);
  await until(async()=>await theo.page.locator('.person-row em').count()===1,'unread badge');await theo.page.locator('.person-row').getByRole('button',{name:'Chat'}).click();await tc.locator('.theirs').getByText('up for a run?').waitFor();await until(async()=>await theo.page.locator('.person-row em').count()===0,'marked read');
  await tc.getByLabel('Message maya').pressSequentially('y');await mc.getByText('theo is typing').waitFor();await tc.getByLabel('Message maya').press('Enter');
  await mc.getByRole('button',{name:'Emoticons'}).click();await maya.shot('chat-emoji');await mc.getByRole('button',{name:'🔥'}).click();await mc.getByRole('button',{name:'Send message'}).click();await tc.locator('.big').getByText('🔥').waitFor();await mc.getByRole('button',{name:'Emoticons'}).click();
  const attach=mc.getByLabel('Attach a file');await attach.setInputFiles(files.avatar);await tc.locator('.chat-picture').waitFor();await attach.setInputFiles(files.note);await tc.getByText('notes.txt').waitFor();
  await attach.setInputFiles(files.program);await mc.getByText('Programs, installers and scripts').waitFor();await attach.setInputFiles(files.big);await mc.getByText('Files can be up to 2 MB').waitFor();
  const saved=path.join(root,'saved.txt');await theo.app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},saved);await tc.getByRole('button',{name:/notes.txt/}).click();await until(()=>readFile(saved,'utf8').then(t=>t==='hello',()=>false),'attachment saved');
  await mc.getByRole('button',{name:'Record a voice message'}).click();await mc.getByText(/Recording 0:02/).waitFor();await maya.shot('chat-recording');await mc.getByRole('button',{name:'Send'}).click();await tc.locator('.chat-voice').waitFor();await tc.getByRole('button',{name:'Play voice message'}).click();await tc.getByRole('button',{name:'Pause voice message'}).waitFor();await tc.getByRole('button',{name:'Play voice message'}).waitFor();
  assert.equal(await theo.page.evaluate(()=>navigator.mediaDevices.getUserMedia({video:true}).then(()=>'allowed',e=>e.name)),'NotAllowedError','Only the microphone is available');
  await maya.shot('chat');await mc.locator('.mine').first().hover();await mc.locator('.mine').first().getByRole('button',{name:'Delete message'}).click();await until(async()=>await tc.getByText('up for a run?').count()===0,'deleted for both');
  await box.fill('draft');await mc.getByRole('button',{name:'Hide chats'}).click();await maya.page.locator('.person-row').getByRole('button',{name:'Chat'}).click();assert.equal(await box.inputValue(),'draft');
  // Data on a connection that was just closed makes Node throw. That must not look like a crash; real errors still must.
  const shown=await maya.app.evaluate(async({dialog})=>{const net=process.getBuiltinModule('net'),boxes=[],raised=[],original=dialog.showErrorBox;dialog.showErrorBox=(_t,d)=>boxes.push(d);const watch=e=>raised.push(e.code||e.message);process.prependListener('uncaughtException',watch);
   const server=net.createServer(c=>{c.on('error',()=>{});setTimeout(()=>c.write('x'.repeat(382)),60);}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const socket=net.connect(server.address().port,'127.0.0.1');socket.on('error',()=>{});await new Promise(r=>socket.once('connect',r));socket.resume();
   Object.defineProperty(socket,'destroyed',{get:()=>true,configurable:true});await new Promise(r=>setTimeout(r,300));const quiet=boxes.length;setTimeout(()=>{throw Error('a real problem');});await new Promise(r=>setTimeout(r,100));
   delete socket.destroyed;socket.destroy();server.close();process.off('uncaughtException',watch);dialog.showErrorBox=original;return {quiet,raised,boxes};});
  assert.equal(shown.raised[0],'ERR_OUT_OF_RANGE');assert.equal(shown.quiet,0);assert.match(shown.boxes[0],/a real problem/);assert.equal(shown.boxes.length,1);
  console.log('PASS: live text, typing, emoticons, pictures, files, voice messages, unread counts, deletion and drafts work.');
 }
 if(wants('invite')){
  await befriend();const lobby='109775241234567890',host='76561198000000000';
  const [maya,theo]=await Promise.all([launch('maya',{game:{name:'Lethal Company',appId:'1966720',lobby,host}}),launch('theo')]);await maya.nav('Friends');
  // The shortcut belongs to Ember only while a game runs.
  const shortcut=p=>p.app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Shift+F2'));await until(()=>shortcut(maya),'shortcut while playing');assert.equal(await shortcut(theo),false);
  await maya.page.getByText("You're playing").waitFor();const opening=maya.app.waitForEvent('window',{predicate:async w=>{await w.waitForLoadState();return w.url().endsWith('invite.html');}});await maya.page.getByRole('button',{name:'Invite friends'}).click();const picker=await opening;
  await picker.getByText('theo').waitFor();await picker.getByText('Friends will join your lobby directly.').waitFor();await picker.waitForTimeout(300);await picker.screenshot({path:path.join(out,'invite-window.png')});
  await picker.getByRole('button',{name:'Invite theo'}).click();await picker.getByText(/Invited · \d+/).waitFor();const card=theo.page.locator('.chat-window .chat-invite');await card.getByText('maya invited you to play').waitFor();await card.getByText('straight into the lobby').waitFor();await theo.shot('invite-card');
  const again=await maya.act('send',{id:ids.theo,kind:'invite'}).then(()=>'',e=>String(e));assert.match(again,/again in \d+ seconds/);
  const {messages}=await theo.act('messages',{id:ids.maya}),joined=await theo.page.evaluate(invite=>window.ember2.call('joinInvite',{invite}),messages.at(-1).meta);assert.equal(joined.link,`steam://joinlobby/1966720/${lobby}/${host}`);
  await card.getByRole('button',{name:'Play Game'}).click();await card.getByText('Opening Lethal Company').waitFor();await theo.nav('Friends');await theo.page.getByText('Playing Lethal Company').first().waitFor();
  // An invite to a game without a picture keeps its placeholder inside the card.
  const kate=(await service.accounts.login({identifier:'maya',password:PASSWORD})).token,sent=await fetch(service.url+'/api/social/send',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+kate},body:JSON.stringify({id:ids.theo,kind:'text',text:'hey'})});assert.equal(sent.status,200);
  await service.accounts.db.prepare("UPDATE messages SET meta=? WHERE kind='invite'").run(JSON.stringify({name:'Unknown game',appId:'999999999999'}));await theo.page.reload();await theo.nav('Friends');await theo.page.locator('.person-row').getByRole('button',{name:'Chat'}).click();
  const art=theo.page.locator('.invite-art'),fill=art.locator('.cover-fallback');await fill.waitFor();const [a,b]=[await art.boundingBox(),await fill.boundingBox()];assert.ok(b.width<=a.width+1&&b.height<=a.height+1,'Placeholder covers something else');
  await picker.keyboard.press('Escape').catch(()=>{});await until(()=>picker.isClosed(),'Escape closes the picker');
  console.log('PASS: the invite list opens over the game, invites arrive as a card, Play Game builds the lobby link, and the 60 second wait holds.');
 }
 if(wants('hearth')){
  await befriend();const theo=await launch('theo'),{page}=theo;await page.evaluate(()=>{document.hasFocus=()=>true;});await page.evaluate(()=>window.ember2.call('hearthMode',{on:true}));await page.locator('.v2-app.hearth').waitFor();await page.keyboard.press('Escape');await page.locator('.hearth-boot').waitFor({state:'detached'});
  const focused=()=>page.evaluate(()=>(document.activeElement.getAttribute('aria-label')||document.activeElement.innerText||'').trim());
  const go=async name=>{await page.keyboard.press('m');await page.locator('dialog[aria-label="Menu"][open]').waitFor();await page.waitForTimeout(150);for(let i=0;i<20&&!(await focused()).startsWith(name);i++){await page.keyboard.press('ArrowDown');await page.waitForTimeout(40);}assert.match(await focused(),new RegExp('^'+name));await page.keyboard.press('Enter');};
  await go('Friends');await page.getByRole('button',{name:'Chat'}).waitFor();await theo.shot('hearth-friends');for(let i=0;i<8&&await focused()!=='Chat';i++){await page.keyboard.press(i%2?'ArrowRight':'ArrowDown');await page.waitForTimeout(120);}assert.equal(await focused(),'Chat');
  await page.keyboard.press('Enter');await page.locator('dialog.chat-window[open]').waitFor();await page.getByText('This is the start').waitFor();await theo.shot('hearth-chat');await page.keyboard.press('Escape');await until(async()=>await page.locator('dialog.chat-window').count()===0,'B closes chat');
  await go('Profile');await page.locator('.profile-head').waitFor();await theo.shot('hearth-profile');
  // A file that is too big says so instead of silently doing nothing.
  await theo.app.evaluate(({ipcMain})=>{const original=ipcMain._invokeHandlers.get('ember2');ipcMain._invokeHandlers.set('ember2',(event,action,p)=>action==='hearthImage'?Promise.reject(Error('Use files up to 10 MB each.')):original(event,action,p));});
  await page.keyboard.press('Enter');const pick=page.getByLabel('Choose profile picture');await pick.waitFor();for(let i=0;i<12&&!/Choose (profile picture|banner)/.test(await focused());i++){await page.keyboard.press('ArrowDown');await page.waitForTimeout(90);}assert.match(await focused(),/Choose (profile picture|banner)/);await page.keyboard.press('Enter');await page.getByText('Use files up to 10 MB each.').waitFor();
  console.log('PASS: friends, chat and profiles are reachable in Hearth mode, and problems with files are shown.');
 }
 if(wants('old')){
  // An account service that hasn't been updated yet: say so, and keep everything else working.
  const proxy=http.createServer(async(req,res)=>{if(req.url.startsWith('/api/social')){res.writeHead(404,{'Content-Type':'application/json'});return res.end('{"error":"Not found."}');}
   const chunks=[];for await(const c of req)chunks.push(c);const r=await fetch(service.url+req.url,{method:req.method,headers:{'Content-Type':'application/json',Authorization:req.headers.authorization||''},body:chunks.length?Buffer.concat(chunks):undefined});res.writeHead(r.status,{'Content-Type':'application/json'});res.end(await r.text());});
  await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
  try{const maya=await launch('maya',{url:'http://127.0.0.1:'+proxy.address().port}),{page}=maya;
   for(const item of ['Users','Friends']){await maya.nav(item);await page.getByText("aren't available on this Ember account service yet").waitFor();}await maya.shot('old-server');
   await page.getByRole('button',{name:'Your profile'}).click();await page.getByText("aren't available on this Ember account service yet").waitFor();await maya.nav('Library');await page.locator('.v2-card').first().waitFor();assert.equal(await page.locator('.alert').count(),0);
   await maya.app.close();apps.splice(apps.indexOf(maya.app),1);
  }finally{proxy.closeAllConnections();proxy.close();}
  console.log('PASS: with an account service that lacks profiles, Ember explains it and everything else keeps working.');
 }
 assert.deepEqual(failures,[]);
}catch(e){for(const [i,app] of apps.entries())await app.windows()[0]?.screenshot({path:path.join(out,`failed-${parts.join('-')||'all'}-${i}.png`)}).catch(()=>{});throw e;}
finally{await Promise.allSettled(apps.map(app=>app.close()));await service.close();}
