import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeAnchoredPolicy,openAnchoredPolicy,restoreAnchoredPolicy} from './persistent-policy.mjs';
import {createGuardedBackup} from './policy-witness.mjs';
import {createSyntheticCustodyExercise} from './personal-approval.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {materializeSyntheticBuild,approveCompiledEditorial} from './compiled-artifact.mjs';
import assert from 'node:assert/strict';

const project=process.argv[2]??'trg-pilot';
if(!['trg-pilot','cld-pilot'].includes(project))throw Error('Synthetic project only');
// Local demonstration only. Uses artificial secrets and deletes only its own
// temporary files. No personal input other than literal synthetic confirmations.
const directory=mkdtempSync(join(tmpdir(),'trg-guard-demo-'));
const pd=join(directory,'policy'),wd=join(directory,'witness');
mkdirSync(pd);mkdirSync(wd);
const path=join(pd,'policy.sqlite'),witnessPath=join(wd,'witness.sqlite'),backupPath=join(pd,'backup.sqlite'),candidatePath=join(pd,'candidate.sqlite');
const replay=new DatabaseSync(':memory:'),custody=createSyntheticCustodyExercise();
const rl=createInterface({input:process.stdin,output:process.stdout}),lines=rl[Symbol.asyncIterator]();
const ask=async prompt=>{process.stdout.write(prompt);return (await lines.next()).value};
let host;
try{
  replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  const archivePath=join(directory,'synthetic-key.enc');
  writeFileSync(archivePath,custody.encryptedBackup(),{mode:0o600,flag:'wx'});
  const signer=custody.recover(readFileSync(archivePath),custody.fingerprint);
  const clock=()=>Math.floor(Date.now()/1000);
  const db={prepare(sql){return {bind(...params){return {async run(){
    return {success:true,meta:{changes:Number(replay.prepare(sql).run(...params).changes)}};
  }}}}}};
  initializeAnchoredPolicy({path,witnessPath,now:clock()});host=openAnchoredPolicy({path,witnessPath,db,clock});
  const enrollment=signer.prepareEnrollment(host.beginEnrollment(custody.fingerprint));
  console.log(JSON.stringify(enrollment.review,null,2));
  const proof=enrollment.confirm(await ask('Type ENROLL SYNTHETIC to bind the test key: '));
  if(!proof)console.log(JSON.stringify({decision:'cancelled',deploy:false}));
  else{
    host.enroll(proof);
    createGuardedBackup({path,witnessPath,backupPath});
    host.close();host=undefined;
    host=restoreAnchoredPolicy({backupPath,witnessPath,candidatePath,db,clock});
    host.completeRecovery(db);host.resume();
    const artifactDirectory=join(directory,'build');
    const built=materializeSyntheticBuild(project,syntheticBytes(),artifactDirectory);
    const pending=signer.prepareEditorial({project,epoch:host.status().epoch,now:clock()});
    assert.equal(pending.review.artifactDigest,built.artifactDigest);
    console.log(JSON.stringify(pending.review,null,2));
    const input=pending.confirm(await ask('Type APPROVE SYNTHETIC '+project+' to simulate: '));
    console.log(JSON.stringify(input?await approveCompiledEditorial(input,{project,host,trustedPublicKey:signer.publicKey,artifactDirectory}):{decision:'cancelled',deploy:false}));
    host.stop();
  }
}finally{rl.close();if(host)host.close();custody.close();replay.close();rmSync(directory,{recursive:true,force:true})}
