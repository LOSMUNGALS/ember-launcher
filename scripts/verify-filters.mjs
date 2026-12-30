import {electron} from './authenticated-electron.mjs';
import {mkdir,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
await mkdir('.test-data',{recursive:true});await mkdir('artifacts',{recursive:true});
const root=await mkdtemp(path.resolve('.test-data/filters-'));
const env={...process.env,EMBER_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({args:['.'],env});
try{
 const page=await app.firstWindow();await page.locator('.v2-app').waitFor();
 await app.evaluate(({ipcMain})=>{
  const original=ipcMain._invokeHandlers.get('ember2');
  const game=(id,genre)=>({appId:String(id),title:genre+' fixture '+id,cover:'',banner:'',screenshots:[],description:'Fixture',developers:[],publishers:[],genres:[genre],tags:[],platforms:['windows'],comingSoon:false,releaseDate:'2025',releaseTimestamp:Date.UTC(2025,6,1),reviews:{total:2000,positive:1900,summary:'Positive'},content:'allowed',updated:new Date().toISOString()});
  const loaded=Array.from({length:24},(_,i)=>game(900001+i,'Action'));
  const cached=game(900100,'Strategy'),more=game(900101,'Strategy'),plain={...game(900102,'Strategy'),appId:'fixture-plain',title:'Nameless fixture',portrait:undefined};
  globalThis.filterCatalogCalls=0;ipcMain.removeHandler('ember2');
  ipcMain.handle('ember2',async(event,type,p={})=>{
   if(type==='catalog'){globalThis.filterCatalogCalls++;return {games:p.page?[more,plain]:loaded,hasMore:!p.page,source:'Isolated filtering fixture'};}
   const result=await original(event,type,p);
   if(type==='snapshot')for(const m of [...loaded,cached])result.state.catalog[m.appId]=m;
   return result;
  });
 });
 await page.locator('nav').getByTitle('All Games',{exact:true}).click();await page.getByRole('tab',{name:'Popular',exact:true}).click();
 const count=()=>page.locator('.v2-card:not(.waiting)').count();
 // The list pages by itself and ends; a review filter works on what is loaded, without asking again.
 await page.waitForFunction(()=>document.querySelectorAll('.v2-card:not(.waiting)').length===24);await page.evaluate(()=>document.querySelector('.v2-main').scrollTo({top:99999}));
 await page.waitForFunction(()=>document.querySelectorAll('.v2-card:not(.waiting)').length===25);assert.equal(await app.evaluate(()=>globalThis.filterCatalogCalls),2);
 await page.waitForFunction(()=>!document.querySelector('.infinite-loader'));
 await page.getByLabel('Minimum rating',{exact:true}).selectOption('90');assert.equal(await count(),25);
 await app.evaluate(()=>{globalThis.filterCatalogCalls=0;});await page.getByLabel('Minimum rating',{exact:true}).selectOption('0');await page.waitForTimeout(400);assert.equal(await app.evaluate(()=>globalThis.filterCatalogCalls),0);
 // A game no store knows is named in its own list instead of taking a grey tile.
 assert.match(await page.locator('.plain-names summary').innerText(),/1 more without store artwork/);await page.locator('.plain-names summary').click();await page.getByRole('button',{name:'Nameless fixture'}).waitFor();
 console.log('PASS: the popular list pages to its end; review filters make no requests; entries without artwork are listed by name.');
}finally{await app.close();}
