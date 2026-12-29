import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCatalog, UnavailableGameError } from '../desktop/catalog';
test('only explicit unavailable responses hide listings',()=>{
 assert.throws(()=>parseCatalog('10',{'10':{success:false}},null),UnavailableGameError);
 assert.throws(()=>parseCatalog('10',{},null),e=>e instanceof Error && !(e instanceof UnavailableGameError));
});
