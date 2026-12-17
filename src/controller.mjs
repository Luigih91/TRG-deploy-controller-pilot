import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export function simulate(bytes, approvedDigest) {
  assert.ok(Buffer.isBuffer(bytes) && bytes.length <= 4096);
  assert.match(approvedDigest,/^[a-f0-9]{64}$/);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),approvedDigest);
  const data=JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(Object.keys(data).sort(),['articles','mode']);
  assert.equal(data.mode,'synthetic');
  assert.ok(Array.isArray(data.articles) && data.articles.length===1);
  assert.deepEqual(data.articles[0],{slug:'synthetic-example',title:'Synthetic example',status:'published'});
  return Object.freeze({decision:'simulation-only',deploy:false});
}
