import assert from 'node:assert/strict';
import {verify} from 'node:crypto';
import {compileSynthetic,PREVIEW_TARGET} from './static-build.mjs';
import {fingerprint,hash} from './pilot-lifecycle.mjs';

export {PREVIEW_TARGET};
// V2 binds the canonical manifest of every actual static payload file.
export function syntheticBuildReceipt(project,bytes){
  return compileSynthetic(project,bytes).receipt;
}
export function editorialProof(project,bytes,manifest){
  const receipt=syntheticBuildReceipt(project,bytes);
  assert.ok(Buffer.isBuffer(manifest)&&manifest.length<=1024);
  return Buffer.from(JSON.stringify({audience:'synthetic-editorial-release-v2',...receipt,manifestDigest:hash(manifest)}));
}
// Destination and trusted public key are selected by the host, never by the client.
// Underlying policy verifies the approval, signer, epoch and unique nonce.
export async function approveEditorial(input,{project,host,trustedPublicKey,completionGuard}){
  assert.deepEqual(Object.keys(input).sort(),['approval','project','releaseSignature']);
  assert.equal(input.project,project,'Project mismatch');
  assert.equal(trustedPublicKey?.type,'public');assert.equal(trustedPublicKey.asymmetricKeyType,'ed25519');
  assert.equal(fingerprint(trustedPublicKey),host.status().signer,'Untrusted public key');
  const raw=input.approval,releaseSignature=input.releaseSignature;
  assert.deepEqual(Object.keys(raw).sort(),['bytes','epochSignature','manifest','signature']);
  assert.ok(Buffer.isBuffer(releaseSignature)&&releaseSignature.length===64);
  const approval={};
  for(const [name,max] of [['bytes',4096],['manifest',1024],['signature',64],['epochSignature',64]]){
    const value=raw[name];assert.ok(Buffer.isBuffer(value)&&value.length<=max);approval[name]=Buffer.from(value);
  }
  const receipt=syntheticBuildReceipt(project,approval.bytes);
  assert.ok(verify(null,editorialProof(project,approval.bytes,approval.manifest),trustedPublicKey,releaseSignature),'Release proof denied');
  const result=completionGuard?await host.approve(approval,{completionGuard}):await host.approve(approval);
  assert.equal(result.deploy,false);
  return Object.freeze({...receipt,decision:result.decision,deploy:false});
}
