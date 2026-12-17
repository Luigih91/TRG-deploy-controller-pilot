import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {receiveSyntheticExport,SYNTHETIC_DIGEST} from '../local-runtime/synthetic-handoff.mjs';
import {hash} from '../src/pilot-lifecycle.mjs';
const bytes=readFileSync(new URL('../fixtures/synthetic-export.json',import.meta.url));
const run=input=>spawnSync(process.execPath,[fileURLToPath(new URL('../local-runtime/handoff-cli.mjs',import.meta.url))],{input,timeout:10000});
test('handoff accepts only exact fixture across streaming chunks',async()=>{
  assert.equal(hash(bytes),SYNTHETIC_DIGEST);
  assert.ok((await receiveSyntheticExport(Readable.from([bytes.subarray(0,20),bytes.subarray(20)]))).equals(bytes));
});
for(const [name,input] of [['oversize',Buffer.concat([bytes,Buffer.from('x')])],['short',bytes.subarray(0,-1)],['altered',Buffer.from(bytes.toString().replace('published','draft'))],['empty',Buffer.alloc(0)],['hidden duplicate',Buffer.from('{"mode":"draft",'+bytes.toString().slice(1))]])test('denied handoff emits no bytes: '+name,()=>{
  const r=run(input);assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.equal(r.stderr.toString(),'Synthetic handoff denied\n');
});
test('successful CLI handoff emits exact 111 bytes without newline',()=>{
  const r=run(bytes);assert.equal(r.status,0);assert.ok(r.stdout.equals(bytes));assert.equal(r.stderr.length,0);
});
test('read failure before end never accepts a prefix',async()=>{
  async function* broken(){yield bytes;throw Error('stream failed')}
  await assert.rejects(receiveSyntheticExport(broken()));
});
