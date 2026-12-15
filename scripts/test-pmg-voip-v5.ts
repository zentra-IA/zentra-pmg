import assert from "node:assert/strict";
import {voipOverview} from "../lib/julia/voip/overview";
import type {Prisma} from "@prisma/client";
const scope={company_id:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",user_id:"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"};
async function main(){
 const queries:{sql:string;values:unknown[]}[]=[];
 const fake={$queryRaw:async(parts:TemplateStringsArray,...values:unknown[])=>{queries.push({sql:parts.join("?"),values});return [];}} as unknown as Prisma.TransactionClient;
 const board=await voipOverview(fake,scope,new URLSearchParams({mode:"kanban",page:"2",q:"' OR 1=1",segment:"padaria",result:"SALE"}));
 assert.equal(board.total,0);assert.equal(board.page,2);assert.equal(queries.length,1);
 assert.ok(queries[0].sql.includes("PARTITION BY phone"));assert.ok(queries[0].sql.includes("WHEN blocked OR status='BLOCKED' THEN 0"));
 assert.ok(!queries[0].sql.includes("' OR 1=1"));assert.ok(queries[0].values.includes("' OR 1=1"));assert.ok(queries[0].values.includes(240));assert.ok(queries[0].values.includes(scope.company_id)&&queries[0].values.includes(scope.user_id));
 console.log("OK carteira consolidada: escopo, precedência, parâmetros e paginação");
 queries.length=0;await voipOverview(fake,scope,new URLSearchParams({mode:"reports",range:"7"}));
 assert.equal(queries.length,5);for(const q of queries){assert.ok(q.values.includes(scope.company_id)&&q.values.includes(scope.user_id));assert.ok(/^SELECT/i.test(q.sql.trim()));}
 console.log("OK relatórios gerais: cinco consultas de leitura com escopo autenticado");
 console.log("2 verificações V5 OK (banco simulado; não executam SQL real)");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
