import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializePolicy,openPersistentPolicy} from './persistent-policy.mjs';
import {createSyntheticSigningSession} from './personal-approval.mjs';
import {fingerprint} from '../src/pilot-lifecycle.mjs';

// Interactive synthetic demonstration, no persistent personal keys or network.
// The policy database actually persists across close/open during the demo.
const directory=mkdtempSync(join(tmpdir(),'trg-demo-'));
const path=join(directory,'policy.sqlite');
const replay=new DatabaseSync(':memory:');
const rl=createInterface({input:process.stdin,output:process.stdout});
const lines=rl[Symbol.asyncIterator]();
const ask=async prompt=>{process.stdout.write(prompt);return (await lines.next()).value};
let host;
try{
  replay.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  const session=createSyntheticSigningSession(),clock=()=>Math.floor(Date.now()/1000);
  const db={prepare(sql){return {bind(...params){return {async run(){
    return {success:true,meta:{changes:Number(replay.prepare(sql).run(...params).changes)}};
  }}}}}};
  initializePolicy(path,clock());
  host=openPersistentPolicy({path,db,clock});
  // Synthetic independent observation only. Real identity enrollment is not performed.
  const pin=fingerprint(session.publicKey);
  const pending=session.prepareEnrollment(host.beginEnrollment(pin));
  console.log(JSON.stringify({expectedFingerprint:pin,...pending.review},null,2));
  const proof=pending.confirm(await ask('Type ENROLL SYNTHETIC to bind the test key: '));
  if(!proof){console.log(JSON.stringify({decision:'cancelled',deploy:false}));}
  else{
    host.enroll(proof);
    host.close();host=undefined;host=openPersistentPolicy({path,db,clock});
    host.resume();
    const approval=session.prepare({epoch:host.status().epoch,now:clock()});
    console.log(JSON.stringify(approval.review,null,2));
    const input=approval.confirm(await ask('Type APPROVE SYNTHETIC to simulate, anything else cancels: '));
    console.log(JSON.stringify(input?await host.approve(input):{decision:'cancelled',deploy:false}));
    host.stop();
  }
}finally{rl.close();if(host)host.close();replay.close();rmSync(directory,{recursive:true,force:true})}
