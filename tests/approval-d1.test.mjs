import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {approveD1} from '../src/approval-d1.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const bytes=Buffer.from(JSON.stringify({mode:'synthetic',articles:[{slug:'synthetic-example',title:'Synthetic example',status:'published'}]}));
const m={audience:'synthetic-controller',purpose:'simulation-only',digest:createHash('sha256').update(bytes).digest('hex'),issued:100,expires:200,nonce:'a'.repeat(32)};
function fixture(manifest=Buffer.from(JSON.stringify(m))){return {bytes,manifest,signature:sign(null,manifest,privateKey)}}
function host(){const seen=new Set();let calls=0;return {trustedKey:publicKey,clock:()=>150,get calls(){return calls},db:{prepare(){return {bind(s,n){assert.equal(s,createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'));return {async run(){calls++;const k=s+n;if(seen.has(k))return {success:true,meta:{changes:0}};seen.add(k);return {success:true,meta:{changes:1}}}}}}}}}}
test('signed approval and concurrent replay',async()=>{const h=host();const results=await Promise.allSettled(Array.from({length:16},()=>approveD1(fixture(),h)));assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='fulfilled').value.deploy,false)});
test('wrong trusted key never touches database',async()=>{const h=host();h.trustedKey=generateKeyPairSync('ed25519').publicKey;await assert.rejects(approveD1(fixture(),h));assert.equal(h.calls,0)});
test('duplicate JSON key rejected even if signed',async()=>{const h=host();const raw=Buffer.from(JSON.stringify(m).replace('"issued":100','"issued":99,"issued":100'));await assert.rejects(approveD1(fixture(raw),h));assert.equal(h.calls,0)});
test('expiry during reservation denies result',async()=>{const h=host();let i=0;h.clock=()=>i++===0?150:200;await assert.rejects(approveD1(fixture(),h),/expired/);assert.equal(h.calls,1)});
test('caller cannot override trusted key or time',async()=>{const h=host();assert.equal((await approveD1({...fixture(),publicKey:null,now:999},h)).deploy,false)});
