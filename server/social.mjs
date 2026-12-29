import {ApiError} from './errors.mjs';
import {imageData} from './feedback-validation.mjs';
// Profiles, friends and chat. Every query awaits, so the same code runs on the local
// SQLite file and on hosted Turso. Nothing here needs a multi-step transaction.
const fail=(status,message)=>{throw new ApiError(status,message);};
export const FILE_LIMIT=2*1024*1024,QUOTA=60*1024*1024,INVITE_WAIT=60000;
export const socialSchema=`
 CREATE TABLE IF NOT EXISTS profiles(userId INTEGER PRIMARY KEY REFERENCES users(id),bio TEXT NOT NULL DEFAULT '',accent TEXT NOT NULL DEFAULT '',sections TEXT NOT NULL DEFAULT '[]',visibility TEXT NOT NULL DEFAULT 'everyone',games TEXT NOT NULL DEFAULT '[]',days TEXT NOT NULL DEFAULT '{}',gamesUpdated INTEGER NOT NULL DEFAULT 0,avatar INTEGER NOT NULL DEFAULT 0,banner INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS profile_images(userId INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(userId,kind));
 CREATE TABLE IF NOT EXISTS friendships(low INTEGER NOT NULL REFERENCES users(id),high INTEGER NOT NULL REFERENCES users(id),requester INTEGER NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(low,high));
 CREATE TABLE IF NOT EXISTS blocks(userId INTEGER NOT NULL REFERENCES users(id),blockedId INTEGER NOT NULL REFERENCES users(id),PRIMARY KEY(userId,blockedId));
 CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,low INTEGER NOT NULL,high INTEGER NOT NULL,sender INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,body TEXT NOT NULL,meta TEXT NOT NULL DEFAULT '{}',created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS message_files(messageId INTEGER PRIMARY KEY REFERENCES messages(id),sender INTEGER NOT NULL,size INTEGER NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS chat_reads(userId INTEGER NOT NULL REFERENCES users(id),friendId INTEGER NOT NULL,lastRead INTEGER NOT NULL,PRIMARY KEY(userId,friendId));
 CREATE INDEX IF NOT EXISTS friendship_high ON friendships(high,status);
 CREATE INDEX IF NOT EXISTS message_chat ON messages(low,high,id);
 CREATE INDEX IF NOT EXISTS message_file_sender ON message_files(sender,messageId);`;
// Emails never leave these queries.
const NAME="CASE WHEN u.role='admin' THEN 'LOSMUNGALS' ELSE u.username END";
const PERSON=`u.id,${NAME} name,u.role,COALESCE(p.avatar,0) avatar,COALESCE(p.accent,'') accent`;
const text=(value,max,what)=>{if(value===undefined||value===null)return '';if(typeof value!=='string'||value.length>max)fail(400,`${what} can be up to ${max.toLocaleString('en')} characters.`);return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();};
const userId=value=>{const id=Number(value);if(!Number.isSafeInteger(id)||id<1)fail(400,'Choose a valid user.');return id;};
const count=(value,max)=>Number.isSafeInteger(value)&&value>=0?Math.min(value,max):0;
const pair=(a,b)=>a<b?[a,b]:[b,a];
export const riskyFile=name=>/\.(?:exe|msi|msp|msix|appx|bat|cmd|com|scr|pif|cpl|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|jar|lnk|reg|inf|url|iso|img|vhdx?|dmg|pkg|app|command|sh|dll|sys|chm|scf|application|gadget)[\s.]*$/i.test(name);
function validFile(value,voice){
 const name=typeof value?.name==='string'?value.name.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'_').trim().slice(-120):'';
 if(!name)fail(400,'Choose a file to send.');
 if(riskyFile(name))fail(400,'Programs, installers and scripts can’t be sent in chat.');
 if(typeof value.data!=='string'||value.data.length>FILE_LIMIT*1.4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value.data))fail(400,'Files can be up to 2 MB.');
 const bytes=Buffer.from(value.data,'base64');if(!bytes.length||bytes.length>FILE_LIMIT)fail(400,'Files can be up to 2 MB.');
 if(voice&&bytes.subarray(0,4).toString('hex')!=='1a45dfa3')fail(400,'This voice message could not be read.');
 const hex=bytes.subarray(0,12).toString('hex'),image=hex.startsWith('89504e470d0a1a0a')?'image/png':hex.startsWith('ffd8ff')?'image/jpeg':/^474946383[79]61/.test(hex)?'image/gif':hex.startsWith('52494646')&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':undefined;
 return {name,data:value.data,size:bytes.length,image};
}
function validSections(value){
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>8)fail(400,'A profile can have up to eight sections.');
 return value.map(s=>{
  const title=text(s?.title,40,'Section titles');if(!title)fail(400,'Give every section a title.');
  if(s.kind==='text')return {kind:'text',title,text:text(s.text,600,'Section text')};
  if(s.kind!=='games'||!Array.isArray(s.games)||s.games.length>12)fail(400,'A section can show up to 12 games.');
  return {kind:'games',title,games:s.games.map(g=>{const name=text(g?.name,200,'Game names');if(!name)fail(400,'Choose a valid game.');return {name,...(/^\d{1,12}$/.test(g.appId||'')?{appId:g.appId}:{})};})};
 });
}
export function validStats(value){
 if(!Array.isArray(value)||value.length>3000)fail(400,'Too many games.');
 const seen=new Set();
 return value.flatMap(g=>{
  const name=typeof g?.name==='string'?g.name.trim().slice(0,200):'',appId=/^\d{1,12}$/.test(g?.appId||'')?g.appId:undefined,key=appId||name.toLowerCase();
  if(!name||seen.has(key))return [];seen.add(key);
  const total=count(g.total,20000);
  return [{name,...(appId?{appId}:{}),minutes:count(g.minutes,1e8),...(count(g.last,1e11)?{last:count(g.last,1e11)}:{}),...(total?{total,unlocked:count(g.unlocked,total)}:{}),...(total&&count(g.everflame,1e11)?{everflame:count(g.everflame,1e11)}:{})}];
 });
}
/** Minutes per day for the last year. */
export function validDays(value){
 if(value===undefined)return {};if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Invalid playtime.');
 return Object.fromEntries(Object.entries(value).filter(([day,minutes])=>/^\d{4}-\d\d-\d\d$/.test(day)&&count(minutes,1440)).sort(([a],[b])=>a<b?1:-1).slice(0,371).map(([day,minutes])=>[day,count(minutes,1440)]));
}
/** Only fixed Steam join details are stored, never a link someone could tamper with. */
export function validInvite(value){
 const name=text(value?.name,200,'Game names');if(!name||!/^\d{1,12}$/.test(value?.appId||''))fail(400,'Start a Steam game before inviting friends.');
 const invite={name,appId:value.appId};
 if(/^\d{15,20}$/.test(value.lobby||'')&&/^7656119\d{10}$/.test(value.host||''))Object.assign(invite,{lobby:value.lobby,host:value.host});
 else if(/^(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}$/.test(value.server||''))invite.server=value.server;
 return invite;
}
export async function socialAction(db,me,action,p,hub,now){
 const one=async(sql,...args)=>await db.prepare(sql).get(...args),all=async(sql,...args)=>await db.prepare(sql).all(...args),run=async(sql,...args)=>await db.prepare(sql).run(...args);
 const relation=async id=>await one('SELECT status,requester FROM friendships WHERE low=? AND high=?',...pair(me.id,id));
 const blocked=async id=>Boolean(await one('SELECT 1 x FROM blocks WHERE (userId=? AND blockedId=?) OR (userId=? AND blockedId=?)',me.id,id,id,me.id));
 const person=async id=>{const row=id!==me.id&&await blocked(id)?undefined:await one(`SELECT ${PERSON} FROM users u LEFT JOIN profiles p ON p.userId=u.id WHERE u.id=? AND u.status='approved'`,id);if(!row)fail(404,'This user is not available.');return {...row};};
 const friend=async id=>{if((await relation(id))?.status!=='accepted'||await blocked(id))fail(403,'You can only do this with friends.');};
 const linked=(row,id)=>row?.status==='accepted'?'friend':row?.status==='pending'?(row.requester===id?'outgoing':'incoming'):'none';
 const limit=(name,max,ms,message='You’re doing that too quickly. Wait a moment.')=>{if(!hub.allow(name+':'+me.id,max,ms))fail(429,message);};
 const profile=async()=>await run("INSERT OR IGNORE INTO profiles(userId,visibility) VALUES(?,'private')",me.id);
 const message=row=>({id:Number(row.id),sender:Number(row.sender),kind:row.kind,body:row.body,meta:JSON.parse(row.meta),created:Number(row.created)});
 switch(action){
  case 'users':{
   const query=text(p.query,100,'Searches').toLowerCase(),offset=count(p.offset,1e6);
   const rows=await all(`SELECT ${PERSON},f.status,f.requester FROM users u LEFT JOIN profiles p ON p.userId=u.id LEFT JOIN friendships f ON f.low=MIN(u.id,?) AND f.high=MAX(u.id,?) WHERE u.status='approved' AND (?='' OR instr(lower(${NAME}),?)>0) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.userId=u.id AND b.blockedId=?) OR (b.userId=? AND b.blockedId=u.id)) ORDER BY u.id=? DESC,lower(${NAME}) LIMIT 51 OFFSET ?`,me.id,me.id,query,query,me.id,me.id,me.id,offset);
   return {users:rows.slice(0,50).map(({status,requester,...u})=>({...u,relation:u.id===me.id?'self':linked({status,requester},me.id)})),more:rows.length>50};
  }
  case 'profile':{
   const id=p.id===undefined?me.id:userId(p.id),user=await person(id),row=await one('SELECT * FROM profiles WHERE userId=?',id),link=id===me.id?'self':linked(await relation(id),me.id);
   const created=await one('SELECT created FROM users WHERE id=?',id),visibility=row?.visibility||'private',open=link==='self'||visibility==='everyone'||(visibility==='friends'&&link==='friend');
   const friends=await one("SELECT COUNT(*) n FROM friendships f JOIN users u ON u.id=CASE WHEN f.low=? THEN f.high ELSE f.low END WHERE (f.low=? OR f.high=?) AND f.status='accepted' AND u.status='approved'",id,id,id);
   return {...user,relation:link,joined:Number(created.created),friends:Number(friends.n),banner:Number(row?.banner||0),bio:row?.bio||'',sections:JSON.parse(row?.sections||'[]'),visibility,
    gamesHidden:!open,games:open?JSON.parse(row?.games||'[]'):[],days:open?JSON.parse(row?.days||'{}'):{},gamesUpdated:open?Number(row?.gamesUpdated||0):0,presence:link==='friend'||link==='self'?hub.see(id):null};
  }
  case 'saveProfile':{
   limit('profile',30,60000);
   const accent=p.accent||'';if(accent&&!/^#[0-9a-f]{6}$/i.test(accent))fail(400,'Choose a valid color.');
   if(!['everyone','friends','private'].includes(p.visibility))fail(400,'Choose who can see your games.');
   const bio=text(p.bio,300,'Your bio'),sections=validSections(p.sections);await profile();
   await run('UPDATE profiles SET bio=?,accent=?,sections=?,visibility=? WHERE userId=?',bio,accent.toLowerCase(),JSON.stringify(sections),p.visibility,me.id);
   return {ok:true};
  }
  case 'setImage':{
   limit('image',20,60000);if(!['avatar','banner'].includes(p.kind))fail(400,'Choose an image to change.');
   await profile();
   if(p.data===null)await run('DELETE FROM profile_images WHERE userId=? AND kind=?',me.id,p.kind);
   else{imageData(p.data,p.kind==='avatar'?400*1024:700*1024);await run('INSERT INTO profile_images(userId,kind,data) VALUES(?,?,?) ON CONFLICT(userId,kind) DO UPDATE SET data=excluded.data',me.id,p.kind,p.data);}
   const version=p.data===null?0:now();await run(`UPDATE profiles SET ${p.kind==='avatar'?'avatar':'banner'}=? WHERE userId=?`,version,me.id);return {version};
  }
  case 'image':{
   if(!['avatar','banner'].includes(p.kind))fail(400,'Choose an image.');const id=userId(p.id);await person(id);
   return {data:(await one('SELECT data FROM profile_images WHERE userId=? AND kind=?',id,p.kind))?.data||null};
  }
  case 'stats':{
   limit('stats',12,60000);const games=validStats(p.games),sent=validDays(p.days);await profile();
   // Each computer only knows the days it was used on, so a second one adds to the calendar.
   const known=JSON.parse((await one('SELECT days FROM profiles WHERE userId=?',me.id))?.days||'{}'),days=validDays(Object.fromEntries([...new Set([...Object.keys(known),...Object.keys(sent)])].map(day=>[day,Math.max(known[day]||0,sent[day]||0)])));
   await run('UPDATE profiles SET games=?,days=?,gamesUpdated=? WHERE userId=?',JSON.stringify(games),JSON.stringify(days),now(),me.id);return {saved:games.length};
  }
  case 'friends':{
   const rows=await all(`SELECT ${PERSON},f.status,f.requester,(SELECT COUNT(*) FROM messages m WHERE m.low=f.low AND m.high=f.high AND m.sender=u.id AND m.id>COALESCE((SELECT lastRead FROM chat_reads r WHERE r.userId=? AND r.friendId=u.id),0)) unread,(SELECT MAX(m.created) FROM messages m WHERE m.low=f.low AND m.high=f.high) lastMessage FROM friendships f JOIN users u ON u.id=CASE WHEN f.low=? THEN f.high ELSE f.low END LEFT JOIN profiles p ON p.userId=u.id WHERE (f.low=? OR f.high=?) AND u.status='approved' ORDER BY lower(${NAME})`,me.id,me.id,me.id,me.id);
   const list=kind=>rows.filter(r=>linked(r,me.id)===kind).map(({status,requester,unread,lastMessage,...u})=>kind==='friend'?{...u,unread:Number(unread),lastMessage:Number(lastMessage||0),presence:hub.see(u.id)}:u);
   const blockedUsers=await all(`SELECT ${PERSON} FROM blocks b JOIN users u ON u.id=b.blockedId LEFT JOIN profiles p ON p.userId=u.id WHERE b.userId=? ORDER BY lower(${NAME})`,me.id);
   return {me:await person(me.id),friends:list('friend'),incoming:list('incoming'),outgoing:list('outgoing'),blocked:blockedUsers.map(u=>({...u}))};
  }
  case 'request':{
   const id=userId(p.id);if(id===me.id)fail(400,'You can’t add yourself.');limit('request',20,3600000,'You’ve sent a lot of friend requests. Try again later.');await person(id);
   const old=await relation(id);
   if(old?.status==='accepted')return {relation:'friend'};
   if(old&&old.requester!==me.id)await run("UPDATE friendships SET status='accepted' WHERE low=? AND high=?",...pair(me.id,id));
   else if(!old)await run("INSERT OR IGNORE INTO friendships(low,high,requester,status,created) VALUES(?,?,?,'pending',?)",...pair(me.id,id),me.id,now());
   const accepted=Boolean(old&&old.requester!==me.id),name=(await person(me.id)).name;
   if(!old||accepted)hub.notify(id,{type:accepted?'accepted':'request',from:me.id,name});hub.notify(me.id,{type:'friends'});
   return {relation:accepted?'friend':'outgoing'};
  }
  case 'accept':{
   const id=userId(p.id);await person(id);
   const done=await run("UPDATE friendships SET status='accepted' WHERE low=? AND high=? AND status='pending' AND requester=?",...pair(me.id,id),id);
   if(!Number(done.changes))fail(404,'This friend request is no longer available.');
   hub.notify(id,{type:'accepted',from:me.id,name:(await person(me.id)).name});hub.notify(me.id,{type:'friends'});return {relation:'friend'};
  }
  // Declines, cancels or ends a friendship. Chat history stays, but is closed.
  case 'remove':case 'block':{
   const id=userId(p.id);if(id===me.id)fail(400,'Choose another user.');
   if(action==='block'){if(!await one("SELECT id FROM users WHERE id=?",id))fail(404,'This user is not available.');await run('INSERT OR IGNORE INTO blocks(userId,blockedId) VALUES(?,?)',me.id,id);}
   const done=await run('DELETE FROM friendships WHERE low=? AND high=?',...pair(me.id,id));
   if(Number(done.changes))hub.notify(id,{type:'friends'});hub.notify(me.id,{type:'friends'});return {relation:'none'};
  }
  case 'unblock':await run('DELETE FROM blocks WHERE userId=? AND blockedId=?',me.id,userId(p.id));return {ok:true};
  case 'messages':{
   const id=userId(p.id);await friend(id);const before=p.before===undefined?Number.MAX_SAFE_INTEGER:userId(p.before);
   const rows=await all('SELECT * FROM messages WHERE low=? AND high=? AND id<? ORDER BY id DESC LIMIT 41',...pair(me.id,id),before);
   return {messages:rows.slice(0,40).reverse().map(message),more:rows.length>40};
  }
  case 'send':{
   const id=userId(p.id);await friend(id);limit('send',40,60000,'You’re sending messages too quickly. Wait a moment.');
   const kind=p.kind||'text';let body='',meta={},file;
   if(kind==='text'){body=text(p.text,4000,'Messages');if(!body)fail(400,'Write a message first.');}
   else if(kind==='file'||kind==='voice'){limit('files',10,60000,'You’re sending files too quickly. Wait a moment.');file=validFile(p.file,kind==='voice');meta={name:file.name,size:file.size,...(kind==='voice'?{seconds:Math.max(1,count(Math.round(p.file.seconds),120))}:file.image?{image:file.image}:{})};}
   else if(kind==='invite'){
    meta=validInvite(p.invite);
    const last=await one("SELECT MAX(created) created FROM messages WHERE low=? AND high=? AND sender=? AND kind='invite'",...pair(me.id,id),me.id),wait=INVITE_WAIT-(now()-Number(last?.created||0));
    if(wait>0)fail(429,`You can invite this friend again in ${Math.ceil(wait/1000)} seconds.`);
   }else fail(400,'Unknown message type.');
   const created=now(),saved=await run('INSERT INTO messages(low,high,sender,kind,body,meta,created) VALUES(?,?,?,?,?,?,?)',...pair(me.id,id),me.id,kind,body,JSON.stringify(meta),created),messageId=Number(saved.lastInsertRowid);
   if(file){
    try{await run('INSERT INTO message_files(messageId,sender,size,data) VALUES(?,?,?,?)',messageId,me.id,file.size,file.data);}
    catch(e){await run('DELETE FROM messages WHERE id=?',messageId);throw e;}
    // Old attachments make room for new ones; their messages stay and say so.
    let total=0;for(const row of await all('SELECT messageId,size FROM message_files WHERE sender=? ORDER BY messageId DESC',me.id)){total+=Number(row.size);if(total>QUOTA)await run('DELETE FROM message_files WHERE messageId=?',row.messageId);}
   }
   const result={id:messageId,sender:me.id,kind,body,meta,created};
   hub.notify(id,{type:'message',with:me.id,name:(await person(me.id)).name,message:result});hub.notify(me.id,{type:'message',with:id,message:result});return {message:result};
  }
  case 'file':{
   const row=await one('SELECT * FROM messages WHERE id=?',userId(p.id));if(!row||![row.low,row.high].includes(me.id))fail(404,'This file is not available.');
   await friend(row.low===me.id?row.high:row.low);
   const file=await one('SELECT data FROM message_files WHERE messageId=?',row.id);if(!file)fail(410,'This file has expired.');return {data:file.data,...JSON.parse(row.meta)};
  }
  case 'deleteMessage':{
   const row=await one('SELECT low,high FROM messages WHERE id=? AND sender=?',userId(p.id),me.id);if(!row)fail(404,'You can only delete your own messages.');
   await run('DELETE FROM message_files WHERE messageId=?',Number(p.id));await run('DELETE FROM messages WHERE id=? AND sender=?',Number(p.id),me.id);
   for(const [to,other] of [[row.low,row.high],[row.high,row.low]])hub.notify(to,{type:'deleted',with:other,id:Number(p.id)});return {ok:true};
  }
  case 'read':{
   const id=userId(p.id);await friend(id);const last=count(p.last,Number.MAX_SAFE_INTEGER);
   await run('INSERT INTO chat_reads(userId,friendId,lastRead) VALUES(?,?,?) ON CONFLICT(userId,friendId) DO UPDATE SET lastRead=MAX(lastRead,excluded.lastRead)',me.id,id,last);return {ok:true};
  }
  case 'typing':{const id=userId(p.id);limit('typing',40,60000);await friend(id);hub.notify(id,{type:'typing',from:me.id});return {ok:true};}
  default:fail(404,'Not found.');
 }
}
/** One running copy of Ember; the same account can be open on several computers. */
export const validDevice=value=>/^[a-zA-Z0-9-]{1,40}$/.test(value||'')?value:'';
/** Friends to tell when someone comes online, leaves or starts a game. */
export async function friendIds(db,id){return (await db.prepare("SELECT CASE WHEN low=? THEN high ELSE low END friend FROM friendships WHERE (low=? OR high=?) AND status='accepted'").all(id,id,id)).map(r=>Number(r.friend));}
export function validPresence(p){
 const name=typeof p.game?.name==='string'?p.game.name.trim().slice(0,200):'';
 return {away:p.away===true,game:name?{name,...(/^\d{1,12}$/.test(p.game.appId||'')?{appId:p.game.appId}:{})}:null};
}
