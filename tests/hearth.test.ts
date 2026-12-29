import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {nextBox,padFamily,Repeater,type Box} from '../src/spatial';
import {hearthZoom,listFolder,NewsReader,parseNews,powerCommand,readAttachment} from '../desktop/hearth';
import {CatalogService,parseCatalog} from '../desktop/catalog';
import {StateStore} from '../desktop/state';
const box=(left:number,top:number,width=100,height=100):Box=>({left,top,right:left+width,bottom:top+height});
test('directions follow rows and columns, never wrap, and reach shorter rows',()=>{
 const grid=[0,1,2,3,4,5,6].map(i=>box(i%4*120,Math.floor(i/4)*120));
 const go=(i:number,d:any)=>nextBox(grid[i],grid,d);
 assert.equal(go(0,'right'),1);assert.equal(go(1,'left'),0);assert.equal(go(1,'down'),5);assert.equal(go(5,'up'),1);assert.equal(go(3,'down'),6);
 assert.equal(go(3,'right'),-1);assert.equal(go(0,'up'),-1);assert.equal(go(6,'down'),-1);
});
test('moving down from a wide control starts at the left and scrolled-away items stay reachable',()=>{
 assert.equal(nextBox(box(0,0,1000,40),[box(600,60),box(300,60),box(0,60)],'down'),2);
 assert.equal(nextBox(box(0,0),[box(-120,0),box(0,120)],'left'),0);
 assert.equal(nextBox(box(0,0),[box(0,2000),box(400,500)],'down'),1);
});
test('held directions repeat after a pause; other buttons fire once',()=>{
 const r=new Repeater(400,100);assert.deepEqual([0,100,399,400,450,500].map(t=>r.press('down',true,t)),[true,false,false,true,false,true]);
 r.press('down',false,510);assert.equal(r.press('down',true,520),true);
 assert.deepEqual([0,900].map(t=>r.press('a',true,t,false)),[true,false]);
});
test('button pictures match the connected controller',()=>{
 assert.equal(padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'),'playstation');
 assert.equal(padFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'),'xbox');
 assert.equal(padFamily('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'),'nintendo');assert.equal(padFamily('Generic pad'),'xbox');
});
test('the interface scales to the screen and keeps small windows usable',()=>{
 assert.equal(hearthZoom(1920,1080),1.5);assert.equal(hearthZoom(3840,2160),3);assert.equal(hearthZoom(3440,1440),2);assert.equal(hearthZoom(720,540),0.75);
});
test('the file browser lists folders and only the wanted file types',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'ember-hearth-'));await mkdir(path.join(root,'Games'));await mkdir(path.join(root,'.hidden'));
 for(const f of ['game.EXE','notes.txt','Game 10.exe','Game 2.exe'])await writeFile(path.join(root,f),'x');
 const files=await listFolder(root,['exe'],[]);assert.deepEqual(files.folders.map(f=>f.name),['Games']);assert.deepEqual(files.files.map(f=>f.name),['Game 2.exe','Game 10.exe','game.EXE']);assert.equal(files.parent,path.dirname(root));
 assert.deepEqual((await listFolder(root,undefined,[])).files,[]);assert.equal((await listFolder(path.parse(root).root,[],[])).parent,'');
 const start=await listFolder(undefined,['exe'],[{name:'Here',path:root},{name:'Gone',path:path.join(root,'gone')}]);assert.equal(start.folders[0].name,'Here');assert.ok(!start.folders.some(f=>f.name==='Gone'));
 await assert.rejects(listFolder('relative',[],[]));await assert.rejects(listFolder(path.join(root,'nope'),[],[]));await assert.rejects(readAttachment(path.join(root,'notes.txt')));
});
test('announcements become readable text with a safe picture, balanced across games and cached',async()=>{
 const item=(gid:string,date:number,contents='[p]Hello [b]there[/b][/p]')=>({gid,title:'Post '+gid,date,contents});
 const [post]=parseNews({appnews:{newsitems:[item('1',5,'[carousel][img src="{STEAM_CLAN_IMAGE}/12/abc.png"][/img][/carousel][p]Big update[/p]')]}},'10','Game');
 assert.equal(post.image,'https://clan.akamai.steamstatic.com/images/12/abc.png');assert.equal(post.text,'Big update');
 assert.equal(parseNews({appnews:{newsitems:[item('1',5,'{STEAM_CLAN_IMAGE}/../../x.png hi')]}},'10','G')[0].image,undefined);assert.deepEqual(parseNews({},'10','G'),[]);
 let calls=0;const reader=new NewsReader(async url=>{calls++;const id=new URL(url).searchParams.get('appid');if(id==='30')throw Error('offline');return {appnews:{newsitems:id==='10'?[item('a',100),item('b',90)]:[item('c',50)]}};});
 const games=[{appId:'10',name:'Busy'},{appId:'20',name:'Quiet'},{appId:'30',name:'Down'}];
 assert.deepEqual((await reader.read(games)).map(n=>n.id),['a','c','b']);await reader.read(games);assert.equal(calls,4);
});
test('power commands are fixed per system',()=>{
 assert.deepEqual(powerCommand('shutdown','win32'),['shutdown.exe',['/s','/t','0']]);assert.deepEqual(powerCommand('restart','win32')[1][0],'/r');assert.throws(()=>powerCommand('sleep','linux'));
});
test('controller support is read from Steam, and offline pages survive the one-time refresh',async()=>{
 const parse=(extra:any)=>parseCatalog('10',{'10':{success:true,data:{type:'game',steam_appid:10,name:'T',...extra}}},null).controller;
 assert.equal(parse({categories:[{id:28}]}),'full');assert.equal(parse({controller_support:'full'}),'full');assert.equal(parse({categories:[{id:18}]}),'partial');assert.equal(parse({}),'none');
 const store=new StateStore('unused');store.save=async()=>{};const old=parseCatalog('10',{'10':{success:true,data:{type:'game',steam_appid:10,name:'Saved'}}},null);delete old.controller;
 store.data.catalog['10']={...old,artworkVersion:1,reviewsChecked:new Date().toISOString()};
 assert.equal((await new CatalogService(store,async()=>{throw Error('offline')}).detail('10')).title,'Saved');
});
