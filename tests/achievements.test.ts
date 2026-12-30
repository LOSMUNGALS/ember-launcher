import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {AchievementTracker,achievementGames,parsePublicAchievements} from '../desktop/achievements';
import {parseBinaryKv,parseSchema,parseUnlocks,achievementIcon} from '../desktop/steam-stats';
import {difficulty,percentText,type AchievementEvent} from '../src/achievement-types';
import {binaryKv,writeSchema,writeStats} from './steam-stats-fixture';
const START=1_800_000_000;
const row=(id:string,percent:number,extra={})=>({internal_name:id,localized_name:'Title '+id,localized_desc:'Do '+id,icon:id+'.jpg',icon_gray:id+'_g.jpg',hidden:false,player_percent_unlocked:String(percent),...extra});
async function setup(lists:Record<string,any[]>={},options:{account?:()=>string;games?:{appId:string;name:string}[];credentials?:any;player?:()=>any}={}){
 const root=await mkdtemp(path.join(os.tmpdir(),'ember-achievements-')),events:AchievementEvent[]=[],requests:string[]=[];
 const create=()=>new AchievementTracker(path.join(root,'data'),{roots:()=>[path.join(root,'missing'),root],account:async()=>options.account?.()??'7',games:()=>options.games??[],
  credentials:async()=>options.credentials,now:()=>START*1000,changed:()=>{},onEvents:e=>events.push(...e),
  get:async url=>{requests.push(url);if(url.includes('GetItems')){const {ids}=JSON.parse(new URL(url).searchParams.get('input_json')!);return {response:{store_items:ids.map(({appid}:any)=>({appid,success:1,assets:{asset_url_format:`steam/apps/${appid}/${'${FILENAME}'}?t=1`,library_capsule:'abc/cover.jpg'}}))}};}if(url.includes('GetPlayerAchievements'))return options.player!();const id=new URL(url).searchParams.get('appid')!;if(!lists[id])throw Error('offline');return {response:{achievements:lists[id]}};}});
 return {root,events,requests,create,tracker:create()};
}
const label=(events:AchievementEvent[])=>events.map(e=>e.kind==='everflame'?'EVERFLAME':e.item.id);

test('achievement registration includes Steam-linked games installed from non-Steam sources',()=>{
 assert.deepEqual(achievementGames([
  {steamId:'10',name:'Steam install'},
  {steamId:'20',name:'Downloaded repack'},
  {name:'Unlinked local game'},
  {steamId:'../invalid',name:'Invalid identity'},
 ]),[{appId:'10',name:'Steam install'},{appId:'20',name:'Downloaded repack'}]);
});

test('binary Steam stats decode achievement names, secrets and the 32nd bit; damaged files are rejected',()=>{
 const bytes=binaryKv({'10':{gamename:'Fixture',stats:{'4':{bits:{'31':{name:'LAST',bit:31,display:{name:{english:'Last'},desc:'Plain',hidden:'1',icon:'../evil.jpg'}}}}}}});
 const schema=parseSchema(bytes,'10');
 assert.equal(schema.name,'Fixture');assert.equal(schema.items[0].hidden,true);assert.equal(schema.items[0].description,'Plain');assert.equal(schema.items[0].icon,undefined);
 assert.deepEqual([...parseUnlocks(binaryKv({cache:{'4':{data:1<<31,AchievementTimes:{'31':55}}}}),schema.bits)],[['LAST',55]]);
 assert.throws(()=>parseBinaryKv(bytes.subarray(0,bytes.length-9)));
 assert.equal(achievementIcon('10','a.jpg"onerror'),undefined);
});
test('difficulty follows the share of players and never invents a rating',()=>{
 assert.deepEqual([80,50,20,5,1,0.4,undefined].map(p=>difficulty(p).key),['easy','easy','medium','hard','veryhard','brutal','unrated']);
 assert.equal(percentText(0.04),'<0.1%');assert.equal(percentText(undefined),'No data');
});
test('old unlocks register silently; only new ones pop up, once, oldest first',async()=>{
 const {root,events,tracker,create}=await setup({'10':[row('A',70),row('B',12),row('C',3),row('D',1)]});
 await writeSchema(root,'10',['A','B','C','D']);await writeStats(root,'7','10',{0:START-5000});
 await tracker.load();await tracker.scan();assert.equal(events.length,0);assert.equal(tracker.overview().games[0].unlocked,1);
 await writeStats(root,'7','10',{0:START-5000,1:START+20,2:START+10});
 await Promise.all([tracker.scan(),tracker.scan()]);await tracker.scan();
 assert.deepEqual(label(events),['C','B']);
 const first=events[0];assert.equal(first.kind==='achievement'&&first.item.percent,3);assert.equal(first.game,'Game 10');
 const again=create();await again.load();await again.scan();assert.equal(events.length,2);assert.equal(again.overview().games[0].unlocked,3);
});
test('the final achievement pops first, then a single Everflame that survives later DLC',async()=>{
 const lists={'10':[row('A',70),row('B',2)]};const {root,events,tracker}=await setup(lists);
 await writeSchema(root,'10',['A','B']);await writeStats(root,'7','10',{0:START-9});await tracker.scan();
 await writeStats(root,'7','10',{0:START-9,1:START+5});await tracker.scan();
 assert.deepEqual(label(events),['B','EVERFLAME']);const flame=events[1];assert.ok(flame.kind==='everflame'&&flame.total===2&&flame.rarest===2);
 lists['10'].push(row('DLC',1));await tracker.detail('10',true);const detail=await tracker.detail('10');
 assert.equal(detail.total,3);assert.equal(detail.unlocked,2);assert.equal(detail.everflame,START+5);await tracker.scan();assert.equal(events.length,2);
});
test('an outdated local list cannot award an Everflame early',async()=>{
 const {root,events,tracker}=await setup({'10':[row('A',70),row('B',2),row('NEW',1)]});
 await writeSchema(root,'10',['A','B']);await writeStats(root,'7','10',{0:START+1,1:START+5});await tracker.scan();
 assert.deepEqual(label(events),['A','B']);assert.equal((await tracker.detail('10')).everflame,undefined);
});
test('games finished before Ember get their Everflame without a pop-up',async()=>{
 const {root,events,tracker}=await setup({'10':[row('A',70)]});
 await writeSchema(root,'10',['A']);await writeStats(root,'7','10',{0:START-100});await tracker.scan();await tracker.registerAll(0);
 assert.equal(tracker.overview().games[0].everflame,START-100);assert.deepEqual(events,[]);
});
test('store pages list any game with its secrets marked, without joining the player totals',async()=>{
 const {tracker,requests}=await setup({'252490':[row('S',28,{hidden:true}),row('OLD',5,{archived:true})],'20':[row('X',9)],'30':[]},{games:[{appId:'20',name:'Owned'},{appId:'30',name:'None'}]});
 const store=await tracker.detail('252490');assert.equal(store.items.length,1);assert.equal(store.items[0].hidden,true);assert.equal(store.items[0].description,'Do S');assert.equal(store.unlocked,0);
 await tracker.registerAll(0);assert.deepEqual(tracker.overview().games.map(g=>g.name),['Owned']);assert.match(tracker.overview().games[0].cover!,/apps\/20\/abc\/cover\.jpg/);
 const count=requests.length;await tracker.registerAll(0);await tracker.detail('252490');assert.equal(requests.length,count);
 await assert.rejects(tracker.detail('../x'));assert.match((await tracker.detail('99')).message!,/couldn't be reached/);
});
test('accounts keep separate progress and Steam Web API answers only apply to their own account',async()=>{
 let account='7';const steamId=String(76561197960265728n+7n);
 const {root,events,tracker}=await setup({'10':[row('A',70),row('B',2)]},{account:()=>account,credentials:{steamId,key:'k'},player:()=>({playerstats:{success:true,achievements:[{apiname:'A',achieved:1,unlocktime:START+3},{apiname:'B',achieved:0,unlocktime:0}]}})});
 await writeSchema(root,'10',['A','B']);await writeStats(root,'7','10',{});await tracker.scan();
 await tracker.syncOnline('10');await tracker.syncOnline('10');assert.deepEqual(label(events),['A']);
 await writeStats(root,'7','10',{0:START+3});await tracker.scan();assert.equal(events.length,1);
 account='8';await tracker.scan();assert.equal(tracker.overview().games[0].unlocked,0);await tracker.syncOnline('10');assert.equal(tracker.overview().games[0].unlocked,0);
});
test('public lists are validated before use',()=>{
 assert.throws(()=>parsePublicAchievements({},'10'));assert.throws(()=>parsePublicAchievements({response:{achievements:'x'}},'10'));
 assert.equal(parsePublicAchievements({response:{achievements:[{internal_name:'A',player_percent_unlocked:'900'},{internal_name:'A'},{}]}},'10')[0].percent,100);
});
