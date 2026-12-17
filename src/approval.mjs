import {verify,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {simulate} from './controller.mjs';
// Pure synthetic model. Trusted public key and replay store must be supplied by trusted caller.
export function verifyApproval({bytes,manifest,signature,publicKey,now}) {
 assert.ok(Buffer.isBuffer(bytes)&&bytes.length<=4096);
 assert.ok(Buffer.isBuffer(manifest)&&manifest.length<=1024);
 assert.ok(Buffer.isBuffer(signature)&&signature.length===64);
 assert.equal(publicKey.asymmetricKeyType,'ed25519');
 assert.ok(verify(null,manifest,publicKey,signature),'Invalid signature');
 const m=JSON.parse(manifest.toString('utf8'));
 assert.deepEqual(Object.keys(m).sort(),['audience','digest','expires','issued','nonce','purpose']);
 assert.equal(m.audience,'synthetic-controller');
 assert.equal(m.purpose,'simulation-only');
 assert.ok(Number.isSafeInteger(now)&&Number.isSafeInteger(m.issued)&&Number.isSafeInteger(m.expires));
 assert.ok(m.issued>=0&&m.issued<=now&&now<m.expires&&m.expires-m.issued<=300);
 assert.ok(typeof m.nonce==='string'&&/^[a-f0-9]{32}$/.test(m.nonce));
 assert.ok(typeof m.digest==='string'&&/^[a-f0-9]{64}$/.test(m.digest));
 assert.ok(manifest.equals(Buffer.from(JSON.stringify({audience:m.audience,purpose:m.purpose,digest:m.digest,issued:m.issued,expires:m.expires,nonce:m.nonce}))),'Noncanonical manifest');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),m.digest);
 const result=simulate(bytes,m.digest);
 return {result,nonce:m.nonce,digest:m.digest,expires:m.expires,signer:createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')};
}

export function approve(input){const v=verifyApproval(input);assert.ok(!input.used.has(v.nonce),'Replay');input.used.add(v.nonce);return v.result;}
