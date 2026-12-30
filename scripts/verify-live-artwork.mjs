import {electron} from "./authenticated-electron.mjs";
import {mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const root=await mkdtemp(path.join(os.tmpdir(),'ember-live-art-'));
const entries=[['327410','A Bird Story'],['253230','A Hat in Time'],['1969080','A Building Full of Cats']];
await writeFile(path.join(root,'library.json'),JSON.stringify({version:1,games:entries.map(([id,name])=>({id:'steam-'+id,steamId:id,name,executable:'',args:[],store:'steam',platform:'native',seconds:0,description:'',added:new Date().toISOString(),installed:false,owned:true})),settings:{wine:'',prefix:'',graphics:'default'}}));
await writeFile(path.join(root,'ember2.json'),JSON.stringify({preferences:{region:'US',concurrency:2,minimumPositive:0,minimumReviews:10,catalogUrl:''},sources:[{id:'art-fixture',name:'Artwork regression',description:'',url:'https://example.com',enabled:true,localSnapshot:true,packages:entries.map(([id,title])=>({id,gameId:id,title}))}],catalog:{},ownership:{ids:entries.map(e=>e[0])},downloads:[]}));
const env={...process.env,EMBER_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch(process.env.EMBER_TEST_EXECUTABLE?{executablePath:path.resolve(process.env.EMBER_TEST_EXECUTABLE),args:[],env}:{args:['.'],env});
try{
 const page=await app.firstWindow();await page.locator('.v2-app').waitFor();await page.setViewportSize({width:1500,height:1000});
 // Every picture of every list page, scrolled through to the end.
 const boxes='.card-image,.capsule-art,.charts-art,.genre-tiles button,.podium button,.soon-lead article,.jump-open';
 for(const tab of ['Library','Home','All Games','Coming Soon','Top Sellers']){
  await page.locator('nav').getByTitle(tab,{exact:true}).click();await page.waitForFunction(b=>document.querySelectorAll(b).length>=3,boxes,{timeout:30000});
  if(tab==='Coming Soon'||tab==='Top Sellers')await page.waitForFunction(b=>document.querySelectorAll(b).length>=90,boxes,{timeout:30000});
  await page.evaluate(async()=>{const m=document.querySelector('.v2-main');for(let y=0;y<m.scrollHeight;y+=700){m.scrollTo({top:y});await new Promise(r=>setTimeout(r,60));}for(const i of document.images)i.loading='eager';});
  await page.waitForFunction(b=>[...document.querySelectorAll(b)].every(e=>{const i=e.querySelector('img');return i&&i.complete&&i.naturalWidth>0;}),boxes,{timeout:25000});
  console.log('PASS:',tab,await page.locator(boxes).count(),'pictures loaded');
 }
}finally{await app.close();}
