import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
type Node={[key:string]:Node|string|number};
/** Writes the binary KeyValues layout Steam uses, so tests need no real Steam files. */
export function binaryKv(node:Node):Buffer{
 const parts:Buffer[]=[];
 for(const [key,value] of Object.entries(node)){
  const name=Buffer.from(key+'\0');
  if(typeof value==='string')parts.push(Buffer.from([1]),name,Buffer.from(value+'\0'));
  else if(typeof value==='number'){const n=Buffer.alloc(4);n.writeInt32LE(value|0);parts.push(Buffer.from([2]),name,n);}
  else parts.push(Buffer.from([0]),name,binaryKv(value));
 }
 return Buffer.concat([...parts,Buffer.from([8])]);
}
export async function writeSchema(root:string,app:string,names:string[],hidden:string[]=[]){
 const folder=path.join(root,'appcache','stats');await mkdir(folder,{recursive:true});
 const bits=Object.fromEntries(names.map((name,bit)=>[String(bit),{name,display:{name:{english:'Title '+name,german:'Titel'},desc:{english:'Do '+name},hidden:hidden.includes(name)?'1':'0',icon:name+'.jpg',icon_gray:name+'_g.jpg'},bit}]));
 await writeFile(path.join(folder,`UserGameStatsSchema_${app}.bin`),binaryKv({[app]:{gamename:'Game '+app,stats:{'1':{type:'ACHIEVEMENTS',bits}}}}));
}
export async function writeStats(root:string,account:string,app:string,unlocked:Record<number,number>){
 const folder=path.join(root,'appcache','stats');await mkdir(folder,{recursive:true});
 const data=Object.keys(unlocked).reduce((sum,bit)=>sum|(1<<Number(bit)),0);
 await writeFile(path.join(folder,`UserGameStats_${account}_${app}.bin`),binaryKv({cache:{crc:1,PendingChanges:0,'1':{data,AchievementTimes:unlocked as any}}}));
}
