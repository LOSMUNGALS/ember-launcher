// Opens the Events pages the way a player does. Parts are independent and can run at
// the same time: awards, sale, home, hearth (default: all). Uses throwaway data;
// artwork and prices come from Steam, so it needs a connection and a running event.
import {electron} from './authenticated-electron.mjs';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const parts=process.argv.slice(2),wants=part=>!parts.length||parts.includes(part);
const out=path.resolve('artifacts/events');await mkdir(out,{recursive:true});await mkdir('.test-data',{recursive:true});
const now=Date.now(),titles={1145360:['Hades',90],413150:['Stardew Valley',210],367520:['Hollow Knight',45],646570:['Slay the Spire',120]};
const cdn=(id,f)=>`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${f}`;
const catalog=Object.fromEntries(Object.entries(titles).map(([id,[title]])=>[id,{appId:id,title,cover:cdn(id,'header.jpg'),banner:cdn(id,'library_hero.jpg'),portrait:cdn(id,'library_600x900.jpg'),screenshots:[],description:'A fixture.',developers:['Fixture'],publishers:[],genres:['Action'],tags:[],platforms:['windows'],comingSoon:false,releaseDate:'2020',reviews:{positive:950,total:1000,summary:'Positive'},controller:'full',content:'allowed',artworkVersion:1,updated:new Date().toISOString(),reviewsChecked:new Date().toISOString(),reviewsUpdated:new Date().toISOString()}]));
catalog[620]={...catalog[1145360],appId:'620',title:'Portal 2',cover:cdn(620,'header.jpg'),banner:cdn(620,'library_hero.jpg'),discoveryList:'top'};
const games=Object.entries(titles).map(([id,[name,hours]],i)=>({id:'steam-'+id,steamId:id,name,executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date(now-i*864e5).toISOString(),lastPlayed:new Date(now-i*864e5).toISOString(),installed:false,owned:true,steam:{playtimeMinutes:hours*60,lastPlayed:Math.round(now/1000)-i*86400}}));
// One is really installed, so Home has something to continue.
Object.assign(games[0],{store:'local',executable:path.join(process.env.SystemRoot||'C:/Windows','System32','ping.exe'),installed:true,seconds:324000});
async function start(visits,size=[1500,940]){
 const root=await mkdtemp(path.resolve('.test-data/events-')),steam=path.join(root,'Steam');await mkdir(path.join(steam,'steamapps'),{recursive:true});
 await writeFile(path.join(root,'library.json'),JSON.stringify({version:1,steamRoots:[steam],games,settings:{wine:'',prefix:'',graphics:'default'}}));
 await writeFile(path.join(root,'ember2.json'),JSON.stringify({preferences:{region:'US',concurrency:2,minimumPositive:70,minimumReviews:10,catalogUrl:'',hearthSounds:false},sources:[],downloads:[],catalog,rankings:{ids:[],nextRefresh:now+36e5,region:'US',source:'Fixture'},ownership:{ids:Object.keys(titles)},visits}));
 const env={...process.env,EMBER_DATA_DIR:root,EMBER_HEARTH_WINDOWED:'1'};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({args:['.'],env}),page=await app.firstWindow(),failures=[];page.on('pageerror',e=>failures.push(e.message));await page.locator('.v2-app').waitFor();
 await app.evaluate(({BrowserWindow},s)=>BrowserWindow.getAllWindows()[0].setContentSize(...s),size);
 const shot=async(name,wait=700)=>{await page.waitForTimeout(wait);await page.screenshot({path:path.join(out,name+'.png')});};
 return {app,page,shot,failures,top:()=>page.evaluate(()=>document.querySelector('.v2-main').scrollTop),events:()=>page.locator('nav').getByTitle('Events',{exact:true}).click(),finish:async()=>{assert.deepEqual(failures,[]);}};
}
const overflow=page=>page.evaluate(()=>{const m=document.querySelector('.v2-main');return m.scrollWidth-m.clientWidth;});
const run={
 async awards(){const t=await start(0),{page}=t;try{
  await t.events();const cards=page.locator('.event-card');assert.equal(await cards.count(),2);
  assert.match(await cards.nth(0).innerText(),/The Game Awards 2026[\s\S]*Time left\s*\d+[dhm]/);assert.match(await cards.nth(1).innerText(),/Steam Winter Sale/);await t.shot('tab');
  await cards.nth(0).getByRole('button').click();await page.locator('.awards-page').waitFor();assert.equal(await page.locator('.award-category').count(),31);assert.equal(await page.locator('.award-entry').count(),160);assert.equal(await page.locator('.award-entry.won').count(),31);
  assert.match(await page.locator('.award-category').first().innerText(),/Game of the Year[\s\S]*Winner[\s\S]*Grand Theft Auto VI/);assert.match(await page.locator('.awards-most').innerText(),/8\s*Grand Theft Auto VI/);assert.equal(await overflow(page),0);await t.shot('awards',2500);
  // Every group can be reached, and every picture loads or falls back to a name.
  const nav=page.locator('.awards-nav button');for(let i=1;i<5;i++){await nav.nth(i).click();await t.shot('awards-group-'+i,1900);}
  await page.evaluate(async()=>{const m=document.querySelector('.v2-main');for(let y=0;y<m.scrollHeight;y+=700){m.scrollTo({top:y});await new Promise(r=>setTimeout(r,90));}});await page.waitForTimeout(2500);
  const blank=await page.evaluate(()=>[...document.querySelectorAll('.award-entry:not(.solo)')].filter(e=>{const i=e.querySelector('img');return !(i&&i.complete&&i.naturalWidth);}).map(e=>e.innerText.replace(/\s+/g,' ')));assert.deepEqual([...new Set(blank)].filter(t=>!/^Fallout/.test(t)),[],'Only the Fallout show has no picture');
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.solo .award-letters')].every(e=>e.innerText&&e.offsetHeight>80)),'People and teams show their name');
  await page.getByRole('button',{name:'Winners only'}).click();assert.equal(await page.locator('.award-entry').count(),31);await page.evaluate(()=>document.querySelector('.awards-nav').scrollIntoView());await t.shot('awards-winners',1500);await page.getByRole('button',{name:'Winners only'}).click();
  // A Steam game opens its normal page; going back returns to the same spot.
  const steamGame=page.locator('.award-entry',{hasText:'Mina the Hollower'}).first();await steamGame.scrollIntoViewIfNeeded();const before=await t.top();await steamGame.click();await page.locator('.v2-page.is-detail h1',{hasText:'Mina the Hollower'}).first().waitFor({timeout:30000});assert.equal(await page.locator('.theme-awards').count(),0);await t.shot('steam-game',1500);
  await page.getByRole('button',{name:'Back',exact:true}).click();await page.locator('.awards-page').waitFor();await page.waitForTimeout(300);assert.ok(Math.abs(await t.top()-before)<4,'Back returns to the same place: '+before+' vs '+await t.top());
  // One that Steam doesn't sell has its own page.
  await page.locator('.awards-most button').first().click();await page.locator('.event-game').waitFor();assert.match(await page.locator('.event-game').innerText(),/Grand Theft Auto VI[\s\S]*Rockstar Games[\s\S]*Winner/);assert.equal(await page.locator('.event-game-awards li.won').count(),8);assert.equal(await page.locator('.event-game-awards li').count(),9);await t.shot('other-game',1500);
  assert.equal((await page.evaluate(()=>window.ember2.call('eventLink',{id:'grand-theft-auto-vi'}))).link,'https://www.rockstargames.com/VI');
  for(const id of ['nope','constructor','__proto__','007-first-light'])assert.equal(await page.evaluate(id=>window.ember2.call('eventLink',{id}).then(()=>'opened',()=>'refused'),id),'refused');
  await page.getByRole('button',{name:'Back',exact:true}).click();await page.locator('.event-back').click();await page.locator('.event-list').waitFor();
  console.log('PASS: Events lists both events; all 31 categories, winners, game pages and Back work.');
 }finally{await t.app.close();}await t.finish();},
 async sale(){const t=await start(0),{page}=t;try{
  await t.events();await page.locator('.event-card').nth(1).getByRole('button').click();await page.locator('.deal:not(.waiting)').first().waitFor({timeout:45000});await t.shot('sale',2000);
  const picks=(await page.evaluate(()=>window.ember2.call('salePicks',{id:'winter-sale-2026'}))).picks;assert.equal(picks.length,100);assert.equal(new Set(picks.map(p=>p.appId)).size,100);assert.ok(picks.every(p=>p.percent>=10&&p.price&&p.was&&!titles[p.appId]),'Owned games stay out');
  assert.equal(await page.locator('.deal').count(),100,'Every pick is on the page once');assert.match(await page.locator('.sale-heading').innerText(),/Your 100 best games[\s\S]*Stardew Valley/);assert.equal(await overflow(page),0);
  const row=page.locator('.deal-row-wrap').first();await row.scrollIntoViewIfNeeded();await t.shot('sale-rows',1500);await row.getByLabel('More').click();await page.waitForTimeout(700);assert.ok(await row.locator('.deal-row').evaluate(e=>e.scrollLeft)>100);
  await page.getByLabel('Sort by').selectOption('percent');const off=await page.locator('.deal-price > b').allInnerTexts();assert.equal(off.length,100);assert.deepEqual(off,[...off].sort((a,b)=>parseInt(a)-parseInt(b)));
  await page.getByLabel('Sort by').selectOption('price');await page.getByLabel('Sort by').selectOption('match');
  const deal=page.locator('.deal').nth(20);await deal.scrollIntoViewIfNeeded();const before=await t.top();await deal.click();await page.locator('.v2-page.is-detail').waitFor();await page.waitForTimeout(400);await page.getByRole('button',{name:'Back',exact:true}).click();await page.locator('.sale-page').waitFor();await page.waitForTimeout(300);assert.ok(Math.abs(await t.top()-before)<4,'Back returns to the same place');
  assert.equal(await page.evaluate(()=>window.ember2.call('salePicks',{id:'game-awards-2026'}).then(()=>'ok',()=>'refused')),'refused');
  await t.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(800,760));await page.waitForTimeout(500);assert.equal(await overflow(page),0);await page.evaluate(()=>document.querySelector('.v2-main').scrollTo(0,0));await t.shot('sale-small');
  console.log('PASS: the sale shows 100 different games picked from what was played, sorts them, and keeps its place.');
 }finally{await t.app.close();}await t.finish();},
 async home(){const seen=[];await Promise.all([0,1,2,3].map(async visits=>{const t=await start(visits),{page}=t;try{
   await page.locator('.home-hero').waitFor();seen[visits]=(await page.locator('.home-hero h1').innerText()).trim();await t.shot('home-'+(visits+1),1800);
   if(await page.locator('.event-hero').count()){assert.equal(await overflow(page),0);await page.getByRole('button',{name:'Visit event'}).click();await page.locator('.awards-page, .sale-page').waitFor();}
  }finally{await t.app.close();}await t.finish();}));
  console.log('Home in four openings:',seen.join(' → '));assert.match(seen[0],/Hollow Knight/);assert.match(seen[1],/Game Awards/);assert.match(seen[2],/Portal 2/);assert.match(seen[3],/Winter Sale/);
  console.log('PASS: the Home banner takes turns between playing, events and something new.');},
 async hearth(){const t=await start(0,[1280,720]),{page}=t;try{
  await page.evaluate(()=>window.ember2.call('hearthMode',{on:true}));await page.locator('.v2-app.hearth').waitFor();await page.waitForTimeout(2800);
  await page.locator('.news-card[data-nav-id="event-game-awards-2026"]').click();await page.locator('.awards-page').waitFor();assert.equal(await overflow(page),0);await t.shot('hearth-awards',2000);
  await page.evaluate(()=>window.dispatchEvent(new Event('hearth-back')));await page.locator('.event-list').waitFor();await t.shot('hearth-tab');await page.evaluate(()=>window.dispatchEvent(new Event('hearth-back')));await page.locator('.hearth-home').waitFor();
  console.log('PASS: Hearth mode shows events, opens them, and B steps back one page at a time.');
 }finally{await t.app.close();}await t.finish();},
};
await Promise.all(Object.keys(run).filter(wants).map(part=>run[part]()));
