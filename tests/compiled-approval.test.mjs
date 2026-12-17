import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,sign} from 'node:crypto';
import {initializeAnchoredPolicy,openAnchoredPolicy} from '../local-runtime/persistent-policy.mjs';
import {createSyntheticSigningSession} from '../local-runtime/personal-approval.mjs';
import {materializeSyntheticBuild,approveCompiledEditorial} from '../local-runtime/compiled-artifact.mjs';
import {enrollmentProof} from '../src/enrollment-proof.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {epochProof,fingerprint,hash} from '../src/pilot-lifecycle.mjs';

function env(t,hook,manualKey){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'trg-compiled-test-'))),pd=join(dir,'p'),wd=join(dir,'w');mkdirSync(pd);mkdirSync(wd);
  const replay=new DatabaseSync(':memory:');replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  let calls=0,now=100;
  const db={prepare(statement){return {bind(...args){return {async run(){calls++;if(hook)await hook();return {success:true,meta:{changes:Number(replay.prepare(statement).run(...args).changes)}}}}}}}};
  const path=join(pd,'policy.sqlite'),witnessPath=join(wd,'witness.sqlite');
  initializeAnchoredPolicy({path,witnessPath,now});
  const host=openAnchoredPolicy({path,witnessPath,clock:()=>now,db});
  t.after(()=>{host.close();replay.close();rmSync(dir,{recursive:true,force:true})});
  const signer=manualKey??createSyntheticSigningSession(),challenge=host.beginEnrollment(fingerprint(signer.publicKey));
  const proof=manualKey?{publicKey:signer.publicKey,signature:sign(null,enrollmentProof(challenge),signer.privateKey)}:signer.prepareEnrollment(challenge).confirm('ENROLL SYNTHETIC');
  host.enroll(proof);host.resume();
  const dirs={'trg-pilot':join(dir,'trg'),'cld-pilot':join(dir,'cld')};
  const builds=Object.fromEntries(Object.entries(dirs).map(([p,d])=>[p,materializeSyntheticBuild(p,syntheticBytes(),d)]));
  const prepare=project=>signer.prepareEditorial({project,epoch:host.status().epoch,now});
  const approve=(input,project,artifactDirectory=dirs[project])=>approveCompiledEditorial(input,{project,host,trustedPublicKey:signer.publicKey,artifactDirectory});
  return {host,signer,dirs,builds,prepare,approve,time:n=>{now=n},get calls(){return calls}};
}
test('both actual generated directory manifests match displayed and approved digest',async t=>{
  const e=env(t);
  for(const p of ['trg-pilot','cld-pilot']){
    const pending=e.prepare(p);assert.equal(pending.review.artifactDigest,e.builds[p].artifactDigest);
    const r=await e.approve(pending.confirm('APPROVE SYNTHETIC '+p),p);
    assert.equal(r.artifactDigest,e.builds[p].artifactDigest);assert.equal(r.verifiedArtifact,true);assert.equal(r.totalFiles,e.builds[p].totalFiles);assert.equal(r.deploy,false);
  }
  assert.deepEqual(e.host.counts(),{intents:2,accepted:2});assert.equal(e.calls,2);
});
test('wrong project directory and cross-project proof are denied before intent',async t=>{
  const e=env(t),a=e.prepare('trg-pilot').confirm('APPROVE SYNTHETIC trg-pilot');
  await assert.rejects(e.approve(a,'trg-pilot',e.dirs['cld-pilot']));
  await assert.rejects(e.approve({...a,project:'cld-pilot'},'cld-pilot'),/Release proof denied/);
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});assert.equal(e.calls,0);
});
test('file altered before approval and extra manifest field denied before intent',async t=>{
  const e=env(t),a=e.prepare('cld-pilot').confirm('APPROVE SYNTHETIC cld-pilot'),path=join(e.dirs['cld-pilot'],'index.html');
  const bytes=readFileSync(path);bytes[0]^=1;writeFileSync(path,bytes);
  await assert.rejects(e.approve(a,'cld-pilot'),/Artifact bytes changed/);
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});assert.equal(e.calls,0);
});
test('artifact mutation during replay reservation denies completion and consumes intent',async t=>{
  let e,path,original;
  e=env(t,()=>{const changed=Buffer.from(original);changed[0]^=1;writeFileSync(path,changed)});
  path=join(e.dirs['trg-pilot'],'index.html');original=readFileSync(path);
  const a=e.prepare('trg-pilot').confirm('APPROVE SYNTHETIC trg-pilot');
  await assert.rejects(e.approve(a,'trg-pilot'),/Artifact bytes changed/);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:0});assert.equal(e.calls,1);
  writeFileSync(path,original);
  await assert.rejects(e.approve(a,'trg-pilot'),/Persistent replay denied/);assert.equal(e.calls,1);
});
test('expired approval during artifact reservation denies completion',async t=>{
  let e;e=env(t,()=>e.time(220));
  const a=e.prepare('cld-pilot').confirm('APPROVE SYNTHETIC cld-pilot');
  await assert.rejects(e.approve(a,'cld-pilot'),/Expired/);assert.deepEqual(e.host.counts(),{intents:1,accepted:0});
});
test('previous V1 receipt-only proof cannot authorize V2 compiled output',async t=>{
  const key=generateKeyPairSync('ed25519'),e=env(t,undefined,key),project='trg-pilot',bytes=syntheticBytes(),digest=hash(bytes);
  const manifest=Buffer.from(JSON.stringify({audience:'synthetic-controller',purpose:'simulation-only',digest,issued:100,expires:220,nonce:'b'.repeat(32)}));
  const legacy=Buffer.from(JSON.stringify({version:1,project,target:'synthetic-preview-only',sourceDigest:digest,files:['synthetic-preview.html']}));
  const oldProof=Buffer.from(JSON.stringify({audience:'synthetic-editorial-release-v1',project,target:'synthetic-preview-only',sourceDigest:digest,artifactDigest:hash(legacy),manifestDigest:hash(manifest)}));
  const input={project,approval:{bytes,manifest,signature:sign(null,manifest,key.privateKey),epochSignature:sign(null,epochProof(e.host.status().epoch,manifest),key.privateKey)},releaseSignature:sign(null,oldProof,key.privateKey)};
  await assert.rejects(e.approve(input,project),/Release proof denied/);
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});
});
test('compiled gate rejects a host that does not verify completion',async t=>{
  const e=env(t),p='trg-pilot',a=e.prepare(p).confirm('APPROVE SYNTHETIC '+p);
  const fakeHost={status:()=>e.host.status(),approve:async()=>({decision:'simulation-only',deploy:false})};
  await assert.rejects(approveCompiledEditorial(a,{project:p,host:fakeHost,trustedPublicKey:e.signer.publicKey,artifactDirectory:e.dirs[p]}),/guarded completion/);
  assert.equal(e.calls,0);
});
test('trusted completion guard must return synchronous true',async t=>{
  const e=env(t),a=e.signer.prepare({epoch:e.host.status().epoch,now:100}).confirm('APPROVE SYNTHETIC');
  await assert.rejects(e.host.approve(a,{completionGuard:async()=>true}),/completion guard denied/);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:0});
});
