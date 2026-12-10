import test from 'node:test';
import assert from 'node:assert/strict';
import {renameWithRetry} from '../desktop/atomic-rename';
const failure=(code:string)=>Object.assign(Error(code),{code});
test('saves retry while Windows briefly locks the target, then succeed',async()=>{
 let calls=0;
 await renameWithRetry('a','b',{delayMs:1,move:async()=>{if(++calls<3)throw failure('EPERM');}});
 assert.equal(calls,3);
});
test('persistent locks and real errors still fail',async()=>{
 let calls=0;
 await assert.rejects(renameWithRetry('a','b',{attempts:4,delayMs:1,move:async()=>{calls++;throw failure('EBUSY');}}),/EBUSY/);
 assert.equal(calls,4);
 calls=0;
 await assert.rejects(renameWithRetry('a','b',{delayMs:1,move:async()=>{calls++;throw failure('ENOENT');}}),/ENOENT/);
 assert.equal(calls,1);
});
