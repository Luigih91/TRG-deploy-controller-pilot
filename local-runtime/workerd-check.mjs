import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPilotLifecycle} from '../src/pilot-lifecycle.mjs';
import {createSyntheticSigningSession} from './personal-approval.mjs';
test('local workerd D1 signature and persistent replay',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'trg-local-'));
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const bytes=Buffer.from(JSON.stringify({mode:'synthetic',articles:[{slug:'synthetic-example',title:'Synthetic example',status:'published'}]}));
 const manifest=Buffer.from(JSON.stringify({audience:'synthetic-controller',purpose:'simulation-only',digest:createHash('sha256').update(bytes).digest('hex'),issued:100,expires:200,nonce:'a'.repeat(32)}));
 const body=JSON.stringify({bytes:bytes.toString('base64'),manifest:manifest.toString('base64'),signature:sign(null,manifest,privateKey).toString('base64')});
 const options={...convertV4MiniflareOptions({name:'synthetic',modules:['tests/local-worker.mjs','src/approval-d1.mjs','src/approval.mjs','src/controller.mjs','src/d1-reservation.mjs'].map(path=>({type:'ESModule',path,contents:readFileSync(path,'utf8')})),modulesRoot:process.cwd(),compatibilityDate:'2026-12-16',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'synthetic-local'},bindings:{TEST_PUBLIC_KEY:publicKey.export({type:'spki',format:'pem'})},cf:false}),resourcePersistencePath:dir,enableDevRegistry:false};
 let mf;
 try{mf=new Miniflare(options);const db=await mf.getD1Database('DB');await db.exec(readFileSync('sql/replay.sql','utf8').replace(/\n/g,' '));
 const send=()=>mf.dispatchFetch('http://localhost/',{method:'POST',body});
 const results=await Promise.all(Array.from({length:16},send));assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===403).length,15);assert.equal((await results.find(r=>r.status===200).json()).deploy,false);
 await mf.dispose();mf=new Miniflare(options);assert.equal((await send()).status,403);
 // The lifecycle host also exercises the actual local D1 binding (no remote deployment).
 const lifecycleDb=await mf.getD1Database('DB');
 const session=createSyntheticSigningSession();
 const host=createPilotLifecycle({trustedKey:session.publicKey,clock:()=>150,db:lifecycleDb});
 const approval=()=>session.prepare({epoch:host.status().epoch,now:150}).confirm('APPROVE SYNTHETIC');
 await assert.rejects(host.approve(approval()),/closed/);
 host.resume();const pending=approval();
 const lifecycleResults=await Promise.allSettled(Array.from({length:16},()=>host.approve(pending)));
 assert.equal(lifecycleResults.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(lifecycleResults.find(r=>r.status==='fulfilled').value.deploy,false);
 const stale=approval();host.stop();host.resume();await assert.rejects(host.approve(stale),/epoch/);
 assert.equal((await host.approve(approval())).deploy,false);
 host.revoke();await assert.rejects(host.approve(approval()),/closed/);
 }finally{if(mf)await mf.dispose();rmSync(dir,{recursive:true,force:true})}
});
