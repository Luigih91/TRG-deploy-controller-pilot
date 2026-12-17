import assert from 'node:assert/strict';
export const SQL='INSERT INTO approval_reservations (signer,nonce,digest,expires) VALUES (?,?,?,?) ON CONFLICT(signer,nonce) DO NOTHING';
// Synthetic adapter only. Caller must independently authenticate signer and manifest.
export async function reserve(db,{signer,nonce,digest,expires},now){
 for(const [v,n] of [[signer,64],[nonce,32],[digest,64]]) assert.ok(typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v));
 assert.ok(Number.isSafeInteger(now)&&now>=0&&Number.isSafeInteger(expires)&&expires>now&&expires-now<=300);
 try{
 const result=await db.prepare(SQL).bind(signer,nonce,digest,expires).run();
 return result?.success===true&&result?.meta?.changes===1;
 }catch{return false}
}
