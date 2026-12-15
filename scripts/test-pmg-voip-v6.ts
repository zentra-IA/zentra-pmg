import assert from "node:assert/strict";
import {retryEligible,normalQueueDate,returnState} from "../lib/julia/voip/operations";
import {voipOverview} from "../lib/julia/voip/overview";
import type {Prisma} from "@prisma/client";
const now=new Date("2026-12-15T15:00:00Z");
for(const result of ["NO_ANSWER","BUSY","VOICEMAIL"]){assert.equal(retryEligible({status:"DONE",nextCallAt:null,result}),true);}
for(const result of ["NO_CONTACT","SALE","INTERESTED","INVALID_NUMBER","CALLBACK","VOIP_REVIEW",null])assert.equal(retryEligible({status:"DONE",nextCallAt:null,result}),false);
for(const status of ["PENDING","BLOCKED","RESERVED"])assert.equal(retryEligible({status,nextCallAt:null,result:"NO_ANSWER"}),false);
assert.equal(retryEligible({status:"DONE",nextCallAt:now,result:"NO_ANSWER"}),false);
console.log("OK repetir somente resultados sem contato, sem reserva/bloqueio/retorno");
assert.deepEqual(normalQueueDate(false,now),{nextCallAt:null});
assert.deepEqual(normalQueueDate(true,now),{OR:[{nextCallAt:null},{nextCallAt:{lte:now}}]});
console.log("OK fila normal separada da agenda; alvo individual respeita horário do retorno");
assert.equal(returnState(now,now.getTime()),"due");assert.equal(returnState("2026-12-15T14:59:59Z",now.getTime()),"due");assert.equal(returnState("2026-12-15T15:00:01Z",now.getTime()),"future");
console.log("OK classificação temporal de retornos");
async function main(){const scope={company_id:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",user_id:"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"};const queries:{sql:string;values:unknown[]}[]=[];const fake={$queryRaw:async(parts:TemplateStringsArray,...values:unknown[])=>{queries.push({sql:parts.join("?"),values});return [];}} as unknown as Prisma.TransactionClient;await voipOverview(fake,scope,new URLSearchParams({mode:"kanban",campaign:"campanha-teste"}));assert.equal(queries.length,1);assert.ok(queries[0].sql.includes("PARTITION BY phone"));assert.ok(queries[0].sql.includes("string_agg(DISTINCT pc.name"));assert.ok(queries[0].sql.includes("cc.phone=ranked.phone AND pc.id="));assert.ok(queries[0].values.includes("campanha-teste"));assert.ok(queries[0].values.includes(scope.company_id)&&queries[0].values.includes(scope.user_id));console.log("OK consulta Kanban consolidada com nomes e filtro por participação (SQL simulado)");console.log("4 grupos de verificações V6 OK");}
main().catch(e=>{console.error(e);process.exitCode=1;});
