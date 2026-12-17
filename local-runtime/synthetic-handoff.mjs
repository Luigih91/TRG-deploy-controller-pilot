import assert from 'node:assert/strict';
import {syntheticBytes} from '../src/controller.mjs';
import {hash} from '../src/pilot-lifecycle.mjs';

export const SYNTHETIC_DIGEST='e8c24dc91d1cd1ba1465de3596135120a5ce07a212972884a7c223872b8152be';
// Streaming, byte-exact allowlist. Denied data is not printed or written anywhere.
export async function receiveSyntheticExport(stream){
  const expected=syntheticBytes(), pieces=[];
  let size=0;
  for await(const chunk of stream){
    assert.ok(Buffer.isBuffer(chunk)||chunk instanceof Uint8Array,'Binary stream required');
    if(chunk.byteLength===0)continue;
    size+=chunk.byteLength;assert.ok(size<=expected.length,'Handoff denied');
    pieces.push(Buffer.from(chunk));
  }
  const bytes=Buffer.concat(pieces,size);
  assert.ok(bytes.equals(expected)&&hash(bytes)===SYNTHETIC_DIGEST,'Handoff denied');
  return bytes;
}
