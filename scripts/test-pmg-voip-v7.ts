import assert from "node:assert/strict";
import {repeatEligible,retryEligible} from "../lib/julia/voip/operations";
for(const result of ["ANSWERED","INTERESTED","SALE","NO_INTEREST","WHATSAPP_REQUEST","NO_ANSWER","BUSY","VOICEMAIL","VOIP_REVIEW"])assert.equal(repeatEligible({status:"DONE",nextCallAt:null,result}),true,result);
for(const result of ["NO_CONTACT","INVALID_NUMBER","WRONG_PERSON","BUSINESS_CLOSED","CALLBACK",null])assert.equal(repeatEligible({status:"DONE",nextCallAt:null,result}),false,String(result));
for(const status of ["PENDING","BLOCKED","RESERVED"])assert.equal(repeatEligible({status,nextCallAt:null,result:"ANSWERED"}),false,status);
assert.equal(repeatEligible({status:"DONE",nextCallAt:new Date(),result:"ANSWERED"}),false);
assert.equal(retryEligible({status:"DONE",nextCallAt:null,result:"ANSWERED"}),false);
console.log("OK V7: nova rodada inclui atendidos e preserva bloqueios, agenda e retry restrito");
