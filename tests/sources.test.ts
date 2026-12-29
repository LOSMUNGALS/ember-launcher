import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSourceFeed,importSourceJson,sourceKey} from '../desktop/sources';
import {packageMatches,downloadOptions} from '../src/package-matching';
import {purgeLegacyState,purgeLegacyLibrary} from '../desktop/legacy-cleanup';
import {initialState} from '../desktop/state';
import type {Game} from '../src/types';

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
test('only verified Ember feeds are accepted; download lists, magnets and file hosts are rejected',()=>{
 const magnet='magnet:?xt=urn:btih:'+'a'.repeat(40);
 assert.throws(()=>parseSourceFeed({name:'List',downloads:[{title:'Game',uris:[magnet,'https://example.com/file']}]}),/Ember package feed/);
 assert.throws(()=>parseSourceFeed([{name:'Game',magnet}]),/Ember package feed/);
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{sha256:''}))),/SHA-256/);
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{url:magnet}))));
 assert.throws(()=>parseSourceFeed(feed(pkg('a','Game',{authorization:undefined}))),/License/);
});
test('source import distinguishes descriptors from feeds',()=>{
 const descriptors=importSourceJson({sources:[{name:'Source',source_url:'https://example.com/a.json'}]});
 assert.equal(descriptors[0].packages.length,0);
 const imported=importSourceJson(feed(pkg('a','Fixture')));
 assert.equal(imported[0].name,'Fixture');assert.equal(imported[0].localSnapshot,true);assert.equal(imported[0].packages.length,1);
 assert.equal(sourceKey('https://example.com/a.json?utm_source=chatgpt.com'),'https://example.com/a.json');
});
test('upgrading removes catalogs, torrent/host jobs and catalog-only bookmarks left by older versions',()=>{
 const data:any=initialState();
 const job=(id:string,extra:any={})=>({id,package:{...pkg('p'+id,'Game'),...extra},sourceId:'s',status:'paused',downloaded:0,total:1,speed:0,averageSpeed:0,created:'',updated:'',destination:'C:/x',attempts:0,priority:0,verified:false});
 data.sources=[{id:'default-abc',packages:[]},{id:'bundled',bundledRevision:4,packages:[]},{id:'imported',packages:[{transport:'torrent'}]},{id:'mine',packages:[pkg('a','Mine')]}];
 data.downloads=[job('1',{transport:'torrent'}),job('2',{transport:'host'}),{...job('3'),status:'external'},job('4')];
 data.catalog={'feed-1':{},'chart-1':{},'10':{}};
 data.defaultSourcesVersion=4;data.preferences.torrentNatTraversal=true;
 assert.equal(purgeLegacyState(data),true);
 assert.deepEqual(data.sources.map((s:any)=>s.id),['mine']);
 assert.deepEqual(data.downloads.map((j:any)=>j.id),['4']);
 assert.deepEqual(Object.keys(data.catalog).sort(),['10','chart-1']);
 assert.equal(data.defaultSourcesVersion,undefined);assert.equal(data.preferences.torrentNatTraversal,undefined);
 assert.equal(purgeLegacyState(data),false);
 const game=(id:string,extra:Partial<Game>)=>({id,name:id,executable:'',args:[],store:'local',platform:'native',seconds:0,description:'',added:'',...extra}) as Game;
 const kept=purgeLegacyLibrary([game('bookmark',{catalogId:'feed-1',saved:true}),game('installed',{catalogId:'feed-2',executable:'C:/g/Game.exe',installed:true}),game('steam',{store:'steam',steamId:'10'})]);
 assert.deepEqual(kept.map(g=>g.id),['installed','steam']);assert.equal(kept[0].catalogId,undefined,'No link to a listing that is gone');
 const used=purgeLegacyLibrary([game('played',{catalogId:'feed-1',seconds:360000,installed:false}),game('favorite',{catalogId:'feed-2',favorite:true,installed:false}),game('sorted',{catalogId:'feed-3',collections:['RPG'],installed:false}),game('saved',{catalogId:'feed-4',saved:true,installed:false})]);
 assert.deepEqual(used.map(g=>g.id),['played','favorite','sorted'],'Playtime and organization survive the upgrade');assert.deepEqual(purgeLegacyLibrary(used),used);
});
test('an installed game keeps the record Uninstall needs',()=>{
 const data:any=initialState(),job=(id:string,extra:any)=>({id,status:'completed',total:0,destination:'C:/Downloads',package:{id,title:id,transport:'torrent'},...extra});
 data.downloads=[job('a',{installedGameId:'g1'}),job('b',{}),job('c',{status:'external',installedGameId:'g2'})];
 assert.equal(purgeLegacyState(data),true);assert.deepEqual(data.downloads.map((j:any)=>[j.id,j.status,j.installedGameId,j.package.transport,j.total]),[['a','completed','g1',undefined,1],['c','completed','g2',undefined,1]]);
 assert.ok(data.downloads[0].package.authorization.license);assert.equal(purgeLegacyState(data),false);
});
