import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogCandidates } from '../src/catalog-view';
import type { CatalogGame } from '../src/v2types';

test('filtered discovery includes off-page cached metadata and deduplicates feed/chart identities',()=>{
 const game=(appId:string,extra:Partial<CatalogGame>={}):CatalogGame=>({appId,title:appId,cover:'',banner:'',screenshots:[],description:'',developers:[],publishers:[],genres:['Strategy'],tags:[],platforms:['windows'],comingSoon:false,releaseDate:'',content:'allowed',updated:'',...extra});
 const loaded=game('10'),cached=game('20'),chart=game('chart-20',{steamAppId:'20',discoveryList:'coming',comingSoon:true});
 const catalog={'10':loaded,'20':cached,'feed-20':cached,'chart-20':chart,hardware:game('hardware',{productType:'hardware'})};
 assert.deepEqual(catalogCandidates([loaded],catalog,'all',false),[loaded]);
 const filtered=catalogCandidates([loaded],catalog,'all',true);assert.equal(filtered.length,2);assert.ok(filtered.some(g=>(g.steamAppId||g.appId)==='20'));
 assert.deepEqual(catalogCandidates([],catalog,'coming',true),[]);
 assert.deepEqual(catalogCandidates([chart],catalog,'coming',true),[chart]);
});
