import test from 'node:test';
import assert from 'node:assert/strict';
import {reserve,SQL} from '../src/d1-reservation.mjs';
const row={signer:'a'.repeat(64),nonce:'b'.repeat(32),digest:'c'.repeat(64),expires:200};
function mock(result){return {prepare(s){assert.equal(s,SQL);return {bind(...args){assert.deepEqual(args,Object.values(row));return {async run(){if(result instanceof Error)throw result;return result}}}}}}}
for(const [name,result,expected] of [['insert',{success:true,meta:{changes:1}},true],['duplicate',{success:true,meta:{changes:0}},false],['unknown',{},false],['timeout',Error('timeout'),false],['failure',{success:false,meta:{changes:1}},false],['unexpected count',{success:true,meta:{changes:2}},false]])test(name,async()=>assert.equal(await reserve(mock(result),row,100),expected));
test('expired',async()=>assert.rejects(reserve(mock({}),row,200)));
test('invalid signer',async()=>assert.rejects(reserve(mock({}),{...row,signer:'x'.repeat(64)},100)));
test('excessive lifetime',async()=>assert.rejects(reserve(mock({}),{...row,expires:401},100)));
test('binding failure',async()=>assert.equal(await reserve({prepare(){throw Error('binding unavailable')}},row,100),false));
