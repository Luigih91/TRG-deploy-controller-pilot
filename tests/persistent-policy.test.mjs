import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initializePolicy,openPersistentPolicy} from '../local-runtime/persistent-policy.mjs';
import {createSyntheticSigningSession} from '../local-runtime/personal-approval.mjs';
import {fingerprint} from '../src/pilot-lifecycle.mjs';

const schema=readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8');
function replay(t,hook){
  const sql=new DatabaseSync(':memory:');sql.exec(schema);t.after(()=>sql.close());
  let calls=0;
  return {get calls(){return calls},count:()=>sql.prepare('SELECT count(*) AS n FROM approval_reservations').get().n,
    prepare(statement){return {bind(...args){return {async run(){
      calls++;if(hook)await hook();
      return {success:true,meta:{changes:Number(sql.prepare(statement).run(...args).changes)}};
    }}}}}};
}
function env(t,db=replay(t)){
  const dir=mkdtempSync(join(tmpdir(),'trg-policy-test-')),path=join(dir,'policy.sqlite');
  const session=createSyntheticSigningSession();let now=100;const clock=()=>now;
  const handles=new Set();
  t.after(()=>{for(const h of handles)h.close();rmSync(dir,{recursive:true,force:true})});
  initializePolicy(path,now);
  const open=(adapter=db)=>{const h=openPersistentPolicy({path,db:adapter,clock});handles.add(h);return h};
  const close=h=>{h.close();handles.delete(h)};
  let host=open();
  const pin=fingerprint(session.publicKey);
  const enrollment=(h=host)=>session.prepareEnrollment(h.beginEnrollment(pin));
  const enroll=(h=host)=>h.enroll(enrollment(h).confirm('ENROLL SYNTHETIC'));
  const approval=(h=host)=>session.prepare({epoch:h.status().epoch,now}).confirm('APPROVE SYNTHETIC');
  return {path,dir,db,session,pin,clock,get host(){return host},time:n=>{now=n},open,close,enrollment,enroll,approval,
    reopen(adapter=db){close(host);host=open(adapter);return host}};
}
test('missing policy is never silently initialized; existing file never overwritten',t=>{
  const e=env(t),missing=join(e.dir,'absent.sqlite');
  assert.throws(()=>openPersistentPolicy({path:missing,db:e.db,clock:e.clock}));
  assert.equal(existsSync(missing),false);
  assert.throws(()=>initializePolicy(e.path,100));assert.equal(e.host.status().mode,'unbound');
});
test('corrupt or wrong schema fails closed',t=>{
  const e=env(t),bad=join(e.dir,'bad.sqlite');
  writeFileSync(bad,'invalid');assert.throws(()=>openPersistentPolicy({path:bad,db:e.db,clock:e.clock}));
  const empty=join(e.dir,'empty.sqlite');new DatabaseSync(empty).close();
  assert.throws(()=>openPersistentPolicy({path:empty,db:e.db,clock:e.clock}),/schema/);
});
test('unbound host cannot resume or approve',async t=>{
  const e=env(t);assert.throws(()=>e.host.resume());await assert.rejects(e.host.approve(e.approval()),/closed/);
  assert.equal(e.db.calls,0);assert.equal(e.host.counts().intents,0);
});
test('enrollment preview and explicit cancellation, no key installed',t=>{
  const e=env(t),p=e.enrollment();assert.equal(p.review.fingerprint,e.pin);
  assert.equal(p.review.audience,'synthetic-key-enrollment-v1');assert.equal(p.review.target,'isolated-pilot');
  assert.equal(p.review.deploy,false);assert.equal(p.confirm('NO'),null);assert.throws(()=>p.confirm('ENROLL SYNTHETIC'));
  assert.equal(e.host.status().mode,'pending');assert.equal(e.host.status().signer,null);assert.throws(()=>e.host.resume());
});
test('challenge proof binds pinned key, persists across reopen, is one use',t=>{
  const e=env(t),p=e.enrollment().confirm('ENROLL SYNTHETIC');e.reopen();
  e.host.enroll(p);e.reopen();assert.equal(e.host.status().signer,e.pin);assert.equal(e.host.status().mode,'paused');
  assert.throws(()=>e.host.enroll(p),/pending/);assert.throws(()=>e.host.beginEnrollment(e.pin),/Enrollment not allowed/);
});
test('wrong key cannot satisfy independently pinned fingerprint',t=>{
  const e=env(t),other=createSyntheticSigningSession();
  const c=e.host.beginEnrollment(e.pin);assert.throws(()=>other.prepareEnrollment(c),/fingerprint/);
  const forged=other.prepareEnrollment({...c,fingerprint:fingerprint(other.publicKey)}).confirm('ENROLL SYNTHETIC');
  assert.throws(()=>e.host.enroll(forged),/fingerprint/);assert.equal(e.host.status().mode,'pending');
});
test('changed challenge and stale proof rejected, fresh proof accepted',t=>{
  const e=env(t),old=e.enrollment().confirm('ENROLL SYNTHETIC'),latest=e.enrollment();
  assert.throws(()=>e.host.enroll(old),/proof denied/);e.host.enroll(latest.confirm('ENROLL SYNTHETIC'));
  assert.equal(e.host.status().mode,'paused');
});
test('expiry boundary denies enrollment; fresh challenge succeeds',t=>{
  const e=env(t),p=e.enrollment().confirm('ENROLL SYNTHETIC');e.time(220);assert.throws(()=>e.host.enroll(p),/expired/);
  e.enroll();assert.equal(e.host.status().mode,'paused');
});
test('tampered enrollment proof and non-synthetic target denied',t=>{
  const e=env(t),c=e.host.beginEnrollment(e.pin);
  assert.throws(()=>e.session.prepareEnrollment({...c,target:'production'}));
  const p=e.session.prepareEnrollment(c).confirm('ENROLL SYNTHETIC');p.signature[0]^=1;
  assert.throws(()=>e.host.enroll(p),/proof denied/);
});
test('normal approval signature cannot be replayed as enrollment proof',t=>{
  const e=env(t);e.enrollment();const a=e.approval();
  assert.throws(()=>e.host.enroll({publicKey:e.session.publicKey,signature:a.signature}),/proof denied/);
});
test('16 concurrent requests: one acceptance, one independent intent, one replay row',async t=>{
  const e=env(t);e.enroll();e.host.resume();const a=e.approval();
  const results=await Promise.allSettled(Array.from({length:16},()=>e.host.approve(a)));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='fulfilled').value.deploy,false);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:1});assert.equal(e.db.calls,1);assert.equal(e.db.count(),1);
});
test('silent replay-store rollback in active host cannot resurrect a consumed nonce',async t=>{
  // A D1-shaped binding simulates a backing database losing its entire history.
  const e=env(t,{prepare(){return {bind(){return {async run(){return {success:true,meta:{changes:1}}}}}}}});
  e.enroll();e.host.resume();const a=e.approval();await e.host.approve(a);
  await assert.rejects(e.host.approve(a),/Persistent replay denied/);assert.deepEqual(e.host.counts(),{intents:1,accepted:1});
});
test('failed replay call consumes intent durably; no automatic retry',async t=>{
  const e=env(t,{prepare(){throw Error('offline')}});e.enroll();e.host.resume();const a=e.approval();
  await assert.rejects(e.host.approve(a),/binding denied/);await assert.rejects(e.host.approve(a),/Persistent replay denied/);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:0});e.reopen();assert.deepEqual(e.host.counts(),{intents:1,accepted:0});
});
test('restart while active never automatically arms new host',async t=>{
  const e=env(t);e.enroll();e.host.resume();const old=e.approval();e.reopen();
  assert.equal(e.host.status().mode,'active');assert.equal(e.host.status().armed,false);
  await assert.rejects(e.host.approve(old),/explicit local resume/);assert.throws(()=>e.host.resume());
  e.host.stop();e.host.resume();await assert.rejects(e.host.approve(old),/epoch/);
  assert.equal((await e.host.approve(e.approval())).deploy,false);
});
test('stop persists through reopen and rejects prior epoch after explicit resume',async t=>{
  const e=env(t);e.enroll();e.host.resume();const old=e.approval();e.host.stop();e.reopen();
  assert.equal(e.host.status().mode,'paused');await assert.rejects(e.host.approve(old),/closed/);
  e.host.resume();await assert.rejects(e.host.approve(old),/epoch/);assert.equal(e.db.calls,0);
});
test('recovery requires stop, persists recovering, remains paused after completion, stale approval denied',async t=>{
  const e=env(t);e.enroll();e.host.resume();const old=e.approval();await e.host.approve(old);
  assert.throws(()=>e.host.beginRecovery());e.host.stop();e.host.beginRecovery();e.reopen();
  assert.equal(e.host.status().mode,'recovering');assert.throws(()=>e.host.resume());
  const restored=replay(t);e.host.completeRecovery(restored);assert.equal(e.host.status().mode,'paused');
  await assert.rejects(e.host.approve(old),/closed/);e.host.resume();
  await assert.rejects(e.host.approve(old),/epoch/);assert.equal(restored.count(),0);
  assert.equal((await e.host.approve(e.approval())).deploy,false);assert.equal(restored.count(),1);
  assert.deepEqual(e.host.counts(),{intents:2,accepted:2});
});
test('terminal simulated revocation persists and cannot be re-enrolled after reopening',async t=>{
  const e=env(t);e.enroll();e.host.resume();const old=e.approval();e.host.revoke();e.reopen();
  assert.equal(e.host.status().mode,'revoked');assert.throws(()=>e.host.resume());assert.throws(()=>e.host.stop());
  assert.throws(()=>e.host.beginEnrollment(e.pin));assert.throws(()=>e.host.beginRecovery());
  await assert.rejects(e.host.approve(old),/closed/);assert.equal(e.db.calls,0);
});
test('another host can stop in-flight approval, consumed intent remains',async t=>{
  let release;const barrier=new Promise(r=>{release=r});const db=replay(t,()=>barrier);
  const e=env(t,db);e.enroll();e.host.resume();const p=e.host.approve(e.approval());
  const admin=e.open();admin.stop();admin.resume();release();await assert.rejects(p,/Policy changed/);
  await assert.rejects(e.host.approve(e.approval(admin)),/closed/);
  assert.deepEqual(admin.counts(),{intents:1,accepted:0});
});
test('revocation from another host invalidates in-flight completion',async t=>{
  let release;const barrier=new Promise(r=>{release=r});const db=replay(t,()=>barrier);
  const e=env(t,db);e.enroll();e.host.resume();const p=e.host.approve(e.approval());
  const admin=e.open();admin.revoke();release();await assert.rejects(p,/Policy changed/);
  assert.equal(admin.status().mode,'revoked');assert.deepEqual(admin.counts(),{intents:1,accepted:0});
});
test('persistent clock regression prevents approval and resume but emergency revoke remains available',async t=>{
  const e=env(t);e.enroll();e.host.resume();e.time(150);await e.host.approve(e.approval());e.time(149);
  await assert.rejects(e.host.approve(e.approval()),/Clock rollback/);e.host.stop();e.reopen();
  assert.throws(()=>e.host.resume(),/Clock rollback/);e.host.revoke();assert.equal(e.host.status().mode,'revoked');
});
test('clock expiration during replay reservation denies completion',async t=>{
  let e;const db=replay(t,()=>e.time(220));e=env(t,db);e.enroll();e.host.resume();
  await assert.rejects(e.host.approve(e.approval()),/Expired/);assert.deepEqual(e.host.counts(),{intents:1,accepted:0});
});
test('approval with external request key override rejected before intent',async t=>{
  const e=env(t);e.enroll();e.host.resume();await assert.rejects(e.host.approve({...e.approval(),publicKey:e.session.publicKey}));
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});
});
test('SQL guardrails resist accidental deletion and modification of intents, events and revoked state',async t=>{
  const e=env(t);e.enroll();e.host.resume();await e.host.approve(e.approval());e.host.revoke();
  const sql=new DatabaseSync(e.path);try{
    for(const statement of ['DELETE FROM policy_state','UPDATE policy_state SET mode=\'paused\'','DELETE FROM policy_intents','UPDATE policy_intents SET expires=999','DELETE FROM policy_events','UPDATE policy_events SET at=0'])assert.throws(()=>sql.exec(statement));
  }finally{sql.close()}
});
test('new process sees terminal revocation, with no synthetic key available',t=>{
  const e=env(t);e.enroll();e.host.revoke();e.close(e.host);
  const moduleUrl=new URL('../local-runtime/persistent-policy.mjs',import.meta.url).href;
  const code=`import assert from 'node:assert/strict';import {openPersistentPolicy} from ${JSON.stringify(moduleUrl)};
    const h=openPersistentPolicy({path:process.argv[1],db:{prepare(){throw Error('offline')}},clock:()=>100});
    assert.equal(h.status().mode,'revoked');assert.equal(h.status().armed,false);assert.throws(()=>h.resume());h.close();`;
  const r=spawnSync(process.execPath,['--input-type=module','-e',code,e.path],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);
});
test('abrupt process exit after intent leaves it consumed and reopening is disarmed',t=>{
  const e=env(t),path=join(e.dir,'crash.sqlite');
  const policyUrl=new URL('../local-runtime/persistent-policy.mjs',import.meta.url).href;
  const signingUrl=new URL('../local-runtime/personal-approval.mjs',import.meta.url).href;
  const helperUrl=new URL('../src/pilot-lifecycle.mjs',import.meta.url).href;
  const code=`import {initializePolicy,openPersistentPolicy} from ${JSON.stringify(policyUrl)};
    import {createSyntheticSigningSession} from ${JSON.stringify(signingUrl)};
    import {fingerprint} from ${JSON.stringify(helperUrl)};
    const path=process.argv[1],session=createSyntheticSigningSession(),clock=()=>100;
    initializePolicy(path,100);
    const host=openPersistentPolicy({path,clock,db:{prepare(){return {bind(){return {async run(){process.exit(42)}}}}}}});
    host.enroll(session.prepareEnrollment(host.beginEnrollment(fingerprint(session.publicKey))).confirm('ENROLL SYNTHETIC'));
    host.resume();await host.approve(session.prepare({epoch:host.status().epoch,now:100}).confirm('APPROVE SYNTHETIC'));`;
  const r=spawnSync(process.execPath,['--input-type=module','-e',code,path],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,42,r.stderr);
  const h=openPersistentPolicy({path,db:e.db,clock:e.clock});try{
    assert.equal(h.status().mode,'active');assert.equal(h.status().armed,false);
    assert.deepEqual(h.counts(),{intents:1,accepted:0});h.stop();assert.equal(h.status().mode,'paused');
  }finally{h.close()}
});
test('tampered approval epoch proof denied before intent',async t=>{
  const e=env(t);e.enroll();e.host.resume();const a=e.approval();a.epochSignature[0]^=1;
  await assert.rejects(e.host.approve(a),/epoch/);assert.deepEqual(e.host.counts(),{intents:0,accepted:0});
});
for(const [input,decision] of [['ENROLL SYNTHETIC\nAPPROVE SYNTHETIC\n','simulation-only'],['NO\n','cancelled'],['ENROLL SYNTHETIC\nNO\n','cancelled']])test('persistent local demo '+JSON.stringify(input),()=>{
  const path=fileURLToPath(new URL('../local-runtime/persistent-demo.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[path],{input,encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);assert.ok(r.stdout.includes('"decision":"'+decision+'","deploy":false'));
});
