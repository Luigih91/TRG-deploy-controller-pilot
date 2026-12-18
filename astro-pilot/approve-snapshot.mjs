import assert from 'node:assert/strict';
import {verify} from 'node:crypto';
import {fingerprint,hash} from '../src/pilot-lifecycle.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {astroReleaseProof,trustedAstroReceipt,exportAstroArchive} from './build-snapshot.mjs';

// The host independently chooses the built snapshot, expected project,
// enrolled public key, and persistent policy. Input never supplies any of them.
export async function approveAstroSnapshot(input,{project,host,trustedPublicKey,snapshot}){
  assert.deepEqual(Object.keys(input).sort(),['approval','project','releaseSignature']);
  assert.equal(input.project,project,'Project mismatch');
  const receipt=trustedAstroReceipt(snapshot,project);
  assert.equal(trustedPublicKey?.type,'public');assert.equal(trustedPublicKey.asymmetricKeyType,'ed25519');
  assert.equal(fingerprint(trustedPublicKey),host.status().signer,'Untrusted public key');
  const raw=input.approval;assert.deepEqual(Object.keys(raw).sort(),['bytes','epochSignature','manifest','signature']);
  const approval={};
  for(const [name,max] of [['bytes',4096],['manifest',1024],['signature',64],['epochSignature',64]]){
    assert.ok(Buffer.isBuffer(raw[name])&&raw[name].length<=max);approval[name]=Buffer.from(raw[name]);
  }
  assert.ok(approval.bytes.equals(syntheticBytes()),'Non-allowlisted bytes');
  assert.ok(Buffer.isBuffer(input.releaseSignature)&&input.releaseSignature.length===64);
  assert.ok(verify(null,astroReleaseProof(snapshot,project,approval.manifest),trustedPublicKey,Buffer.from(input.releaseSignature)),'Astro release proof denied');
  let guarded=false;
  const completionGuard=()=>{
    assert.deepEqual(trustedAstroReceipt(snapshot,project),receipt);
    guarded=true;return true;
  };
  const result=await host.approve(approval,{completionGuard,astroEvidence:{project,snapshot,releaseSignature:Buffer.from(input.releaseSignature)}});
  assert.ok(guarded,'Persistent completion guard required');
  assert.equal(result.deploy,false);
  const nonce=JSON.parse(approval.manifest.toString('utf8')).nonce;
  const evidence=host.artifactEvidence(fingerprint(trustedPublicKey),nonce);
  assert.ok(evidence?.accepted&&evidence.project===project&&evidence.artifact_digest===receipt.artifactDigest&&evidence.compiler_digest===receipt.compilerDigest&&evidence.approval_manifest_digest===hash(approval.manifest),'Durable artifact evidence denied');
  assert.deepEqual(trustedAstroReceipt(snapshot,project),receipt);
  // Only immutable snapshot bytes, not a mutable directory or URL, are exposed.
  // This capability has no external writer or deployment action.
  return Object.freeze({...receipt,decision:result.decision,deploy:false,read(path){return snapshot.read(path)},archive(){return exportAstroArchive(snapshot,project)}});
}
