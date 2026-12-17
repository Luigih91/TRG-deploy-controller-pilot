import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {simulate,syntheticBytes} from '../src/controller.mjs';
import {createPilotLifecycle} from '../src/pilot-lifecycle.mjs';
import {createSyntheticSigningSession} from '../local-runtime/personal-approval.mjs';
const schema=readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8');
const fixture=readFileSync(new URL('../fixtures/synthetic-export.json',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
function localDb(t,hook){
  const sql=new DatabaseSync(':memory:');sql.exec(schema);t.after(()=>sql.close());
  let calls=0;
  return {get calls(){return calls},count:()=>sql.prepare('SELECT COUNT(*) AS n FROM approval_reservations').get().n,
    prepare(statement){return {bind(...args){return {async run(){
      calls++;if(hook)await hook();
      return {success:true,meta:{changes:Number(sql.prepare(statement).run(...args).changes)}};
    }}}}}};
}
function env(t,db=localDb(t)){
  const session=createSyntheticSigningSession();let now=100;
  const host=createPilotLifecycle({trustedKey:session.publicKey,clock:()=>now,db});
  const prepare=(s=session)=>s.prepare({epoch:host.status().epoch,now});
  return {host,db,session,prepare,sign:()=>prepare().confirm('APPROVE SYNTHETIC'),time:x=>{now=x}};
}
test('exact transferred 111-byte private export fixture and digest',()=>{
  assert.equal(fixture.length,111);assert.equal(sha(fixture),'e8c24dc91d1cd1ba1465de3596135120a5ce07a212972884a7c223872b8152be');
  assert.ok(fixture.equals(syntheticBytes()));assert.equal(simulate(fixture,sha(fixture)).deploy,false);
});
for(const [name,bytes] of [
  ['duplicate key with hidden draft',Buffer.from('{"mode":"private-draft",'+fixture.toString().slice(1))],
  ['trailing whitespace',Buffer.concat([fixture,Buffer.from(' ')])],
  ['different property ordering',Buffer.from(JSON.stringify({articles:JSON.parse(fixture).articles,mode:'synthetic'}))]
])test('byte allowlist denies '+name,()=>assert.throws(()=>simulate(bytes,sha(bytes))));
test('preview shows digest, target, key fingerprint, epoch and no deployment; rejection is final',t=>{
  const e=env(t),r=e.prepare();assert.equal(r.review.digest,sha(fixture));assert.equal(r.review.target,'isolated-pilot');
  assert.equal(r.review.signer,e.host.status().signer);assert.equal(r.review.epoch,e.host.status().epoch);
  assert.equal(r.review.deploy,false);assert.equal(r.confirm('NO'),null);assert.throws(()=>r.confirm('APPROVE SYNTHETIC'));
});
test('default paused, no reservation',async t=>{
  const e=env(t);await assert.rejects(e.host.approve(e.sign()),/closed/);assert.equal(e.db.calls,0);
});
test('explicit approval and concurrent replay against local SQL',async t=>{
  const e=env(t);e.host.resume();const a=e.sign();
  const results=await Promise.allSettled(Array.from({length:16},()=>e.host.approve(a)));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(e.db.count(),1);
  assert.equal(results.find(x=>x.status==='fulfilled').value.deploy,false);
});
test('stop invalidates pending signature even after resume',async t=>{
  const e=env(t);e.host.resume();const old=e.sign();e.host.stop();
  await assert.rejects(e.host.approve(old),/closed/);e.host.resume();
  await assert.rejects(e.host.approve(old),/epoch/);assert.equal(e.db.calls,0);
  assert.equal((await e.host.approve(e.sign())).deploy,false);
});
test('simulated rollback to empty SQL cannot resurrect consumed signature',async t=>{
  const e=env(t);e.host.resume();const old=e.sign();await e.host.approve(old);
  const restored=localDb(t);assert.throws(()=>e.host.recover(restored));
  e.host.stop();e.host.recover(restored);assert.equal(e.host.status().mode,'paused');
  await assert.rejects(e.host.approve(old),/closed/);e.host.resume();
  await assert.rejects(e.host.approve(old),/epoch/);assert.equal(restored.count(),0);
  assert.equal((await e.host.approve(e.sign())).deploy,false);assert.equal(restored.count(),1);
});
test('simulated revocation cannot be resumed or recovered',async t=>{
  const e=env(t);e.host.resume();const old=e.sign();e.host.revoke();
  assert.throws(()=>e.host.resume());assert.throws(()=>e.host.stop());assert.throws(()=>e.host.recover(localDb(t)));
  await assert.rejects(e.host.approve(old),/closed/);assert.equal(e.db.calls,0);
});
test('stop/resume during in-flight SQL invalidates completion',async t=>{
  let release;const barrier=new Promise(r=>{release=r});const db=localDb(t,()=>barrier);
  const e=env(t,db);e.host.resume();const p=e.host.approve(e.sign());
  e.host.stop();e.host.resume();release();await assert.rejects(p,/Policy changed/);assert.equal(db.count(),1);
});
test('revocation while awaiting SQL invalidates completion',async t=>{
  let release;const barrier=new Promise(r=>{release=r});const db=localDb(t,()=>barrier);
  const e=env(t,db);e.host.resume();const p=e.host.approve(e.sign());
  e.host.revoke();release();await assert.rejects(p,/Policy changed/);
});
test('untrusted signing session rejected before SQL',async t=>{
  const e=env(t);e.host.resume();const a=e.prepare(createSyntheticSigningSession()).confirm('APPROVE SYNTHETIC');
  await assert.rejects(e.host.approve(a));assert.equal(e.db.calls,0);
});
test('tampered epoch signature rejected before SQL',async t=>{
  const e=env(t);e.host.resume();const a=e.sign();a.epochSignature[0]^=1;
  await assert.rejects(e.host.approve(a),/epoch/);assert.equal(e.db.calls,0);
});
test('expired approval rejected before SQL',async t=>{
  const e=env(t);e.host.resume();const a=e.sign();e.time(220);await assert.rejects(e.host.approve(a));assert.equal(e.db.calls,0);
});
test('database unavailable fails closed',async t=>{
  const e=env(t,{prepare(){throw Error('unavailable')}});e.host.resume();
  await assert.rejects(e.host.approve(e.sign()),/Reservation denied/);
});
test('clock rollback during reservation fails closed',async t=>{
  let e;const db=localDb(t,()=>e.time(99));e=env(t,db);e.host.resume();
  await assert.rejects(e.host.approve(e.sign()),/Clock or expiry invalid/);
});
for(const [input,decision] of [['APPROVE SYNTHETIC','simulation-only'],['NO','cancelled']])test('local demo '+decision,()=>{
  const path=fileURLToPath(new URL('../local-runtime/approval-demo.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[path],{input:input+'\n',encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);assert.ok(result.stdout.includes('"decision":"'+decision+'","deploy":false'));
});
