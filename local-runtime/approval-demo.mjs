import {createInterface} from 'node:readline/promises';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createPilotLifecycle} from '../src/pilot-lifecycle.mjs';
import {createSyntheticSigningSession} from './personal-approval.mjs';

// Local interactive demo only; ephemeral key and in-memory database.
const db=new DatabaseSync(':memory:');
const rl=createInterface({input:process.stdin,output:process.stdout});
try{
  db.exec(readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8'));
  const session=createSyntheticSigningSession(),clock=()=>Math.floor(Date.now()/1000);
  const adapter={prepare(sql){return {bind(...params){return {async run(){
    return {success:true,meta:{changes:Number(db.prepare(sql).run(...params).changes)}};
  }}}}}};
  const host=createPilotLifecycle({trustedKey:session.publicKey,clock,db:adapter});
  host.resume();
  const pending=session.prepare({epoch:host.status().epoch,now:clock()});
  console.log(JSON.stringify(pending.review,null,2));
  const approval=pending.confirm(await rl.question('Type APPROVE SYNTHETIC to simulate, anything else to cancel: '));
  console.log(JSON.stringify(approval?await host.approve(approval):{decision:'cancelled',deploy:false}));
  host.stop();
}finally{rl.close();db.close();}
