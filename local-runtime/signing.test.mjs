import test from 'node:test';
import assert from 'node:assert/strict';
import {syntheticApproval} from './signing-fixture.mjs';
import {verifyApproval} from '../src/approval.mjs';
test('synthetic signing fixture verifies with independently selected public key',()=>{const a=syntheticApproval();assert.equal(verifyApproval({...a,now:150}).result.deploy,false)});
test('different synthetic signer denied',()=>{const a=syntheticApproval(),b=syntheticApproval();assert.throws(()=>verifyApproval({...a,publicKey:b.publicKey,now:150}))});
