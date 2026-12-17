import {approveD1} from '../src/approval-d1.mjs';
import {createPublicKey} from 'node:crypto';
export default {async fetch(request,env){
 try{
 const input=await request.json();
 const result=await approveD1({bytes:Buffer.from(input.bytes,'base64'),manifest:Buffer.from(input.manifest,'base64'),signature:Buffer.from(input.signature,'base64')},{db:env.DB,trustedKey:createPublicKey(env.TEST_PUBLIC_KEY),clock:()=>150});
 return Response.json(result);
 }catch{return new Response('Denied',{status:403})}
}};
