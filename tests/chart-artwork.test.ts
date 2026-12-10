import test from 'node:test';
import assert from 'node:assert/strict';
import {chartSnapshot} from '../desktop/chart-snapshots';
import {matchSteamTitle,lookupTitle} from '../desktop/title-match';
import {CatalogService} from '../desktop/catalog';
import {StateStore} from '../desktop/state';
test('charts retain original ranks while excluding consoles and hardware',()=>{
 for(const kind of ['coming','top'] as const){const rows=chartSnapshot(kind);const count=kind==='coming'?99:96;assert.equal(rows.length,count);assert.equal(new Set(rows.map(r=>r.chartRank)).size,count);assert.equal(rows[0].chartRank,1);assert.equal(rows.at(-1)?.chartRank,100);assert.ok(rows.every(r=>r.productType!=='hardware'));}
 assert.ok(chartSnapshot('top').every(r=>!['Steam Machine','Steam Deck','Steam Controller'].includes(r.title)));
 assert.equal(chartSnapshot('coming')[0].steamAppId,'1422450');
 assert.ok(chartSnapshot('coming').filter(r=>r.portrait).length>=89);
});
test('title matching strips release noise but refuses ambiguous titles and sequels',()=>{
 assert.equal(lookupTitle('A Hat in Time Ultimate Edition.2024.1'),'A Hat in Time');
 assert.equal(lookupTitle('A Little to the Left Build.14590954 MULTi11'),'A Little to the Left');
 const app=(name:string,id:number)=>({name,id,type:'app'});
 assert.equal(matchSteamTitle('A Hat in Time Ultimate Edition',[app('A Hat in Time',10)])?.id,10);
 assert.equal(matchSteamTitle('Portal',[app('Portal 2',20)]),undefined);
 assert.equal(matchSteamTitle('Deadlock',[app('Deadlock',1),app('DeadLock',2)]),undefined);
 assert.equal(matchSteamTitle('God of War Ragnarok',[app('God of War Ragnarök',1593500)])?.id,1593500);
 assert.equal(matchSteamTitle('Abathor + Bonus Soundtrack',[app('Abathor',10)])?.id,10);
 assert.equal(matchSteamTitle('11F + Windows 7 Fix',[app('11F',11)])?.id,11);
 assert.equal(matchSteamTitle('13 Sentinels: Aegis Rim,',[app('13 Sentinels: Aegis Rim',12)])?.id,12);
 assert.equal(matchSteamTitle('Portal + DLC',[app('Portal 2',20)]),undefined);
 assert.equal(matchSteamTitle('A Game About Digging A Hole',[app('A Game About Digging A Hole™',3244220)])?.id,3244220);
 assert.equal(matchSteamTitle('City Game Studio',[app('City Game Studio: Your Game Dev Adventure Begins',726840)])?.id,726840);
});
test('Coming Soon pagination and Top Sellers retain supplied snapshots when offline',async()=>{
 const store=new StateStore('unused');store.save=async()=>{};
 const service=new CatalogService(store,async()=>{throw Error('offline');});
 const ids:string[]=[];
 for(let page=0;page<5;page++){const result=await service.search('coming','',page);ids.push(...result.games.map(g=>g.appId));assert.equal(result.hasMore,page<4);assert.match(result.source,/snapshot/);}
 assert.equal(ids.length,99);assert.equal(new Set(ids).size,99);
 const rankings=await service.refreshRankings();assert.equal(rankings.ids.length,96);assert.match(rankings.source,/snapshot/);assert.equal(rankings.region,'Global');
});

