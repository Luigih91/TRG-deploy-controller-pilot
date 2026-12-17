import assert from 'node:assert/strict';
export const ENROLLMENT_TARGET='isolated-pilot';
export const ENROLLMENT_AUDIENCE='synthetic-key-enrollment-v1';
// Only this exact domain/target/shape can be signed by the synthetic enrollment tool.
export function enrollmentProof(c){
  assert.ok(c && typeof c==='object');
  assert.deepEqual(Object.keys(c).sort(),['audience','epoch','expires','fingerprint','issued','nonce','target']);
  assert.equal(c.audience,ENROLLMENT_AUDIENCE);
  assert.equal(c.target,ENROLLMENT_TARGET);
  assert.match(c.epoch,/^[0-9a-f]{32}$/);
  assert.match(c.nonce,/^[0-9a-f]{32}$/);
  assert.match(c.fingerprint,/^[0-9a-f]{64}$/);
  assert.ok(Number.isSafeInteger(c.issued)&&c.issued>=0&&Number.isSafeInteger(c.expires)&&c.expires>c.issued&&c.expires-c.issued<=120);
  return Buffer.from(JSON.stringify({audience:c.audience,target:c.target,epoch:c.epoch,fingerprint:c.fingerprint,nonce:c.nonce,issued:c.issued,expires:c.expires}));
}
