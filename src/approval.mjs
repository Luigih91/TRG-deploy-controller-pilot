import {verify,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {simulate} from './controller.mjs';
// Pure synthetic model. Trusted public key and replay store must be supplied by trusted caller.
export function approve({bytes,manifest,signature,publicKey,now,used}) {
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
 assert.match(m.nonce,/^[a-f0-9]{32}$/);
 assert.ok(!used.has(m.nonce),'Replay');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),m.digest);
 const result=simulate(bytes,m.digest);
 used.add(m.nonce);
 return result;
}
