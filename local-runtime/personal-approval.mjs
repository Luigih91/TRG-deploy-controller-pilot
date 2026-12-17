import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {enrollmentProof} from '../src/enrollment-proof.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {epochProof,fingerprint,hash} from '../src/pilot-lifecycle.mjs';

// No external key input, arbitrary bytes, export of private key, or network.
export function createSyntheticSigningSession(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  return Object.freeze({
    publicKey,
    prepareEnrollment(challenge){
      const bytes=enrollmentProof(challenge);
      const canonical=JSON.parse(bytes.toString('utf8'));
      assert.equal(canonical.fingerprint,fingerprint(publicKey),'Independent fingerprint mismatch');
      const review=Object.freeze({...canonical,deploy:false});
      let completed=false;
      return Object.freeze({review,confirm(decision){
        assert.ok(!completed,'Already decided');completed=true;
        if(decision!=='ENROLL SYNTHETIC')return null;
        return {publicKey,signature:sign(null,bytes,privateKey)};
      }});
    },
    prepare({epoch,now}){
      assert.match(epoch,/^[0-9a-f]{32}$/);
      assert.ok(Number.isSafeInteger(now)&&now>=0&&now<=Number.MAX_SAFE_INTEGER-120);
      const bytes=syntheticBytes();
      const preview=Object.freeze({
        audience:'synthetic-controller',purpose:'simulation-only',digest:hash(bytes),
        issued:now,expires:now+120,nonce:randomBytes(16).toString('hex')
      });
      const manifest=Buffer.from(JSON.stringify(preview));
      const review=Object.freeze({...preview,target:'isolated-pilot',epoch,signer:fingerprint(publicKey),deploy:false});
      let completed=false;
      return Object.freeze({review,confirm(decision){
        assert.ok(!completed,'Already decided');
        completed=true;
        if(decision!=='APPROVE SYNTHETIC')return null;
        return {bytes:Buffer.from(bytes),manifest:Buffer.from(manifest),
          signature:sign(null,manifest,privateKey),
          epochSignature:sign(null,epochProof(epoch,manifest),privateKey)};
      }});
    }
  });
}
