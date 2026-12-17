import assert from 'node:assert/strict';
import {createHash,randomBytes,verify} from 'node:crypto';
import {verifyApproval} from './approval.mjs';
import {reserve} from './d1-reservation.mjs';

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const fingerprint = key => hash(key.export({type:'spki',format:'der'}));
export const epochProof = (epoch,manifest) => Buffer.from(JSON.stringify({
  audience:'synthetic-lifecycle-v1',target:'isolated-pilot',epoch,manifestDigest:hash(manifest)
}));
const newEpoch = () => randomBytes(16).toString('hex');

// In-process, synthetic policy host; intentionally no persistent policy or network.
// The simulated epoch is independent of the replaceable replay database.
export function createPilotLifecycle({trustedKey,clock,db}) {
  assert.equal(trustedKey?.type,'public');
  assert.equal(trustedKey.asymmetricKeyType,'ed25519');
  assert.equal(typeof clock,'function');
  assert.ok(db);
  let state = Object.freeze({mode:'paused',epoch:newEpoch()});
  const advance = mode => { state=Object.freeze({mode,epoch:newEpoch()}); };
  return Object.freeze({
    status:() => Object.freeze({...state,signer:fingerprint(trustedKey),deploy:false}),
    resume(){
      assert.equal(state.mode,'paused','Not paused');
      state=Object.freeze({...state,mode:'active'});
    },
    stop(){
      assert.notEqual(state.mode,'revoked','Revoked');
      advance('paused');
    },
    recover(replacement){
      assert.equal(state.mode,'paused','Stop before recovery');
      assert.ok(replacement && typeof replacement.prepare==='function');
      db=replacement;
      advance('paused');
    },
    revoke(){advance('revoked');},
    async approve(input){
      const snapshot=state, database=db;
      assert.equal(snapshot.mode,'active','Pilot closed');
      assert.deepEqual(Object.keys(input).sort(),['bytes','epochSignature','manifest','signature']);
      const now=clock();
      const v=verifyApproval({bytes:input.bytes,manifest:input.manifest,signature:input.signature,publicKey:trustedKey,now});
      assert.ok(Buffer.isBuffer(input.epochSignature)&&input.epochSignature.length===64);
      assert.ok(verify(null,epochProof(snapshot.epoch,input.manifest),trustedKey,input.epochSignature),'Wrong epoch or target');
      if(!await reserve(database,v,now))throw Error('Reservation denied');
      const end=clock();
      assert.ok(state===snapshot && db===database,'Policy changed during reservation');
      assert.ok(Number.isSafeInteger(end) && end>=now && end<v.expires,'Clock or expiry invalid');
      return v.result;
    }
  });
}
