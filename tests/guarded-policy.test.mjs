import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeAnchoredPolicy,openAnchoredPolicy,openPersistentPolicy,restoreAnchoredPolicy} from '../local-runtime/persistent-policy.mjs';
import {createGuardedBackup} from '../local-runtime/policy-witness.mjs';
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
  const dir=mkdtempSync(join(tmpdir(),'trg-guard-test-'));
  const pd=join(dir,'policy'),wd=join(dir,'witness');mkdirSync(pd);mkdirSync(wd);
  const path=join(pd,'policy.sqlite'),witnessPath=join(wd,'anchor.sqlite');
  const backupPath=join(pd,'backup.sqlite'),candidatePath=join(pd,'candidate.sqlite');
  const session=createSyntheticSigningSession(),clock=()=>100,handles=new Set();
  t.after(()=>{for(const h of handles)h.close();rmSync(dir,{recursive:true,force:true})});
  initializeAnchoredPolicy({path,witnessPath,now:100});
  const open=(p=path,w=witnessPath,adapter=db)=>{const h=openAnchoredPolicy({path:p,witnessPath:w,db:adapter,clock});handles.add(h);return h};
  const close=h=>{h.close();handles.delete(h)};
  const host=open();
  const enroll=(h=host)=>h.enroll(session.prepareEnrollment(h.beginEnrollment(fingerprint(session.publicKey))).confirm('ENROLL SYNTHETIC'));
  const approve=(h=host)=>session.prepare({epoch:h.status().epoch,now:100}).confirm('APPROVE SYNTHETIC');
  const backup=()=>createGuardedBackup({path,witnessPath,backupPath});
  const restore=(adapter=db)=>{const h=restoreAnchoredPolicy({backupPath,witnessPath,candidatePath,db:adapter,clock});handles.add(h);return h};
  return {path,witnessPath,backupPath,candidatePath,dir,pd,wd,host,session,db,clock,open,close,enroll,approve,backup,restore};
}
test('guarded policy requires the external witness and distinct directories',t=>{
  const e=env(t);
  assert.throws(()=>openPersistentPolicy({path:e.path,db:e.db,clock:e.clock}));
  assert.throws(()=>openAnchoredPolicy({path:e.path,witnessPath:join(e.wd,'missing.sqlite'),db:e.db,clock:e.clock}));
  assert.throws(()=>initializeAnchoredPolicy({path:join(e.pd,'same.sqlite'),witnessPath:join(e.pd,'witness.sqlite'),now:100}),/Separate/);
  assert.equal(e.host.status().mode,'unbound');
});
test('unrelated witness rejected without touching replay store',t=>{
  const e=env(t),other=env(t);assert.throws(()=>e.open(e.path,other.witnessPath),/Unrelated witness/);
  assert.equal(e.db.calls,0);
});
test('guarded enrollment, one acceptance among 16 and independent witness survives reopen',async t=>{
  const e=env(t);e.enroll();e.host.resume();const a=e.approve();
  const all=await Promise.allSettled(Array.from({length:16},()=>e.host.approve(a)));
  assert.equal(all.filter(r=>r.status==='fulfilled').length,1);assert.equal(e.db.count(),1);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:1});
  e.close(e.host);const reopened=e.open();assert.equal(reopened.status().armed,false);assert.deepEqual(reopened.counts(),{intents:1,accepted:1});
});
test('backup requires paused or revoked state and never overwrites existing file',t=>{
  const e=env(t);assert.throws(()=>e.backup(),/paused or revoked/);
  e.enroll();e.host.resume();assert.throws(()=>e.backup(),/paused or revoked/);
  e.host.stop();const b=e.backup();assert.equal(b.mode,'paused');assert.match(b.digest,/^[0-9a-f]{64}$/);
  const before=readFileSync(e.backupPath);assert.throws(()=>e.backup());assert.ok(readFileSync(e.backupPath).equals(before));
});
test('latest backup restored into new recovering candidate; old policy and stale approval rejected',async t=>{
  const e=env(t);e.enroll();e.host.resume();const old=e.approve();await e.host.approve(old);
  e.host.stop();e.backup();const freshReplay=replay(t),candidate=e.restore(freshReplay);
  assert.equal(candidate.status().mode,'recovering');assert.equal(candidate.status().armed,false);
  assert.throws(()=>e.host.status(),/commitment mismatch/);assert.throws(()=>e.open(),/commitment mismatch/);
  assert.throws(()=>candidate.resume());candidate.completeRecovery(freshReplay);
  assert.equal(candidate.status().mode,'paused');candidate.resume();
  await assert.rejects(candidate.approve(old),/epoch/);assert.equal(freshReplay.calls,0);
  assert.equal((await candidate.approve(e.approve(candidate))).deploy,false);assert.deepEqual(candidate.counts(),{intents:2,accepted:2});
});
test('old backup denied after subsequent policy state change',t=>{
  const e=env(t);e.enroll();e.backup();e.host.resume();e.host.stop();
  assert.throws(()=>e.restore(),/commitment mismatch/);assert.equal(existsSync(e.candidatePath),false);
});
test('backup predating terminal revocation cannot resurrect access',t=>{
  const e=env(t);e.enroll();e.backup();e.host.revoke();
  assert.throws(()=>e.restore(),/commitment mismatch/);assert.equal(e.host.status().mode,'revoked');
});
test('latest revoked backup restores only revoked state',t=>{
  const e=env(t);e.enroll();e.host.revoke();e.backup();const c=e.restore();
  assert.equal(c.status().mode,'revoked');assert.equal(c.status().armed,false);assert.throws(()=>c.resume());assert.throws(()=>c.beginRecovery());
});
test('tampered valid SQLite backup fails logical commitment',t=>{
  const e=env(t);e.enroll();e.backup();const s=new DatabaseSync(e.backupPath);try{s.exec('UPDATE policy_state SET last_clock=101')}finally{s.close()}
  assert.throws(()=>e.restore(),/commitment mismatch/);assert.equal(existsSync(e.candidatePath),false);
});
test('unreadable backup and pre-existing candidate fail closed',t=>{
  const e=env(t);e.enroll();e.backup();writeFileSync(e.candidatePath,'do not overwrite');
  assert.throws(()=>e.restore());assert.equal(readFileSync(e.candidatePath,'utf8'),'do not overwrite');
  writeFileSync(e.backupPath,'invalid SQLite');
  assert.throws(()=>e.restore());assert.equal(e.host.status().mode,'paused');
});
test('rollback of policy file alone detected by independent current witness',t=>{
  const e=env(t);e.enroll();e.backup();e.host.resume();e.host.revoke();e.close(e.host);
  // Open the older snapshot against the newer witness, without replacing anything.
  assert.throws(()=>e.open(e.backupPath),/commitment mismatch/);
  assert.equal(e.open().status().mode,'revoked');
});
test('failed witness write after committed intent fails closed before replay call',async t=>{
  const e=env(t);e.enroll();e.host.resume();const a=e.approve();
  const w=new DatabaseSync(e.witnessPath);try{w.exec("CREATE TRIGGER simulated_disk_failure BEFORE INSERT ON witness_checkpoints BEGIN SELECT RAISE(ABORT,'simulated unavailable witness'); END")}finally{w.close()}
  await assert.rejects(e.host.approve(a),/Witness failure/);assert.equal(e.db.calls,0);
  assert.throws(()=>e.host.status(),/commitment mismatch/);assert.throws(()=>e.open(),/commitment mismatch/);
});
test('witness checkpoints cannot be casually updated/deleted',t=>{
  const e=env(t);e.enroll();const w=new DatabaseSync(e.witnessPath);
  try{assert.throws(()=>w.exec('DELETE FROM witness_checkpoints'));assert.throws(()=>w.exec("UPDATE witness_checkpoints SET digest='bad'"))}finally{w.close()}
});
test('guarded policy allows emergency revoke between replay call and completion',async t=>{
  let release;const barrier=new Promise(r=>{release=r});const db=replay(t,()=>barrier);
  const e=env(t,db);e.enroll();e.host.resume();const p=e.host.approve(e.approve());
  const admin=e.open();admin.revoke();release();await assert.rejects(p,/Policy changed/);
  assert.deepEqual(admin.counts(),{intents:1,accepted:0});assert.equal(admin.status().mode,'revoked');
});

test('witness rollback alone detected against current policy',t=>{
  const e=env(t);e.enroll();
  const oldWitness=join(e.wd,'old.sqlite'),w=new DatabaseSync(e.witnessPath);try{w.prepare('VACUUM INTO ?').run(oldWitness)}finally{w.close()}
  e.host.resume();e.host.revoke();
  assert.throws(()=>e.open(e.path,oldWitness),/commitment mismatch/);
  assert.equal(e.host.status().mode,'revoked');
});
test('witness failure after replay reservation suppresses completed response',async t=>{
  let e;
  const db=replay(t,()=>{
    const w=new DatabaseSync(e.witnessPath);try{
      w.exec("CREATE TRIGGER simulated_final_write_failure BEFORE INSERT ON witness_checkpoints BEGIN SELECT RAISE(ABORT,'simulated final witness failure'); END");
    }finally{w.close()}
  });
  e=env(t,db);e.enroll();e.host.resume();
  await assert.rejects(e.host.approve(e.approve()),/Witness failure/);
  assert.equal(db.count(),1);assert.throws(()=>e.host.status(),/commitment mismatch/);
  assert.throws(()=>e.open(),/commitment mismatch/);
});
