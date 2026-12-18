import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign,createPrivateKey,createPublicKey,createCipheriv,createDecipheriv,scryptSync} from 'node:crypto';
import {enrollmentProof} from '../src/enrollment-proof.mjs';
import {editorialProof,syntheticBuildReceipt} from '../src/editorial-release.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {astroReleaseProof,trustedAstroReceipt} from '../astro-pilot/build-snapshot.mjs';
import {epochProof,fingerprint,hash} from '../src/pilot-lifecycle.mjs';

// Private helper accepts only keys generated/recovered internally by this module.
function makeSession(publicKey,privateKey){
  const session=Object.freeze({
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
    prepareEditorial({project,epoch,now}){
      const receipt=syntheticBuildReceipt(project,syntheticBytes());
      const pending=session.prepare({epoch,now});
      const review=Object.freeze({...pending.review,...receipt});
      return Object.freeze({review,confirm(decision){
        const approval=pending.confirm(decision===`APPROVE SYNTHETIC ${project}`?'APPROVE SYNTHETIC':'NO');
        if(!approval)return null;
        return {project,approval,releaseSignature:sign(null,editorialProof(project,approval.bytes,approval.manifest),privateKey)};
      }});
    },
    prepareAstroEditorial({project,epoch,now,snapshot}){
      const receipt=trustedAstroReceipt(snapshot,project);
      const pending=session.prepare({epoch,now});
      const review=Object.freeze({...pending.review,...receipt});
      return Object.freeze({review,confirm(decision){
        const approval=pending.confirm(decision===`APPROVE ASTRO SYNTHETIC ${project}`?'APPROVE SYNTHETIC':'NO');
        if(!approval)return null;
        return {project,approval,releaseSignature:sign(null,astroReleaseProof(snapshot,project,approval.manifest),privateKey)};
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
  return session;
}

// No external key input, arbitrary bytes, plaintext private key export, or network.
export function createSyntheticSigningSession(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  return makeSession(publicKey,privateKey);
}

const MAGIC=Buffer.from('TRG-SYNTHETIC-CUSTODY-v1\0');
const SALT=16,IV=12,TAG=16,FP=32,PKCS8=48;
const keyFrom=(password,salt)=>scryptSync(password,salt,32,{N:16384,r:8,p:1,maxmem:64*1024*1024});

// Generates its own synthetic secret and key. Never accepts or returns a real
// password/private key. The encrypted backup is a local exercise format only.
export function createSyntheticCustodyExercise(){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const expected=fingerprint(publicKey);
  const password=randomBytes(32),salt=randomBytes(SALT),iv=randomBytes(IV);
  const header=Buffer.concat([MAGIC,Buffer.from(expected,'hex'),salt,iv]);
  const key=keyFrom(password,salt);
  const plaintext=privateKey.export({type:'pkcs8',format:'der'});
  let archive;
  try{
    assert.equal(plaintext.length,PKCS8);
    const cipher=createCipheriv('aes-256-gcm',key,iv,{authTagLength:TAG});cipher.setAAD(header);
    const encrypted=Buffer.concat([cipher.update(plaintext),cipher.final()]);
    archive=Buffer.concat([header,cipher.getAuthTag(),encrypted]);
  }finally{plaintext.fill(0);key.fill(0)}
  let closed=false;
  return Object.freeze({
    publicKey, fingerprint:expected,
    encryptedBackup:()=>{assert.ok(!closed,'Exercise closed');return Buffer.from(archive)},
    recover(bytes,independentFingerprint){
      assert.ok(!closed,'Exercise closed');
      assert.equal(independentFingerprint,expected,'Independent fingerprint mismatch');
      const headerLength=MAGIC.length+FP+SALT+IV;
      assert.ok(Buffer.isBuffer(bytes)&&bytes.length===headerLength+TAG+PKCS8,'Invalid synthetic backup');
      const h=bytes.subarray(0,headerLength);
      assert.ok(h.subarray(0,MAGIC.length).equals(MAGIC),'Invalid synthetic backup domain');
      assert.equal(h.subarray(MAGIC.length,MAGIC.length+FP).toString('hex'),expected,'Backup fingerprint mismatch');
      const recoveredSalt=h.subarray(MAGIC.length+FP,MAGIC.length+FP+SALT),recoveredIv=h.subarray(headerLength-IV);
      const derived=keyFrom(password,recoveredSalt);
      let partial,tail,clear;
      try{
        const decipher=createDecipheriv('aes-256-gcm',derived,recoveredIv,{authTagLength:TAG});
        decipher.setAAD(h);decipher.setAuthTag(bytes.subarray(headerLength,headerLength+TAG));
        partial=decipher.update(bytes.subarray(headerLength+TAG));tail=decipher.final();clear=Buffer.concat([partial,tail]);
        const recovered=createPrivateKey({key:clear,type:'pkcs8',format:'der'});
        const pub=createPublicKey(recovered);
        assert.equal(recovered.asymmetricKeyType,'ed25519');assert.equal(fingerprint(pub),expected);
        return makeSession(pub,recovered);
      }finally{derived.fill(0);partial?.fill(0);tail?.fill(0);clear?.fill(0)}
    },
    close(){closed=true;password.fill(0);archive.fill(0)}
  });
}
