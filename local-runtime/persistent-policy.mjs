import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {closeSync,lstatSync,openSync,readFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {createPublicKey,randomBytes,verify} from 'node:crypto';
import {verifyApproval} from '../src/approval.mjs';
import {reserve} from '../src/d1-reservation.mjs';
import {epochProof,fingerprint,hash} from '../src/pilot-lifecycle.mjs';
import {astroReleaseProof,trustedAstroReceipt} from '../astro-pilot/build-snapshot.mjs';
import {enrollmentProof,ENROLLMENT_AUDIENCE,ENROLLMENT_TARGET} from '../src/enrollment-proof.mjs';
import {independentPaths,initializeWitness,openWitness,policyCommitment,guardedTransaction,copyGuardedCandidate} from './policy-witness.mjs';

const fresh=()=>randomBytes(16).toString('hex');
const validClock=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-120;
const schema=()=>readFileSync(new URL('../sql/persistent-policy.sql',import.meta.url),'utf8');

function transaction(sql,fn){
  sql.exec('BEGIN IMMEDIATE');
  try{const x=fn();sql.exec('COMMIT');return x}
  catch(e){try{sql.exec('ROLLBACK')}catch{}throw e}
}
function connect(path){
  assert.ok(typeof path==='string' && isAbsolute(path) && lstatSync(path).isFile(),'Existing regular local policy file required');
  const sql=new DatabaseSync(path);
  try{
    sql.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    return sql;
  }catch(e){sql.close();throw e}
}
function event(sql,action,epoch,now,signer=null,nonce=null){
  sql.prepare('INSERT INTO policy_events(action,epoch,at,signer,nonce) VALUES(?,?,?,?,?)').run(action,epoch,now,signer,nonce);
}
// Separate creation operation; opening a missing/corrupt store must never initialize it.
function initializeFile(path,now,guardId){
  assert.ok(typeof path==='string' && isAbsolute(path) && validClock(now));
  closeSync(openSync(path,'wx',0o600));
  const sql=connect(path);
  try{
    transaction(sql,()=>{
      sql.exec(schema());
      const epoch=fresh();
      sql.prepare("INSERT INTO policy_state(id,guard_id,mode,epoch,last_clock) VALUES(1,?,'unbound',?,?)").run(guardId,epoch,now);
      event(sql,'initialize',epoch,now);
      sql.exec('PRAGMA user_version=3');
    });
  }finally{sql.close()}
}

export function initializePolicy(path,now){initializeFile(path,now,null)}
export function initializeAnchoredPolicy({path,witnessPath,now}){
  independentPaths(path,witnessPath);
  initializeFile(path,now,fresh());
  const sql=connect(path);
  try{initializeWitness(witnessPath,policyCommitment(sql))}finally{sql.close()}
}

const challengeFor=s=>Object.freeze({audience:ENROLLMENT_AUDIENCE,target:ENROLLMENT_TARGET,epoch:s.epoch,
  fingerprint:s.expected_fingerprint,nonce:s.challenge,issued:s.challenge_issued,expires:s.challenge_expires});
const readKey=s=>{
  const key=createPublicKey({key:Buffer.from(s.public_key),type:'spki',format:'der'});
  assert.equal(key.asymmetricKeyType,'ed25519');
  assert.equal(fingerprint(key),s.signer);
  return key;
};

// The administrative methods are trusted-host-only, never exposed as request endpoints.
// The policy file and clock are a separate trust boundary from the replay binding.
export function openPersistentPolicy({path,db,clock,witnessPath}){
  assert.ok(db&&typeof db.prepare==='function'&&typeof clock==='function');
  const sql=connect(path);
  const state=()=>{const s=sql.prepare('SELECT * FROM policy_state WHERE id=1').get();assert.ok(s,'Missing policy');return s};
  let witness,armedEpoch=null;
  const run=fn=>{try{return witness?guardedTransaction(sql,witness,fn):transaction(sql,fn)}
    catch(e){if(e.code==='WITNESS_FAILURE')armedEpoch=null;throw e}};
  const version=sql.prepare('PRAGMA user_version').get().user_version;
  try{
    assert.ok([2,3].includes(version),'Unsupported policy schema');
    assert.equal(sql.prepare('PRAGMA quick_check').get().quick_check,'ok','Corrupt policy');
    const s=state();if(s.signer!==null)readKey(s);
    if(s.guard_id!==null){independentPaths(path,witnessPath);witness=openWitness(witnessPath);run(()=>{});}
    else assert.equal(witnessPath,undefined,'Unexpected witness for unguarded policy');
  }catch(e){if(witness)witness.close();sql.close();throw e}
  const nowFor=s=>{const n=clock();assert.ok(validClock(n)&&n>=s.last_clock,'Clock rollback or invalid');return n};
  const tick=n=>sql.prepare('UPDATE policy_state SET last_clock=? WHERE id=1').run(n);
  const transition=(allowed,mode,rotate=true)=>{
    const next=run(()=>{
      const s=state();assert.ok(allowed.includes(s.mode),'Transition denied');
      // Emergency closure remains available even if the clock fails.
      const closing=mode==='revoked'||(mode==='paused'&&s.mode!=='recovering');
      let now;
      try{now=nowFor(s)}catch(e){if(!closing)throw e;now=s.last_clock}
      const epoch=rotate?fresh():s.epoch;
      sql.prepare('UPDATE policy_state SET mode=?,epoch=?,last_clock=? WHERE id=1').run(mode,epoch,now);
      const action={active:'resume',paused:s.mode==='recovering'?'complete-recovery':'stop',recovering:'begin-recovery',revoked:'revoke'}[mode];
      event(sql,action,epoch,now,s.signer);
      return epoch;
    });
    armedEpoch=mode==='active'?next:null;
  };
  return Object.freeze({
    status(){
      return run(()=>{const s=state();
      return Object.freeze({mode:s.mode,epoch:s.epoch,signer:s.signer,armed:s.mode==='active'&&armedEpoch===s.epoch,deploy:false})});
    },
    beginEnrollment(expectedFingerprint){
      assert.match(expectedFingerprint,/^[0-9a-f]{64}$/);
      return run(()=>{
        const s=state();assert.ok(['unbound','pending'].includes(s.mode),'Enrollment not allowed');
        const now=nowFor(s),epoch=fresh(),nonce=fresh();
        sql.prepare("UPDATE policy_state SET mode='pending',epoch=?,last_clock=?,expected_fingerprint=?,challenge=?,challenge_issued=?,challenge_expires=? WHERE id=1")
          .run(epoch,now,expectedFingerprint,nonce,now,now+120);
        event(sql,'enrollment-challenge',epoch,now,expectedFingerprint);
        return challengeFor(state());
      });
    },
    enroll(proof){
      assert.deepEqual(Object.keys(proof).sort(),['publicKey','signature']);
      assert.equal(proof.publicKey?.type,'public');assert.equal(proof.publicKey.asymmetricKeyType,'ed25519');
      assert.ok(Buffer.isBuffer(proof.signature)&&proof.signature.length===64);
      run(()=>{
        const s=state();assert.equal(s.mode,'pending','No pending enrollment');
        const now=nowFor(s);assert.ok(now>=s.challenge_issued&&now<s.challenge_expires,'Enrollment expired');
        const challenge=challengeFor(s),fp=fingerprint(proof.publicKey);
        assert.equal(fp,challenge.fingerprint,'Independent fingerprint mismatch');
        assert.ok(verify(null,enrollmentProof(challenge),proof.publicKey,proof.signature),'Enrollment proof denied');
        const epoch=fresh();
        sql.prepare("UPDATE policy_state SET mode='paused',epoch=?,last_clock=?,signer=?,public_key=?,challenge=NULL,expected_fingerprint=NULL,challenge_issued=NULL,challenge_expires=NULL WHERE id=1")
          .run(epoch,now,fp,proof.publicKey.export({type:'spki',format:'der'}));
        event(sql,'enroll',epoch,now,fp);
      });
    },
    resume(){transition(['paused'],'active',false)},
    stop(){transition(['active','paused'],'paused')},
    beginRecovery(){transition(['paused'],'recovering')},
    completeRecovery(replacement){
      assert.ok(replacement&&typeof replacement.prepare==='function');
      transition(['recovering'],'paused');
      db=replacement;
    },
    revoke(){transition(['paused','active','recovering'],'revoked')},
    counts(){
      return run(()=>Object.freeze({intents:sql.prepare('SELECT count(*) AS n FROM policy_intents').get().n,
        accepted:sql.prepare("SELECT count(*) AS n FROM policy_events WHERE action='accepted'").get().n}));
    },
    artifactEvidence(signer,nonce){
      assert.equal(version,3,'Astro evidence requires V3 policy');
      assert.match(signer,/^[0-9a-f]{64}$/);assert.match(nonce,/^[0-9a-f]{32}$/);
      return run(()=>{const row=sql.prepare(`SELECT a.project,a.artifact_digest,a.compiler_digest,a.approval_manifest_digest,
        EXISTS(SELECT 1 FROM policy_events e WHERE e.action='accepted' AND e.signer=a.signer AND e.nonce=a.nonce) AS accepted
        FROM policy_artifact_intents a WHERE signer=? AND nonce=?`).get(signer,nonce);
        return row?Object.freeze({...row,accepted:row.accepted===1}):null});
    },
    close(){armedEpoch=null;try{sql.close()}finally{if(witness)witness.close()}},
    async approve(input,{completionGuard,astroEvidence}={}){
      // Optional synchronous, trusted-host artifact verification; never part of request data.
      assert.ok(completionGuard===undefined||typeof completionGuard==='function');
      assert.deepEqual(Object.keys(input).sort(),['bytes','epochSignature','manifest','signature']);
      if(astroEvidence!==undefined){
        assert.equal(version,3,'Astro evidence requires V3 policy');
        assert.ok(witness&&typeof completionGuard==='function','Astro requires independent witness and completion guard');
      }
      const database=db;
      const attempt=run(()=>{
        const s=state();
        assert.ok(s.mode==='active'&&armedEpoch===s.epoch,'Pilot closed; explicit local resume required');
        const now=nowFor(s),key=readKey(s);
        const v=verifyApproval({bytes:input.bytes,manifest:input.manifest,signature:input.signature,publicKey:key,now});
        assert.ok(Buffer.isBuffer(input.epochSignature)&&input.epochSignature.length===64);
        assert.ok(verify(null,epochProof(s.epoch,input.manifest),key,input.epochSignature),'Wrong epoch or target');
        let artifact;
        if(astroEvidence!==undefined){
          assert.deepEqual(Object.keys(astroEvidence).sort(),['project','releaseSignature','snapshot']);
          const {project,snapshot,releaseSignature}=astroEvidence;
          const receipt=trustedAstroReceipt(snapshot,project);
          assert.equal(receipt.sourceDigest,v.digest);
          assert.ok(Buffer.isBuffer(releaseSignature)&&releaseSignature.length===64);
          assert.ok(verify(null,astroReleaseProof(snapshot,project,input.manifest),key,releaseSignature),'Persistent Astro proof denied');
          artifact={receipt,manifestDigest:hash(input.manifest),signature:Buffer.from(releaseSignature)};
        }
        const insert=sql.prepare('INSERT INTO policy_intents(signer,nonce,digest,epoch,expires) VALUES(?,?,?,?,?) ON CONFLICT(signer,nonce) DO NOTHING')
          .run(v.signer,v.nonce,v.digest,s.epoch,v.expires);
        assert.equal(insert.changes,1,'Persistent replay denied');
        if(artifact)sql.prepare('INSERT INTO policy_artifact_intents(signer,nonce,project,artifact_digest,compiler_digest,approval_manifest_digest,release_signature) VALUES(?,?,?,?,?,?,?)')
          .run(v.signer,v.nonce,artifact.receipt.project,artifact.receipt.artifactDigest,artifact.receipt.compilerDigest,artifact.manifestDigest,artifact.signature);
        tick(now);event(sql,'intent',s.epoch,now,v.signer,v.nonce);
        return {v,epoch:s.epoch,now};
      });
      // Intent is durable before the asynchronous replay call; all failures consume it.
      if(!await reserve(database,attempt.v,attempt.now))throw Error('Replay binding denied');
      return run(()=>{
        const s=state(),before=nowFor(s);
        assert.ok(s.mode==='active'&&s.epoch===attempt.epoch&&armedEpoch===attempt.epoch&&db===database&&s.signer===attempt.v.signer,'Policy changed during reservation');
        assert.ok(before<attempt.v.expires,'Expired during reservation');
        if(completionGuard)assert.equal(completionGuard(),true,'Artifact completion guard denied');
        const now=completionGuard?nowFor(s):before;
        assert.ok(now>=before&&now<attempt.v.expires,'Expired or invalid clock during completion');
        tick(now);event(sql,'accepted',s.epoch,now,attempt.v.signer,attempt.v.nonce);
        return attempt.v.result;
      });
    }
  });
}

export function openAnchoredPolicy(options){
  independentPaths(options.path,options.witnessPath);
  return openPersistentPolicy(options);
}

// Restoring the latest paused policy produces a NEW candidate and rotates its
// epoch into recovering, invalidating the old copy against the witness.
export function restoreAnchoredPolicy({backupPath,witnessPath,candidatePath,db,clock}){
  const candidate=copyGuardedCandidate({backupPath,witnessPath,candidatePath});
  const host=openAnchoredPolicy({path:candidatePath,witnessPath,db,clock});
  try{if(candidate.mode==='paused')host.beginRecovery();return host}
  catch(e){host.close();throw e}
}
