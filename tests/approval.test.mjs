import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {approve} from '../src/approval.mjs';
// Ephemeral synthetic keys generated in memory by test runner only.
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const bytes=Buffer.from(JSON.stringify({mode:'synthetic',articles:[{slug:'synthetic-example',title:'Synthetic example',status:'published'}]}));
const base={audience:'synthetic-controller',purpose:'simulation-only',digest:createHash('sha256').update(bytes).digest('hex'),issued:100,expires:200,nonce:'a'.repeat(32)};
function fixture(p={}){const manifest=Buffer.from(JSON.stringify({...base,...p}));return {bytes,manifest,signature:sign(null,manifest,privateKey),publicKey,now:150,used:new Set()}}
test('signed synthetic approval',()=>assert.equal(approve(fixture()).deploy,false));
test('replay',()=>{const f=fixture();approve(f);assert.throws(()=>approve(f))});
test('tampered manifest',()=>{const f=fixture();f.manifest[0]=0;assert.throws(()=>approve(f))});
test('wrong key',()=>assert.throws(()=>approve({...fixture(),publicKey:generateKeyPairSync('ed25519').publicKey})));
test('tampered payload',()=>assert.throws(()=>approve({...fixture(),bytes:Buffer.from('other')})));
for(const [name,p] of Object.entries({expired:{expires:150},future:{issued:151},long:{expires:500},audience:{audience:'other'},purpose:{purpose:'deploy'},nonce:{nonce:'bad'},extra:{extra:true}}))test(name,()=>assert.throws(()=>approve(fixture(p))));

test('oversize payload rejected before hashing',()=>assert.throws(()=>approve({...fixture(),bytes:Buffer.alloc(4097)})));
test('negative timestamp rejected',()=>assert.throws(()=>approve(fixture({issued:-1}))));
test('reservation failure prevents approval',()=>assert.throws(()=>approve({...fixture(),used:{has:()=>false,add:()=>{throw Error('reservation unavailable')}}}),/reservation unavailable/));
