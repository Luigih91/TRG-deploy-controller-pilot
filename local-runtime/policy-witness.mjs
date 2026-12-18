import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {closeSync,lstatSync,openSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';

const sha=value=>createHash('sha256').update(value).digest('hex');
const hex=(n,s)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
export function independentPaths(policyPath,witnessPath){
  assert.ok(typeof policyPath==='string'&&typeof witnessPath==='string'&&isAbsolute(policyPath)&&isAbsolute(witnessPath));
  assert.notEqual(realpathSync(dirname(policyPath)),realpathSync(dirname(witnessPath)),'Separate policy and witness directories required');
}
function openExisting(path,readOnly=false){
  assert.ok(typeof path==='string'&&isAbsolute(path)&&lstatSync(path).isFile(),'Existing regular local file required');
  const db=new DatabaseSync(path,{readOnly});
  try{db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');return db}catch(e){db.close();throw e}
}
const rollback=sql=>{try{sql.exec('ROLLBACK')}catch{}};
const rows=(db,sql)=>db.prepare(sql).all().map(row=>Object.values(row).map(v=>v instanceof Uint8Array?{blob:Buffer.from(v).toString('base64')}:v));
// Logical commitment: schema, policy state, immutable intents, full local journal.
// The external witness is trusted and not rolled back with the policy.
export function policyCommitment(db){
  const guard=db.prepare('SELECT guard_id FROM policy_state WHERE id=1').get()?.guard_id;
  assert.ok(hex(32,guard),'Guarded policy required');
  const version=db.prepare('PRAGMA user_version').get().user_version;
  assert.ok([2,3].includes(version),'Unsupported policy schema');
  const data={domain:'synthetic-policy-commitment-v1',guard,
    schema:rows(db,"SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name"),
    state:rows(db,'SELECT * FROM policy_state ORDER BY id'),
    intents:rows(db,'SELECT * FROM policy_intents ORDER BY signer,nonce'),
    events:rows(db,'SELECT * FROM policy_events ORDER BY seq')};
  if(version===3)data.artifacts=rows(db,'SELECT * FROM policy_artifact_intents ORDER BY signer,nonce');
  assert.equal(data.state.length,1);
  return Object.freeze({guard,digest:sha(JSON.stringify(data))});
}
const schema=`
CREATE TABLE witness_checkpoints (
 seq INTEGER PRIMARY KEY CHECK(seq>=1),
 guard TEXT NOT NULL CHECK(length(guard)=32 AND guard NOT GLOB '*[^0-9a-f]*'),
 digest TEXT NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 previous TEXT CHECK(previous IS NULL OR (length(previous)=64 AND previous NOT GLOB '*[^0-9a-f]*'))
) STRICT;
CREATE TRIGGER witness_no_delete BEFORE DELETE ON witness_checkpoints BEGIN SELECT RAISE(ABORT,'witness deletion denied'); END;
CREATE TRIGGER witness_no_update BEFORE UPDATE ON witness_checkpoints BEGIN SELECT RAISE(ABORT,'witness update denied'); END;
PRAGMA user_version=1;
`;
export function initializeWitness(path,commitment){
  assert.ok(hex(32,commitment.guard)&&hex(64,commitment.digest));
  closeSync(openSync(path,'wx',0o600));
  const db=openExisting(path);
  try{
    db.exec('BEGIN IMMEDIATE');
    db.exec(schema);
    db.prepare('INSERT INTO witness_checkpoints(seq,guard,digest,previous) VALUES(1,?,?,NULL)').run(commitment.guard,commitment.digest);
    db.exec('COMMIT');
  }catch(e){rollback(db);throw e}finally{db.close()}
}
export function openWitness(path){
  const db=openExisting(path);
  try{
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,1,'Unsupported witness schema');
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok','Corrupt witness');
    witnessHead(db);
    return db;
  }catch(e){db.close();throw e}
}
function witnessHead(db){
  const checkpoints=db.prepare('SELECT * FROM witness_checkpoints ORDER BY seq').all();
  assert.ok(checkpoints.length>0,'Missing witness checkpoint');
  let previous=null;
  for(let i=0;i<checkpoints.length;i++){
    const c=checkpoints[i];
    assert.equal(c.seq,i+1,'Witness sequence mismatch');
    assert.ok(hex(32,c.guard)&&hex(64,c.digest));
    assert.equal(c.guard,checkpoints[0].guard);
    assert.equal(c.previous,previous,'Witness chain mismatch');
    previous=c.digest;
  }
  return checkpoints.at(-1);
}
function match(db,witness){
  const policy=policyCommitment(db),head=witnessHead(witness);
  assert.equal(policy.guard,head.guard,'Unrelated witness');
  assert.equal(policy.digest,head.digest,'Policy commitment mismatch; manual recovery required');
  return head;
}
// Sequential short transactions. No lock is held across an async D1 request.
// If interrupted between policy COMMIT and witness COMMIT, future reads/acceptance
// fail closed instead of accepting an unanchored state. No automatic repair.
export function guardedTransaction(policy,witness,fn){
  let phase='verify';
  try{
    witness.exec('BEGIN IMMEDIATE');
    policy.exec('BEGIN IMMEDIATE');
    const before=match(policy,witness);
    phase='operation';
    const result=fn();
    phase='commit';
    const after=policyCommitment(policy);
    assert.equal(after.guard,before.guard);
    policy.exec('COMMIT');
    if(after.digest!==before.digest){
      witness.prepare('INSERT INTO witness_checkpoints(seq,guard,digest,previous) VALUES(?,?,?,?)')
        .run(before.seq+1,after.guard,after.digest,before.digest);
    }
    witness.exec('COMMIT');return result;
  }catch(e){
    rollback(policy);rollback(witness);
    if(phase==='operation')throw e;
    const failure=new Error('Witness failure: '+e.message,{cause:e});failure.code='WITNESS_FAILURE';throw failure;
  }
}
function stoppedSnapshot(path,witness){
  const db=openExisting(path,true);
  try{
    assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok','Corrupt policy snapshot');
    const head=match(db,witness);
    const state=db.prepare('SELECT mode FROM policy_state WHERE id=1').get();
    assert.ok(['paused','revoked'].includes(state.mode),'Snapshot must be paused or revoked');
    return {db,head,mode:state.mode};
  }catch(e){db.close();throw e}
}
// Backup and candidate restore hold only the independent witness lock. All
// guarded writers require that same lock. No overwrite of an existing file.
export function createGuardedBackup({path,witnessPath,backupPath}){
  independentPaths(path,witnessPath);independentPaths(backupPath,witnessPath);
  const witness=openWitness(witnessPath);
  let snapshot,check;
  try{
    witness.exec('BEGIN IMMEDIATE');
    snapshot=stoppedSnapshot(path,witness);
    closeSync(openSync(backupPath,'wx',0o600));
    snapshot.db.prepare('VACUUM INTO ?').run(backupPath);
    check=stoppedSnapshot(backupPath,witness);
    assert.equal(check.head.digest,snapshot.head.digest);
    witness.exec('COMMIT');
    return Object.freeze({generation:check.head.seq,digest:check.head.digest,mode:check.mode});
  }catch(e){rollback(witness);throw e}finally{if(check)check.db.close();if(snapshot)snapshot.db.close();witness.close()}
}
// Copy only the exact latest anchored logical state; return a candidate,
// never replace the live policy. The trusted caller must rotate the epoch
// into recovering before the candidate can be used (see restoreAnchoredPolicy).
export function copyGuardedCandidate({backupPath,witnessPath,candidatePath}){
  independentPaths(backupPath,witnessPath);independentPaths(candidatePath,witnessPath);
  const witness=openWitness(witnessPath);
  let snapshot,check;
  try{
    witness.exec('BEGIN IMMEDIATE');
    snapshot=stoppedSnapshot(backupPath,witness);
    // VACUUM INTO is used instead of copying a live database with sidecars.
    closeSync(openSync(candidatePath,'wx',0o600));
    snapshot.db.prepare('VACUUM INTO ?').run(candidatePath);
    check=stoppedSnapshot(candidatePath,witness);
    assert.equal(check.head.digest,snapshot.head.digest);
    witness.exec('COMMIT');
    return Object.freeze({generation:check.head.seq,mode:check.mode});
  }catch(e){rollback(witness);throw e}finally{if(check)check.db.close();if(snapshot)snapshot.db.close();witness.close()}
}
