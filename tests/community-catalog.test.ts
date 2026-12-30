import test from 'node:test';
import assert from 'node:assert/strict';
import {communityCatalog,refreshOfficialArtwork} from '../desktop/community-catalog';
import {importSourceJson} from '../desktop/sources';

test('enabled community feeds create unique discoverable games with official store links',()=>{
 const [source]=importSourceJson({name:'fixture',downloads:[
  {title:'Bloodborne: GOTY Free Download (Recompiled)',uris:['https://example.com/bloodborne']},
  {title:'Bloodborne Game of the Year Edition',uris:['https://example.com/bloodborne-2']},
  {title:'God of War III Remastered Free Download',uris:['https://example.com/gow']},
 ]});
 const games=communityCatalog([{...source,enabled:true}]);
 assert.equal(games.length,2);
 const bloodborne=games.find(game=>game.title==='Bloodborne');
 assert.equal(bloodborne?.origin,'community');
 assert.equal(bloodborne?.purchaseUrl,'https://www.playstation.com/en-us/games/bloodborne/');
 assert.equal(games.find(game=>game.title==='God of War III Remastered')?.purchaseUrl,'https://www.playstation.com/en-us/games/god-of-war-iii-remastered/');
 assert.equal(communityCatalog([{...source,enabled:false}]).length,0);
});

test('community artwork refresh only updates the supplied PlayStation entries',()=>{
 const [source]=importSourceJson({name:'fixture',downloads:[
  {title:'Bloodborne',uris:['https://example.com/bloodborne']},
  {title:'A local game',uris:['https://example.com/local']},
 ]});
 const catalog=Object.fromEntries(communityCatalog([{...source,enabled:true}]).map(game=>[game.appId,game]));
 for(const game of Object.values(catalog))game.cover=game.portrait=game.banner='./old-cover.png';
 assert.equal(refreshOfficialArtwork(catalog),1);
 assert.equal(Object.values(catalog).find(game=>game.title==='Bloodborne')?.cover,'./bloodborne.jpg');
 assert.equal(Object.values(catalog).find(game=>game.title==='A local game')?.cover,'./old-cover.png');
});
