import {mkdirSync,openSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
// Local synthetic prototype. Directory must be trusted, persistent and exclusive.
export function replayStore(directory){
 mkdirSync(directory,{recursive:true,mode:0o700});
 return {has(nonce){assert.match(nonce,/^[a-f0-9]{32}$/);try{const fd=openSync(join(directory,nonce),'r');closeSync(fd);return true}catch(e){if(e.code==='ENOENT')return false;throw e}},add(nonce){assert.match(nonce,/^[a-f0-9]{32}$/);const fd=openSync(join(directory,nonce),'wx',0o600);closeSync(fd)}};
}
