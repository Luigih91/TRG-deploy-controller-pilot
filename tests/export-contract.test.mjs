import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {replayStore} from '../src/replay-store.mjs';
import {approve} from '../src/approval.mjs';
// Independent public fixture matching the synthetic export contract; no private repository access.
test('synthetic export contract through signed controller',()=>{
 const bytes=Buffer.from(JSON.stringify({mode:'synthetic',articles:[{slug:'synthetic-example',title:'Synthetic example',status:'published'}]}));
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const manifest=Buffer.from(JSON.stringify({audience:'synthetic-controller',purpose:'simulation-only',digest:createHash('sha256').update(bytes).digest('hex'),issued:100,expires:200,nonce:'b'.repeat(32)}));
 const directory=mkdtempSync(join(tmpdir(),'synthetic-contract-'));
 try {
 const used=replayStore(directory);
 const input={bytes,manifest,signature:sign(null,manifest,privateKey),publicKey,now:150,used};
 assert.deepEqual(approve(input),{decision:'simulation-only',deploy:false});
 assert.throws(()=>approve({...input,used:replayStore(directory)}),/Replay/);
 } finally {rmSync(directory,{recursive:true,force:true})}
});
