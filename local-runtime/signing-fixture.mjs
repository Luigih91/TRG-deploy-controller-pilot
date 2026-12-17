import {generateKeyPairSync,sign,createHash,verify} from 'node:crypto';
import assert from 'node:assert/strict';
// Synthetic only: no user key input, no filesystem output.
export function syntheticApproval(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const bytes=Buffer.from(JSON.stringify({mode:'synthetic',articles:[{slug:'synthetic-example',title:'Synthetic example',status:'published'}]}));
 const manifest=Buffer.from(JSON.stringify({audience:'synthetic-controller',purpose:'simulation-only',digest:createHash('sha256').update(bytes).digest('hex'),issued:100,expires:200,nonce:'a'.repeat(32)}));
 const signature=sign(null,manifest,privateKey);
 assert.ok(verify(null,manifest,publicKey,signature));
 return {bytes,manifest,signature,publicKey};
}
