import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSourceFeed,importSourceJson,sourceKey,bundledSources,upgradeBundledSources} from '../desktop/sources';
import {packageMatches,downloadOptions} from '../src/package-matching';
import {restoreLegacyDownloads,purgeLegacyLibrary} from '../desktop/legacy-cleanup';
import {initialState} from '../desktop/state';
import type {Game} from '../src/types';
import {mkdtemp,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const sha='a'.repeat(64);
const pkg=(id:string,title:string,extra:Record<string,unknown>={})=>({id,gameId:id,title,version:'1.0',type:'drm-free',platforms:['windows'],bytes:1024,url:'https://example.com/'+id+'.zip',sha256:sha,filename:id+'.zip',install:{method:'zip',executable:'Game.exe'},authorization:{license:'Publisher licence',distribution:'Permitted by the publisher',url:'https://example.com/licence'},...extra});
const feed=(...packages:any[])=>({version:1,id:'fixture',name:'Fixture',packages});
const source=(...packages:any[])=>({id:'fixture',url:'https://example.com/feed.json',enabled:true,...parseSourceFeed(feed(...packages))});

test('dotted release versions match their base game without swallowing sequels',()=>{
 const s=source(pkg('a','Funnel Runners 0.34.28'),pkg('b','Ore Factory Squad 1.0.4'),pkg('c','Ore Factory Squad 1.0.2'),pkg('d','A Game About Chopping Trees 1.0.0.2'));
 assert.equal(downloadOptions([s],undefined,'Funnel Runners','win32').length,1);
 assert.equal(downloadOptions([s],undefined,'Ore Factory Squad','win32').length,2);
 assert.equal(downloadOptions([s],undefined,'A Game About Chopping Trees','win32').length,1);
 assert.equal(packageMatches({...s.packages[0],title:'Portal 2 1.0.4'},undefined,'Portal'),false);
 assert.equal(packageMatches({...s.packages[0],title:'Portal 2 1.0.4'},undefined,'Portal 2'),true);
 assert.equal(packageMatches({...s.packages[0],steamAppId:'620'},'400','Funnel Runners'),false);
});
test('release matching accepts patch and hotfix suffixes without matching sequels',()=>{
 const p=source(pkg('a','Enshrouded (Patch #13 - Hotfix #35 v0.9)')).packages[0];
 assert.equal(packageMatches(p,undefined,'Enshrouded'),true);
 assert.equal(packageMatches({...p,title:'Enshrouded 2'},undefined,'Enshrouded'),false);
 assert.equal(packageMatches({...p,title:'River God: Enshrouded Current'},undefined,'Enshrouded'),false);
});
test('download options respect enabled sources and the native platform',()=>{
 const s=source(pkg('a','Fixture Game'));
 assert.equal(downloadOptions([s],undefined,'Fixture Game','win32').length,1);
 assert.equal(downloadOptions([{...s,enabled:false}],undefined,'Fixture Game','win32').length,0);
 assert.equal(downloadOptions([s],undefined,'Fixture Game','darwin').length,0);
});
test('verified publisher feeds retain strict hash and authorization validation',()=>{
 assert.throws(()=>parseSourceFeed({downloads:[]}),/valid name/);
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{sha256:''}))),/SHA-256/);
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{url:'magnet:?xt=urn:btih:'+'a'.repeat(40)}))));
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{authorization:undefined}))),/License/);
});
test('older JSON catalogs retain supported magnets and HTTPS host links without inventing verification',()=>{
 const magnet='magnet:?xt=urn:btih:'+'a'.repeat(40)+'&dn=Fixture&tr='+encodeURIComponent('udp://tracker.example.com:1337/announce');
 const parsed=parseSourceFeed({name:'Old source',downloads:[{title:'Fixture v1.2',fileSize:'2 GB',uris:[magnet,'https://example.com/file']} ]});
 assert.equal(parsed.legacyCommunity,true);assert.equal(parsed.packages.length,2);
 assert.equal(parsed.packages[0].transport,'torrent');assert.equal(parsed.packages[0].sha256,'');assert.equal(parsed.packages[0].bytes,0);
 assert.equal(parsed.packages[1].transport,'host');assert.equal(parsed.packages[1].url,'https://example.com/file');
 assert.equal(packageMatches(parsed.packages[0],undefined,'Fixture'),true);
});
test('all seven bundled catalogs load and match titles for the download picker',async()=>{
 const sources=await bundledSources(path.resolve('data/catalogs'));
 assert.deepEqual(sources.map(s=>s.name),['SteamRip','FitGirl','onlinefix','DODI','GOG','KaOsKrew','Kazumi']);
 assert.ok(sources.every(s=>s.enabled&&s.packages.length>1000));
 assert.ok(sources.every(s=>s.bundledRevision===7&&s.replaceBundledPackages));
 assert.ok(downloadOptions(sources,undefined,'Enshrouded','win32').length>0);
});
test('current catalog revision restores missing feeds without replacing source choices or saved releases',async()=>{
 const supplied=await bundledSources(path.resolve('data/catalogs'));
 const existing={...supplied[0],id:'saved-steamrip-id',enabled:false,packages:[...supplied[0].packages,{id:'saved-old-release'} as any]};
 const restored=upgradeBundledSources([existing],supplied,6);
 assert.deepEqual(restored.map(s=>s.name),['SteamRip','FitGirl','onlinefix','DODI','GOG','KaOsKrew','Kazumi']);
 assert.equal(restored[0].id,'saved-steamrip-id');
 assert.equal(restored[0].enabled,false);
 assert.ok(restored[0].packages.some(p=>p.id==='saved-old-release'));
 assert.ok(restored.every(s=>s.packages.length>1000));
});
test('catalog replacement revision removes stale releases but preserves choices and custom sources',async()=>{
 const supplied=await bundledSources(path.resolve('data/catalogs'));
 const template=supplied.find(s=>s.name==='SteamRip')!;
 const old={...template,id:'saved-steamrip-id',enabled:false,bundledRevision:6,packages:[{id:'stale-release'} as any]};
 const incoming={...template,bundledRevision:7,replaceBundledPackages:true,packages:[{id:'current-release'} as any]};
 const custom={...template,id:'custom-source',name:'My source',url:'https://example.com/custom.json',packages:[{id:'custom-release'} as any]};
 const result=upgradeBundledSources([old,custom],[incoming],6);
 assert.equal(result[0].id,'saved-steamrip-id');assert.equal(result[0].enabled,false);
 assert.deepEqual(result[0].packages.map(p=>p.id),['current-release']);
 assert.ok(result.some(s=>s.id==='custom-source'&&s.packages.some(p=>p.id==='custom-release')));
});
test('bundled refresh keeps disabled choices and remembered package records while restoring missing sources',()=>{
 const base={id:'old-id',name:'SteamRip',url:'https://example.com/steamrip.json',enabled:false,description:'',packages:[{id:'saved'} as any],bundledRevision:4};
 const incoming={...base,id:'new-id',enabled:true,packages:[{id:'new'} as any],bundledRevision:5};
 const other={...incoming,id:'other-id',name:'New source',url:'https://example.com/new.json',packages:[]};
 const result=upgradeBundledSources([base],[incoming,other],4);
 assert.deepEqual(result.map(s=>s.id),['old-id','other-id']);assert.equal(result[0].enabled,false);
 assert.deepEqual(result[0].packages.map(p=>p.id),['new','saved']);
 assert.deepEqual(upgradeBundledSources([], [other], 5), [], 'a source removed after migration stays removed');
});
test('source import distinguishes descriptors from feeds',()=>{
 const descriptors=importSourceJson({sources:[{name:'Source',source_url:'https://example.com/a.json'}]});
 assert.equal(descriptors[0].packages.length,0);
 const imported=importSourceJson(feed(pkg('a','Fixture')));
 assert.equal(imported[0].name,'Fixture');assert.equal(imported[0].localSnapshot,true);assert.equal(imported[0].packages.length,1);
 assert.equal(sourceKey('https://example.com/a.json?utm_source=chatgpt.com'),'https://example.com/a.json');
});
test('restoring old backup recovers community catalogs and torrent/host records without replacing new data',async()=>{
 const data:any=initialState();
 const job=(id:string,extra:any={})=>({id,package:{...pkg('p'+id,'Game'),...extra},sourceId:'s',status:'paused',downloaded:0,total:1,speed:0,averageSpeed:0,created:'',updated:'',destination:'C:/x',attempts:0,priority:0,verified:false});
 data.sources=[{id:'new-feed',name:'Current feed',url:'https://example.com/current.json',packages:[]}];
 data.downloads=[job('4')];data.catalog={'10':{}};
 const oldSources=[{id:'default-abc',name:'Old provider',url:'https://example.com/old.json',packages:[{id:'old-package',transport:'torrent'}]},{id:'imported',name:'Imported',url:'https://example.com/import.json',packages:[{id:'other-package',transport:'host'}]}];
 const oldJobs=[job('1',{transport:'torrent'}),job('2',{transport:'host'}),{...job('3'),status:'external'}];
 const backup=path.join(await mkdtemp(path.join(os.tmpdir(),'ember-legacy-')),'ember2.json.before-2.0');
 await writeFile(backup,JSON.stringify({sources:oldSources,downloads:oldJobs,preferences:{torrentNatTraversal:true}}));
 assert.equal(await restoreLegacyDownloads(data,backup),true);
 assert.deepEqual(data.sources.map((s:any)=>s.id),['new-feed','default-abc','imported']);
 assert.deepEqual(data.downloads.map((j:any)=>j.id),['4','1','2','3']);
 assert.equal(data.catalog['10']!==undefined,true);assert.equal(data.preferences.torrentNatTraversal,true);
 assert.equal(await restoreLegacyDownloads(data,backup),false,'second restore is idempotent');
 const game=(id:string,extra:Partial<Game>)=>({id,name:id,executable:'',args:[],store:'local',platform:'native',seconds:0,description:'',added:'',...extra}) as Game;
 const kept=purgeLegacyLibrary([game('bookmark',{catalogId:'feed-1',saved:true}),game('installed',{catalogId:'feed-2',executable:'C:/g/Game.exe',installed:true}),game('steam',{store:'steam',steamId:'10'})]);
 assert.deepEqual(kept.map(g=>g.id),['installed','steam']);assert.equal(kept[0].catalogId,undefined,'No link to a listing that is gone');
 const used=purgeLegacyLibrary([game('played',{catalogId:'feed-1',seconds:360000,installed:false}),game('favorite',{catalogId:'feed-2',favorite:true,installed:false}),game('sorted',{catalogId:'feed-3',collections:['RPG'],installed:false}),game('saved',{catalogId:'feed-4',saved:true,installed:false})]);
 assert.deepEqual(used.map(g=>g.id),['played','favorite','sorted'],'Playtime and organization survive the upgrade');assert.deepEqual(purgeLegacyLibrary(used),used);
});
