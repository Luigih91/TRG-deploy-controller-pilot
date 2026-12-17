import {verifyApproval} from './approval.mjs';
import {reserve} from './d1-reservation.mjs';
// Trusted key and clock are injected by trusted host, never from request.
export async function approveD1(input,{db,trustedKey,clock}){
 const now=clock();
 const v=verifyApproval({...input,publicKey:trustedKey,now});
 if(!await reserve(db,v,now))throw Error('Reservation denied');
 if(clock()>=v.expires)throw Error('Approval expired during reservation');
 return v.result;
}
