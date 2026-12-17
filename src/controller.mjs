import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Byte allowlist: equivalent JSON, duplicate keys and hidden fields are denied.
export const syntheticBytes = () => Buffer.from('{"mode":"synthetic","articles":[{"slug":"synthetic-example","title":"Synthetic example","status":"published"}]}');
export function simulate(bytes, approvedDigest) {
  assert.ok(Buffer.isBuffer(bytes) && bytes.length <= 4096);
  assert.match(approvedDigest,/^[a-f0-9]{64}$/);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),approvedDigest);
  assert.ok(bytes.equals(syntheticBytes()),'Non-allowlisted synthetic bytes');
  return Object.freeze({decision:'simulation-only',deploy:false});
}
