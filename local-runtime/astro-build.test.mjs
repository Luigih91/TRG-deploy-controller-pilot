import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {buildAstroSnapshot,trustedAstroReceipt,exportAstroArchive,verifyAstroArchive} from '../astro-pilot/build-snapshot.mjs';
import {approveAstroSnapshot} from '../astro-pilot/approve-snapshot.mjs';
import {compileSynthetic} from '../src/static-build.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {fingerprint,hash} from '../src/pilot-lifecycle.mjs';
import {createSyntheticSigningSession} from './personal-approval.mjs';
import {initializeAnchoredPolicy,openAnchoredPolicy,restoreAnchoredPolicy} from './persistent-policy.mjs';
import {createGuardedBackup} from './policy-witness.mjs';

const projects=['trg-pilot','cld-pilot'],bytes=syntheticBytes();
const snapshots=Object.fromEntries(projects.map(p=>[p,buildAstroSnapshot(p,bytes)]));
for(const project of projects){
  test(project+' Astro build reproducible byte-for-byte; every prior reference route preserved',()=>{
    const first=snapshots[project],second=buildAstroSnapshot(project,bytes);
    assert.deepEqual(first.receipt,second.receipt);
    assert.equal(first.manifest,second.manifest);
    for(const f of first.paths)assert.ok(first.read(f).equals(second.read(f)));
    for(const path of compileSynthetic(project,bytes).files.keys())assert.ok(first.paths.includes(path));
    assert.equal(first.metrics.brokenLinks,0);
    assert.equal(first.metrics.htmlPages,project==='trg-pilot'?13:9);
  });
}
test('CLD taxonomy, static content index and empty podcast archive are present',()=>{
  const s=snapshots['cld-pilot'];
  for(const path of ['economia','sport','cinema','teatro','ricerca','podcast'])assert.ok(s.paths.includes(path+'/index.html'));
  assert.match(s.read('ricerca/index.html').toString(),/synthetic-example/);
  assert.match(s.read('podcast/index.html').toString(),/Nessun episodio reale/);
});
test('isolated Astro dependency override exercises actual SVGO selector optimization',()=>{
  const require=createRequire(new URL('../astro-pilot/package.json',import.meta.url));
  const {optimize}=require('svgo');
  const svg='<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:red}</style><path class="a" d="M0 0h1v1z"/></svg>';
  assert.match(optimize(svg).data,/fill:red/);
  assert.equal(JSON.parse(readFileSync(new URL('../astro-pilot/node_modules/css-what/package.json',import.meta.url))).version,'8.1.0');
});
test('input allowlist, trusted snapshot identity and defensive immutable copies',()=>{
  const p='trg-pilot',s=snapshots[p];
  assert.throws(()=>buildAstroSnapshot(p,Buffer.from('invalid')));
  assert.throws(()=>buildAstroSnapshot('unknown',bytes));
  assert.throws(()=>trustedAstroReceipt({...s},p),/Untrusted/);
  assert.throws(()=>trustedAstroReceipt(s,'cld-pilot'),/Untrusted/);
  const a=s.read('index.html');const original=hash(a);a.fill(0);assert.equal(hash(s.read('index.html')),original);
  assert.throws(()=>s.read('../index.html'));assert.throws(()=>s.paths.push('foreign'));
  const archive=exportAstroArchive(s,p);assert.deepEqual(verifyAstroArchive(s,p,archive),s.receipt);
  archive[archive.length-2]^=1;assert.throws(()=>verifyAstroArchive(s,p,archive),/Archive mismatch/);
});
function env(t,hook){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'astro-evidence-'))),pd=join(dir,'p'),wd=join(dir,'w');mkdirSync(pd);mkdirSync(wd);
  const replay=new DatabaseSync(':memory:');replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  let now=100,calls=0;
  const db={prepare(statement){return {bind(...args){return {async run(){calls++;if(hook)await hook();return {success:true,meta:{changes:Number(replay.prepare(statement).run(...args).changes)}}}}}}}};
  const path=join(pd,'policy.sqlite'),witnessPath=join(wd,'witness.sqlite');
  initializeAnchoredPolicy({path,witnessPath,now});
  let host=openAnchoredPolicy({path,witnessPath,db,clock:()=>now});
  const signer=createSyntheticSigningSession(),fp=fingerprint(signer.publicKey);
  host.enroll(signer.prepareEnrollment(host.beginEnrollment(fp)).confirm('ENROLL SYNTHETIC'));host.resume();
  t.after(()=>{host.close();replay.close();rmSync(dir,{recursive:true,force:true})});
  const prepare=p=>signer.prepareAstroEditorial({project:p,epoch:host.status().epoch,now,snapshot:snapshots[p]});
  const approve=(a,p,s=snapshots[p])=>approveAstroSnapshot(a,{project:p,host,trustedPublicKey:signer.publicKey,snapshot:s});
  const nonce=a=>JSON.parse(a.approval.manifest).nonce;
  return {get host(){return host},signer,fp,prepare,approve,nonce,time:n=>{now=n},get calls(){return calls},path,witnessPath,
    restore(){host.stop();const backupPath=join(pd,'backup.sqlite'),candidatePath=join(pd,'candidate.sqlite');createGuardedBackup({path,witnessPath,backupPath});host.close();host=restoreAnchoredPolicy({backupPath,witnessPath,candidatePath,db,clock:()=>now});host.completeRecovery(db);host.resume();}
  };
}
const confirmation=p=>'APPROVE ASTRO SYNTHETIC '+p;
test('V3 approvals persist exact project and artifact digest; archive is detached',async t=>{
  const e=env(t);
  for(const p of projects){
    const pending=e.prepare(p);assert.equal(pending.review.artifactDigest,snapshots[p].receipt.artifactDigest);
    const a=pending.confirm(confirmation(p)),r=await e.approve(a,p);
    const evidence=e.host.artifactEvidence(e.fp,e.nonce(a));
    assert.equal(evidence.artifact_digest,r.artifactDigest);assert.equal(evidence.project,p);assert.equal(evidence.approval_manifest_digest,hash(a.approval.manifest));assert.equal(evidence.accepted,true);
    const copy=r.read('index.html');copy.fill(0);assert.ok(r.read('index.html').equals(snapshots[p].read('index.html')));
    assert.deepEqual(verifyAstroArchive(snapshots[p],p,r.archive()),snapshots[p].receipt);
    assert.equal(r.deploy,false);await assert.rejects(e.approve(a,p),/Persistent replay denied/);
  }
  assert.deepEqual(e.host.counts(),{intents:2,accepted:2});assert.equal(e.calls,2);
});
test('wrong project, altered proof, copied snapshot and old V2 signature denied',async t=>{
  const e=env(t),p='trg-pilot',a=e.prepare(p).confirm(confirmation(p));
  await assert.rejects(e.approve({...a,project:'cld-pilot'},'cld-pilot'),/Astro release proof denied/);
  await assert.rejects(e.approve(a,p,{...snapshots[p]}),/Untrusted/);
  const sig=Buffer.from(a.releaseSignature);sig[0]^=1;await assert.rejects(e.approve({...a,releaseSignature:sig},p),/Astro release proof denied/);
  const old=e.signer.prepareEditorial({project:p,epoch:e.host.status().epoch,now:100}).confirm('APPROVE SYNTHETIC '+p);
  await assert.rejects(e.approve(old,p),/Astro release proof denied/);
  assert.deepEqual(e.host.counts(),{intents:0,accepted:0});
});
test('immutable archive mutation during D1 reservation does not affect approved bytes',async t=>{
  const p='trg-pilot',copy=exportAstroArchive(snapshots[p],p),e=env(t,()=>copy.fill(0));
  const a=e.prepare(p).confirm(confirmation(p)),r=await e.approve(a,p);
  assert.deepEqual(verifyAstroArchive(snapshots[p],p,r.archive()),snapshots[p].receipt);
  assert.throws(()=>verifyAstroArchive(snapshots[p],p,copy));assert.equal(e.host.artifactEvidence(e.fp,e.nonce(a)).accepted,true);
});
test('expiry during reservation retains evidence but no accepted event or handoff',async t=>{
  let e;e=env(t,()=>e.time(220));const p='cld-pilot',a=e.prepare(p).confirm(confirmation(p));
  await assert.rejects(e.approve(a,p),/Expired/);assert.equal(e.host.artifactEvidence(e.fp,e.nonce(a)).accepted,false);
  assert.deepEqual(e.host.counts(),{intents:1,accepted:0});
});
test('witness-backed backup and restore retain evidence; stale approval denied',async t=>{
  const e=env(t),p='trg-pilot',a=e.prepare(p).confirm(confirmation(p));await e.approve(a,p);
  const evidence=e.host.artifactEvidence(e.fp,e.nonce(a));e.restore();
  assert.deepEqual(e.host.artifactEvidence(e.fp,e.nonce(a)),evidence);
  await assert.rejects(e.approve(a,p),/epoch/);
  const other='cld-pilot';assert.equal((await e.approve(e.prepare(other).confirm(confirmation(other)),other)).deploy,false);
});
test('synthetic artifact evidence cannot be updated/deleted; witness detects bypass',async t=>{
  const e=env(t),p='trg-pilot',a=e.prepare(p).confirm(confirmation(p));await e.approve(a,p);
  const sql=new DatabaseSync(e.path);
  try{
    assert.throws(()=>sql.exec("UPDATE policy_artifact_intents SET artifact_digest='"+'a'.repeat(64)+"'"));
    assert.throws(()=>sql.exec('DELETE FROM policy_artifact_intents'));
    sql.exec('DROP TRIGGER artifacts_no_update');
    assert.throws(()=>e.host.status(),/commitment mismatch/);
  }finally{sql.close()}
});
test('legacy V2 policy stays usable for old synthetic tests and denies V3 Astro without migration',async t=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'astro-v2-'))),pd=join(dir,'p'),wd=join(dir,'w');mkdirSync(pd);mkdirSync(wd);
  const path=join(pd,'policy.sqlite'),witnessPath=join(wd,'witness.sqlite');
  const sql=new DatabaseSync(path);
  const {initializeWitness,policyCommitment}=await import('./policy-witness.mjs');
  try{
    sql.exec(readFileSync(new URL('../sql/persistent-policy.sql',import.meta.url),'utf8').split('-- V3 Astro artifact evidence:')[0]);
    sql.prepare("INSERT INTO policy_state(id,guard_id,mode,epoch,last_clock) VALUES(1,?,'unbound',?,100)").run('a'.repeat(32),'b'.repeat(32));
    sql.prepare("INSERT INTO policy_events(action,epoch,at) VALUES('initialize',?,100)").run('b'.repeat(32));
    sql.exec('PRAGMA user_version=2');initializeWitness(witnessPath,policyCommitment(sql));
  }finally{sql.close()}
  const replay=new DatabaseSync(':memory:');replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  const db={prepare(statement){return {bind(...args){return {async run(){return {success:true,meta:{changes:Number(replay.prepare(statement).run(...args).changes)}}}}}}}};
  const host=openAnchoredPolicy({path,witnessPath,db,clock:()=>100}),signer=createSyntheticSigningSession();
  t.after(()=>{host.close();replay.close();rmSync(dir,{recursive:true,force:true})});
  host.enroll(signer.prepareEnrollment(host.beginEnrollment(fingerprint(signer.publicKey))).confirm('ENROLL SYNTHETIC'));host.resume();
  const old=signer.prepare({epoch:host.status().epoch,now:100}).confirm('APPROVE SYNTHETIC');assert.equal((await host.approve(old)).deploy,false);
  const project='trg-pilot',snapshot=snapshots[project],a=signer.prepareAstroEditorial({project,epoch:host.status().epoch,now:100,snapshot}).confirm(confirmation(project));
  await assert.rejects(approveAstroSnapshot(a,{project,host,trustedPublicKey:signer.publicKey,snapshot}),/V3 policy/);
  assert.deepEqual(host.counts(),{intents:1,accepted:1});
});
test('both immutable Astro snapshots serve every static route and asset on ephemeral loopback only',async t=>{
  const {createServer}=await import('node:http');
  for(const p of projects){
    const s=snapshots[p];
    const server=createServer((req,res)=>{
      const url=req.url??'';
      const path=url.endsWith('/')?url.slice(1)+'index.html':url.slice(1);
      if(req.method!=='GET'||!s.paths.includes(path)){res.statusCode=404;res.end();return}
      res.setHeader('content-type',path.endsWith('.html')?'text/html; charset=utf-8':path.endsWith('.css')?'text/css; charset=utf-8':'text/plain; charset=utf-8');
      res.end(s.read(path));
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
    try{
      const base='http://127.0.0.1:'+server.address().port;
      for(const path of s.paths){
        const route=path.endsWith('index.html')?'/'+path.slice(0,-10):'/'+path;
        const r=await fetch(base+route);assert.equal(r.status,200);assert.ok(Buffer.from(await r.arrayBuffer()).equals(s.read(path)));
      }
      assert.equal((await fetch(base+'/build-manifest.json')).status,404);
      assert.equal((await fetch(base+'/unknown/')).status,404);
    }finally{await new Promise(resolve=>server.close(resolve))}
  }
});
