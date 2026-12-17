import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createSyntheticCustodyExercise,createSyntheticSigningSession} from '../local-runtime/personal-approval.mjs';
import {initializeAnchoredPolicy,openAnchoredPolicy} from '../local-runtime/persistent-policy.mjs';
import {approveEditorial,syntheticBuildReceipt} from '../src/editorial-release.mjs';
import {fingerprint} from '../src/pilot-lifecycle.mjs';
import {syntheticBytes} from '../src/controller.mjs';

function exercise(t){const e=createSyntheticCustodyExercise();t.after(()=>e.close());return e}
function env(t){
  const dir=mkdtempSync(join(tmpdir(),'editorial-custody-')),p=join(dir,'p'),w=join(dir,'w');mkdirSync(p);mkdirSync(w);
  const path=join(p,'policy.sqlite'),witnessPath=join(w,'witness.sqlite'),clock=()=>100;
  const replay=new DatabaseSync(':memory:');replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  let calls=0;
  const db={prepare(statement){return {bind(...args){return {async run(){calls++;return {success:true,meta:{changes:Number(replay.prepare(statement).run(...args).changes)}}}}}}}};
  initializeAnchoredPolicy({path,witnessPath,now:100});
  const host=openAnchoredPolicy({path,witnessPath,clock,db});
  t.after(()=>{host.close();replay.close();rmSync(dir,{recursive:true,force:true})});
  const e=exercise(t),archive=e.encryptedBackup();
  const backup=join(dir,'test-key.enc');writeFileSync(backup,archive,{mode:0o600,flag:'wx'});
  const signer=e.recover(readFileSync(backup),e.fingerprint);
  host.enroll(signer.prepareEnrollment(host.beginEnrollment(e.fingerprint)).confirm('ENROLL SYNTHETIC'));host.resume();
  const prepare=project=>signer.prepareEditorial({project,epoch:host.status().epoch,now:100});
  const approve=(input,project,trustedPublicKey=signer.publicKey)=>approveEditorial(input,{project,host,trustedPublicKey});
  return {host,signer,prepare,approve,get calls(){return calls}};
}
test('encrypted synthetic key recovery keeps exact public fingerprint and no plaintext key export',t=>{
  const e=exercise(t),backup=e.encryptedBackup(),recovered=e.recover(backup,e.fingerprint);
  assert.equal(fingerprint(recovered.publicKey),e.fingerprint);assert.equal(recovered.privateKey,undefined);assert.equal(e.password,undefined);
  assert.ok(Buffer.isBuffer(backup));assert.notDeepEqual(backup,exercise(t).encryptedBackup());
});
test('incorrect independently observed fingerprint denies recovery',t=>{
  const e=exercise(t);assert.throws(()=>e.recover(e.encryptedBackup(),'0'.repeat(64)),/fingerprint/);
});
test('tampered encrypted backup, truncated backup and wrong synthetic custodian denied',t=>{
  const e=exercise(t),other=exercise(t),backup=e.encryptedBackup();
  const changed=Buffer.from(backup);changed[changed.length-1]^=1;assert.throws(()=>e.recover(changed,e.fingerprint));
  assert.throws(()=>e.recover(backup.subarray(0,-1),e.fingerprint));
  assert.throws(()=>other.recover(backup,other.fingerprint));
  // Even replacing the public fingerprint field with the other custodian's pin
  // cannot make the authenticated encrypted content decrypt under a different secret.
  const forged=Buffer.from(backup),offset=Buffer.byteLength('TRG-SYNTHETIC-CUSTODY-v1\0');
  Buffer.from(other.fingerprint,'hex').copy(forged,offset);
  assert.throws(()=>other.recover(forged,other.fingerprint));
});
test('closed custody exercise cannot decrypt or export another backup',()=>{
  const e=createSyntheticCustodyExercise(),backup=e.encryptedBackup(),fingerprint=e.fingerprint;e.close();
  assert.throws(()=>e.recover(backup,fingerprint),/closed/);assert.throws(()=>e.encryptedBackup(),/closed/);
});
test('receipts are project-specific, synthetic and deterministic',()=>{
  const a=syntheticBuildReceipt('trg-pilot',syntheticBytes()),b=syntheticBuildReceipt('cld-pilot',syntheticBytes());
  assert.equal(a.sourceDigest,b.sourceDigest);assert.notEqual(a.artifactDigest,b.artifactDigest);
  assert.deepEqual(a,syntheticBuildReceipt('trg-pilot',syntheticBytes()));
  assert.throws(()=>syntheticBuildReceipt('production',syntheticBytes()));assert.throws(()=>syntheticBuildReceipt('cld-pilot',Buffer.from('other')));
});
test('recovered synthetic key enrolls and authorizes each project separately, never deploys',async t=>{
  const e=env(t);
  for(const project of ['trg-pilot','cld-pilot']){
    const p=e.prepare(project);assert.equal(p.review.project,project);assert.equal(p.review.target,'synthetic-preview-only');assert.equal(p.review.deploy,false);
    const a=p.confirm('APPROVE SYNTHETIC '+project);
    const r=await e.approve(a,project);assert.equal(r.project,project);assert.equal(r.artifactDigest,p.review.artifactDigest);assert.equal(r.deploy,false);
  }
  assert.deepEqual(e.host.counts(),{intents:2,accepted:2});assert.equal(e.calls,2);
});
test('approval for TRG cannot authorize CLD even if outer project field changed',async t=>{
  const e=env(t),a=e.prepare('trg-pilot').confirm('APPROVE SYNTHETIC trg-pilot');
  await assert.rejects(e.approve(a,'cld-pilot'),/Project mismatch/);
  await assert.rejects(e.approve({...a,project:'cld-pilot'},'cld-pilot'),/Release proof denied/);
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});assert.equal(e.calls,0);
});
test('wrong confirmation or cancellation never signs a project release',t=>{
  const e=env(t),p=e.prepare('cld-pilot');assert.equal(p.confirm('APPROVE SYNTHETIC trg-pilot'),null);assert.throws(()=>p.confirm('APPROVE SYNTHETIC cld-pilot'));
  assert.equal(e.prepare('trg-pilot').confirm('NO'),null);assert.equal(e.calls,0);
});
test('wrong public key and tampered release proof rejected before intent',async t=>{
  const e=env(t),a=e.prepare('trg-pilot').confirm('APPROVE SYNTHETIC trg-pilot');
  await assert.rejects(e.approve(a,'trg-pilot',createSyntheticSigningSession().publicKey),/Untrusted public key/);
  a.releaseSignature[0]^=1;await assert.rejects(e.approve(a,'trg-pilot'),/Release proof denied/);
  assert.equal(e.calls,0);
});
test('signed project approval consumed once; tampered artifact bytes cannot be approved',async t=>{
  const e=env(t),a=e.prepare('cld-pilot').confirm('APPROVE SYNTHETIC cld-pilot');
  const tampered={...a,approval:{...a.approval,bytes:Buffer.from('not synthetic')}};
  await assert.rejects(e.approve(tampered,'cld-pilot'),/Non-allowlisted/);
  assert.equal((await e.approve(a,'cld-pilot')).deploy,false);
  await assert.rejects(e.approve(a,'cld-pilot'),/Persistent replay denied/);assert.equal(e.calls,1);
});


for(const [project,input,decision] of [
  ['trg-pilot','ENROLL SYNTHETIC\nAPPROVE SYNTHETIC trg-pilot\n','simulation-only'],
  ['cld-pilot','ENROLL SYNTHETIC\nAPPROVE SYNTHETIC cld-pilot\n','simulation-only'],
  ['trg-pilot','ENROLL SYNTHETIC\nAPPROVE SYNTHETIC cld-pilot\n','cancelled'],
  ['cld-pilot','NO\n','cancelled']
])test('guarded local custody demo '+project+' '+decision,()=>{
  const path=fileURLToPath(new URL('../local-runtime/guarded-demo.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[path,project],{input,encoding:'utf8',timeout:15000});
  assert.equal(r.status,0,r.stderr);assert.ok(r.stdout.includes('"decision":"'+decision+'","deploy":false'));
});
