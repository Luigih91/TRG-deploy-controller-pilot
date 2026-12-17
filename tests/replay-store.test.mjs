import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {replayStore} from '../src/replay-store.mjs';
test('persistent exclusive reservation across store instances',()=>{const d=mkdtempSync(join(tmpdir(),'synthetic-replay-'));try{const a=replayStore(d),b=replayStore(d),n='c'.repeat(32);assert.equal(a.has(n),false);a.add(n);assert.equal(b.has(n),true);assert.throws(()=>b.add(n),{code:'EEXIST'});assert.throws(()=>a.add('../bad'));}finally{rmSync(d,{recursive:true,force:true})}});
