import { NextRequest, NextResponse } from "next/server";
import { prisma, requireJulia, handleApi, LIVE_STATUSES } from "@/lib/julia/campaign";
import { voipGate, fail } from "@/lib/julia/voip/server";
import { pilotPhone } from "@/lib/julia/voip/voip-pilot";
import { parseRows, RESULTS, workHours, validSchedule } from "@/lib/julia/voip/policy";
import {MAX_TALK_SECONDS,quotaRemaining} from "@/lib/julia/voip/quota";
import type { Prisma } from "@prisma/client";
import {normalizeSegment} from "@/lib/julia/voip/kanban";
import {importSource,commercialInfo} from "@/lib/julia/voip/sources";
import {voipOverview} from "@/lib/julia/voip/overview";
import {retryEligible,repeatEligible,normalQueueDate} from "@/lib/julia/voip/operations";
import {emptyQueueDiagnostic} from "@/lib/julia/voip/queue-session";
import {crmBlocked,handoff} from "@/lib/julia/voip/commercial";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const ok=(data:object={})=>NextResponse.json({success:true,...data},{headers:{"Cache-Control":"no-store"}});
const str=(v:unknown,n=180)=>typeof v==="string"?v.trim().slice(0,n):"";
const REVIEW="VOIP_REVIEW";
const ACTIVE="RESERVED";
async function usage(tx:Prisma.TransactionClient,companyId:string,gate:ReturnType<typeof voipGate>){
 if(!gate.cycle)return null;
 const where={company_id:companyId,ramal:gate.ramal,state:"FINISHED",createdAt:{gte:gate.cycle.from,lt:gate.cycle.to}};
 const [sum,unknown]=await Promise.all([tx.pmgVoipCall.aggregate({where,_sum:{durationSeconds:true}}),tx.pmgVoipCall.count({where:{...where,durationSeconds:null,result:{notIn:["NO_ANSWER","BUSY","INVALID_NUMBER"]}}})]);
 const usedSeconds=(sum._sum.durationSeconds||0)+gate.cycle.baseline;
 return {usedSeconds,remainingSeconds:quotaRemaining(usedSeconds,0),limitSeconds:MAX_TALK_SECONDS,unknown,cycleEnd:gate.cycle.to.toISOString()};
}

export async function GET(req:NextRequest){return handleApi(req,async()=>{
 const a=await requireJulia(req); const gate=voipGate();
 const owner=`${a.companyId}:${a.userId}`;
 if(req.nextUrl.searchParams.get("view")==="config")return ok({enabled:gate.enabled,ready:gate.ready,progressive:gate.progressive,config:gate.ready?gate.config:null,ramal:gate.ready?gate.ramal:"",owner});
 if(!gate.enabled){
  const [exists]=await prisma.$queryRaw<Array<{present:boolean}>>`SELECT to_regclass('public.pmg_voip_calls') IS NOT NULL AS present`;
  if(!exists?.present)fail(403,"VoIP desativado.");
 }
 const scope={company_id:a.companyId,user_id:a.userId};
 if(req.nextUrl.searchParams.get("view")==="queue"){
  const id=str(req.nextUrl.searchParams.get("campaignId"),100);
  const campaign=await prisma.pmgVoipCampaign.findFirst({where:{...scope,id,archived:false},select:{id:true}});
  if(!campaign)fail(404,"Campanha não encontrada.");
  const seg=req.nextUrl.searchParams.get("segment");
  const where={campaignId:id,...(seg===null?{}:{segment:normalizeSegment(seg)})};
  const pendingWhere={...where,status:"PENDING",...normalQueueDate(false)};
  const [total,remaining,processed,scheduled,reserved,rows]=await Promise.all([
   prisma.pmgVoipContact.count({where}),prisma.pmgVoipContact.count({where:pendingWhere}),prisma.pmgVoipContact.count({where:{...where,status:{in:["DONE","BLOCKED"]}}}),
   prisma.pmgVoipContact.count({where:{...where,status:"PENDING",nextCallAt:{not:null}}}),
   prisma.pmgVoipContact.count({where:{...where,status:"RESERVED"}}),
   prisma.pmgVoipContact.findMany({where:pendingWhere,orderBy:{position:"asc"},take:8,select:{id:true,name:true,phone:true}})
  ]);
  return ok({total,remaining,processed,scheduled,reserved,rows});
 }
 if(req.nextUrl.searchParams.get("view")==="overview")return ok(await voipOverview(prisma,scope,req.nextUrl.searchParams));
 const pending=await prisma.pmgVoipCall.findFirst({where:{...scope,state:ACTIVE},select:{id:true,campaignId:true,phone:true}});
 if(req.nextUrl.searchParams.get("view")==="pending")return ok({pending});
 if(req.nextUrl.searchParams.get("view")==="returns"){
  const returns=await prisma.pmgVoipContact.findMany({where:{campaign:{...scope,archived:false},status:"PENDING",nextCallAt:{not:null}},orderBy:[{nextCallAt:"asc"},{id:"asc"}],select:{id:true,name:true,phone:true,nextCallAt:true,campaignId:true,campaign:{select:{name:true}}}});
  return ok({returns,ready:gate.ready,progressive:gate.progressive,testPhone:gate.testPhone});
 }
 if(req.nextUrl.searchParams.get("view")==="due"){
  const due=await prisma.pmgVoipContact.findMany({where:{campaign:{...scope,archived:false},status:"PENDING",nextCallAt:{lte:new Date()}},orderBy:{nextCallAt:"asc"},take:50,select:{id:true,name:true,phone:true,nextCallAt:true,campaignId:true,campaign:{select:{name:true}}}});
  return ok({due,enabled:gate.enabled,ready:gate.ready,progressive:gate.progressive,testPhone:gate.testPhone});
 }
 const campaignId=req.nextUrl.searchParams.get("campaignId");
 const [campaigns,sourceCampaigns,due]=await Promise.all([
  prisma.pmgVoipCampaign.findMany({where:scope,orderBy:{createdAt:"desc"},take:100,include:{_count:{select:{contacts:true,calls:true}}}}),
  prisma.juliaCampaign.findMany({where:scope,orderBy:{createdAt:"desc"},take:100,select:{id:true,name:true}}),
  prisma.pmgVoipContact.findMany({where:{campaign:{...scope,archived:false},status:"PENDING",nextCallAt:{lte:new Date()}},orderBy:{nextCallAt:"asc"},take:50,select:{id:true,name:true,phone:true,nextCallAt:true,campaignId:true,campaign:{select:{name:true}}}})
 ]);
 const detail=campaignId?await prisma.pmgVoipCampaign.findFirst({where:{...scope,id:campaignId},include:{contacts:{orderBy:{position:"asc"},include:{calls:{where:{...scope,state:"FINISHED"},orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,select:{id:true,result:true,notes:true,responsibleName:true,whatsapp:true,finishedAt:true}}}},calls:{orderBy:{createdAt:"desc"},take:1200}}}):null;
 if(campaignId&&!detail)fail(404,"Campanha não encontrada.");
 return ok({campaigns,sourceCampaigns,detail,pending,due,progressive:gate.progressive,ready:gate.ready,testPhone:gate.progressive?null:gate.testPhone,usage:await usage(prisma,a.companyId,gate)});
});}

export async function POST(req:NextRequest){return handleApi(req,async()=>{
 const a=await requireJulia(req,true); const gate=voipGate();
 const b=await req.json(); const action=str(b.action,40); const campaignId=str(b.campaignId,100);
 // Permitir encerrar/revisar tentativa persistida mesmo após desligamento da feature.
 if(!gate.enabled&&!['finish','release-undialed','confirm-duration'].includes(action))fail(403,"VoIP desativado.");
 const scope={company_id:a.companyId,user_id:a.userId};
 const data=await prisma.$transaction(async(tx)=>{
  // MESMO lock PostgreSQL utilizado pelo Vapi/Júlia. Não chamar provedores dentro da transação.
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${a.companyId})::bigint)`;
  if(action==="create"){
   const name=str(b.name); if(!name)fail(400,"Informe o nome da campanha.");
   if(typeof b.text==="string"&&b.text.length>100000)fail(400,"Texto grande demais para uma importação. Divida em lotes na mesma campanha.");
   let rows=parseRows(str(b.text,100000)).map(x=>({...x,sourceKind:"MANUAL",sourceRef:null as string|null}));
   const kind=str(b.sourceKind,30);
   if(kind==="RADAR"||kind==="PROSPECTING"){rows=await importSource(tx,a,kind,b.sourceIds);}
   else if(b.sourceId){
    const source=await tx.juliaCampaign.findFirst({where:{...scope,id:str(b.sourceId,100)},include:{contacts:{orderBy:{createdAt:"asc"},}}});
    if(!source)fail(404,"Lista da Júlia não encontrada.");
    const seen=new Set<string>();
    rows=source.contacts.flatMap((c,i)=>{const phone=pilotPhone(c.phone);if(!phone||seen.has(phone)||c.status==="DO_NOT_CALL")return [];seen.add(phone);return [{name:c.name,phone,position:i,sourceKind:"JULIA",sourceRef:null,segment:null}];});
   }
   if(!rows.length)fail(400,"Nenhum telefone válido na lista.");
   const campaign=await tx.pmgVoipCampaign.create({data:{...scope,name,contacts:{create:rows}}});
   return {campaign,imported:rows.length};
  }
  const campaign=await tx.pmgVoipCampaign.findFirst({where:{...scope,id:campaignId}});
  if(!campaign)fail(404,"Campanha não encontrada.");
  if(action==="segment"){
   if(campaign.archived||await tx.pmgVoipCall.count({where:{...scope,campaignId,state:ACTIVE}}))fail(409,"Encerre a tentativa antes de editar o segmento.");
   const c=await tx.pmgVoipContact.findFirst({where:{campaignId,id:str(b.contactId,100)}});
   if(!c)fail(404,"Contato não encontrado.");
   if(b.segment!==null&&(typeof b.segment!=="string"||b.segment.length>100))fail(400,"Segmento inválido.");
   await tx.pmgVoipContact.update({where:{id:c.id},data:{segment:normalizeSegment(b.segment)}});return {};
  }
  if(action==="append"){
   if(campaign.archived||await tx.pmgVoipCall.count({where:{...scope,campaignId,state:ACTIVE}}))fail(409,"Encerre a tentativa e restaure a campanha antes de adicionar contatos.");
   const existing=await tx.pmgVoipContact.findMany({where:{campaignId},select:{phone:true,position:true}});
   const seen=new Set(existing.map(x=>x.phone));const max=existing.reduce((n,x)=>Math.max(n,x.position),-1);
   if(typeof b.text==="string"&&b.text.length>100000)fail(400,"Texto grande demais para uma importação. Divida em lotes na mesma campanha.");
   const rows=parseRows(str(b.text,100000)).filter(x=>!seen.has(x.phone));
   if(!rows.length)fail(400,"Nenhum contato novo válido.");
   await tx.pmgVoipContact.createMany({data:rows.map((x,i)=>({...x,campaignId,position:max+i+1}))});return {imported:rows.length};
  }
  if(action==="rename"){
   const name=str(b.name);if(!name)fail(400,"Informe o nome da campanha.");
   await tx.pmgVoipCampaign.update({where:{id:campaignId},data:{name}});return {};
  }
  if(action==="repeat-campaign"){
   if(!gate.ready||!gate.progressive||campaign.archived||b.authorized!==true)fail(403,"Confirme a autorização para repetir a campanha comercial.");
   if(await tx.pmgVoipCall.count({where:{state:ACTIVE,OR:[{company_id:a.companyId},{user_id:a.userId},{ramal:gate.ramal}]}}))fail(409,"Encerre a tentativa ativa antes de repetir.");
   const segment=b.segment;
   if(segment!==undefined&&segment!==null&&(typeof segment!=="string"||!normalizeSegment(segment)||segment!==normalizeSegment(segment)))fail(400,"Filtro de segmento inválido.");
   const where={campaignId,...(segment!==undefined?{segment:normalizeSegment(segment)}:{})};
   const contacts=await tx.pmgVoipContact.findMany({where:{...where,status:"DONE",nextCallAt:null},include:{calls:{where:{...scope,state:"FINISHED"},orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,select:{result:true}}}});
   const eligible=contacts.filter(c=>repeatEligible({...c,result:c.calls[0]?.result}));
   const ids=eligible.map(c=>c.id);
   // Preserve all call records and attempts. Reservation still checks opt-out, other campaigns' agenda, ownership and quota.
   if(ids.length)await tx.pmgVoipContact.updateMany({where:{...where,id:{in:ids},status:"DONE",nextCallAt:null},data:{status:"PENDING"}});
   const pending=await tx.pmgVoipContact.count({where:{...where,status:"PENDING",nextCallAt:null}});
   if(!pending)fail(409,"Não há contatos elegíveis para repetir. Confira bloqueios e retornos na agenda.");
   return {requeued:ids.length,pending};
  }
  if(action==="retry"){
   if(!gate.ready||!gate.progressive||campaign.archived)fail(403,"Habilite a operação comercial para repetir ligações.");
   if(await tx.pmgVoipCall.count({where:{...scope,state:ACTIVE}}))fail(409,"Encerre a tentativa ativa antes de preparar nova fila.");
   if(!Array.isArray(b.contactIds)||!b.contactIds.length||b.contactIds.some((id:unknown)=>typeof id!=="string"||!id||id.length>100))fail(400,"Selecione contatos válidos.");
   const ids=[...new Set<string>(b.contactIds)];
   const contacts=await tx.pmgVoipContact.findMany({where:{campaignId,id:{in:ids},status:"DONE",nextCallAt:null},include:{calls:{where:{...scope,state:"FINISHED"},orderBy:[{createdAt:"desc"},{id:"desc"}],take:1,select:{result:true}}}});
   const eligible=contacts.filter(c=>retryEligible({...c,result:c.calls[0]?.result}));
   if(!eligible.length)fail(409,"Nenhum contato selecionado está elegível para nova tentativa.");
   const contactIds=eligible.map(c=>c.id);
   await tx.pmgVoipContact.updateMany({where:{campaignId,id:{in:contactIds},status:"DONE",nextCallAt:null},data:{status:"PENDING"}});
   return {contactIds};
  }
  if(action==="archive"||action==="restore"){
   if(action==="archive"&&await tx.pmgVoipContact.count({where:{campaignId,status:"PENDING",nextCallAt:{not:null}}}))fail(409,"Campanha tem retornos agendados. Conclua os retornos antes de excluir da lista.");
   if(await tx.pmgVoipCall.count({where:{...scope,campaignId,state:ACTIVE}}))fail(409,"Encerre ou revise a tentativa antes de arquivar.");
   await tx.pmgVoipCampaign.update({where:{id:campaignId},data:{archived:action==="archive"}});return {};
  }
  if(action==="reserve"){
   if(campaign.archived||!gate.ready||b.authorized!==true||str(b.ramal,20)!==gate.ramal)fail(403,"Campanha, ramal ou autorização indisponível.");
   if(!workHours())fail(403,"Discagem de segunda a sexta, das 9h às 18h (São Paulo).");
   const requestId=str(b.requestId,80);
   if(!/^[0-9a-f-]{36}$/i.test(requestId))fail(400,"Chave de idempotência obrigatória.");
   if(await tx.pmgVoipCall.findUnique({where:{requestId}}))fail(409,"Reserva já recebida. Confira a tentativa pendente; não repita a discagem.");
   if(await tx.pmgVoipCall.count({where:{state:ACTIVE,OR:[{company_id:a.companyId},{user_id:a.userId},{ramal:gate.ramal}]} }))fail(409,"Existe tentativa VoIP não encerrada. Revise antes de continuar.");
   if(await tx.juliaContact.count({where:{status:{in:LIVE_STATUSES},campaign:{company_id:a.companyId}}}))fail(409,"Existe ligação IA em andamento. Aguarde a conclusão.");
   // Falhas/incertezas persistem como reserva até verificação; jamais liberar por expiração.
   const meter=await usage(tx,a.companyId,gate);
   if(!meter||!gate.cycle)fail(403,"Confirme o ciclo de franquia Nvoip no servidor.");
   if(meter.unknown)fail(409,"Há duração de ligação não confirmada neste ciclo. Confira o histórico da Nvoip antes de prosseguir.");
   if(meter.remainingSeconds<=0)fail(429,"Teto interno de 295 minutos atingido.");
   const target=str(b.targetContactId,100);
   // No modo piloto, uma única tentativa por acionamento, só no número permitido.
   if(!gate.progressive&&!target)fail(403,"Piloto: selecione o contato individual de teste.");
   const segment=b.segment;
   if(segment!==undefined&&segment!==null&&(typeof segment!=="string"||!normalizeSegment(segment)||segment!==normalizeSegment(segment)))fail(400,"Filtro de segmento inválido.");
   const selectedIds=b.contactIds;
   if(selectedIds!==undefined&&(!Array.isArray(selectedIds)||!selectedIds.length||selectedIds.some((id:unknown)=>typeof id!=="string"||!id||id.length>100)))fail(400,"Fila selecionada inválida.");
   const candidates=await tx.pmgVoipContact.findMany({where:{campaignId,status:"PENDING",...normalQueueDate(!!target),...(target?{id:target}:selectedIds?{id:{in:selectedIds as string[]}}:{}),...(!target&&segment!==undefined?{segment:normalizeSegment(segment)}:{})},orderBy:{position:"asc"}});
   const queue=emptyQueueDiagnostic(candidates.length);
   for(const c of candidates){
    const phone=pilotPhone(c.phone);
    if(!phone){queue.invalid++;continue;}
    if(!gate.progressive&&phone!==gate.testPhone){queue.pilotRestricted++;continue;}
    // Retorno programado em qualquer campanha não deve ser consumido pela fila comum.
    if(!c.nextCallAt&&await tx.pmgVoipContact.count({where:{phone,status:"PENDING",nextCallAt:{not:null},campaign:{...scope,archived:false}}})){queue.scheduledElsewhere++;continue;}
    const [voipBlock,iaBlock]=await Promise.all([
     tx.pmgVoipCall.findFirst({where:{company_id:a.companyId,phone,result:"NO_CONTACT"},select:{id:true}}),
     tx.juliaContact.findFirst({where:{phone,status:"DO_NOT_CALL",campaign:{company_id:a.companyId}},select:{id:true}})
    ]);
    if(voipBlock||iaBlock||await crmBlocked(tx,a.companyId,phone)){await tx.pmgVoipContact.update({where:{id:c.id},data:{status:"BLOCKED",nextCallAt:null}});queue.blocked++;continue;}
    const profile=await commercialInfo(tx,a,c);
    if(!profile.allowed){queue.sourceUnavailable++;continue;}
    const previous=await tx.pmgVoipCall.findFirst({where:{...scope,contactId:c.id,state:"FINISHED"},orderBy:[{createdAt:"desc"},{id:"desc"}],select:{responsibleName:true,whatsapp:true,notes:true,result:true}});
    const attempt=await tx.pmgVoipCall.create({data:{...scope,requestId,campaignId,contactId:c.id,phone,ramal:gate.ramal}});
    await tx.pmgVoipContact.update({where:{id:c.id},data:{status:"RESERVED",attempts:{increment:1},segment:c.segment||normalizeSegment(profile.info.segment)}});
    return {row:{id:c.id,name:c.name,phone,callId:attempt.id,remainingSeconds:meter.remainingSeconds,cycleEnd:meter.cycleEnd,commercial:{...profile.info,segment:c.segment||profile.info.segment},previous,responsibleName:previous?.responsibleName||profile.info.responsibleName||"",whatsapp:previous?.whatsapp||""}};
   }
   return {row:null,queue};
  }
  if(action==="confirm-duration"){
   const call=await tx.pmgVoipCall.findFirst({where:{...scope,campaignId,id:str(b.callId,100),state:"FINISHED",durationSeconds:null}});
   const seconds=b.durationSeconds;
   if(!call||b.confirmed!==true||typeof seconds!=="number"||!Number.isInteger(seconds)||seconds<0||seconds>86400)fail(400,"Confirme a duração no painel Nvoip.");
   const history:Prisma.InputJsonValue=[...(Array.isArray(call.history)?call.history:[]),{type:"duration_confirmed",seconds,at:new Date().toISOString(),userId:a.userId}];
   await tx.pmgVoipCall.update({where:{id:call.id},data:{durationSeconds:seconds,history}});return {};
  }
  if(action==="finish"||action==="release-undialed"||action==="reclassify"){
   const call=await tx.pmgVoipCall.findFirst({where:{...scope,campaignId,id:str(b.callId,100)},include:{contact:true}});
   if(!call)fail(404,"Tentativa não encontrada.");
   if(action==="release-undialed"){
    if(call.state==="RELEASED")return {};
    if(call.state!==ACTIVE||b.undialed!==true)fail(409,"Reserva não pode ser devolvida sem confirmação de que não discou.");
    await tx.pmgVoipCall.update({where:{id:call.id},data:{state:"RELEASED",finishedAt:new Date(),notes:"Reserva devolvida antes de discar"}});
    await tx.pmgVoipContact.update({where:{id:call.contactId},data:{status:"PENDING",attempts:{decrement:1}}});return {};
   }
   const result=str(b.result,40);
   if(!RESULTS.includes(result as typeof RESULTS[number]))fail(400,"Resultado inválido.");
   if(action==="finish"&&call.state==="FINISHED"&&call.result===result)return {};
   if(action==="finish"&&(call.state!==ACTIVE||b.ended!==true))fail(409,"Encerramento não confirmado.");
   if(action==="reclassify"&&(result===REVIEW||call.state!=="FINISHED"||call.result!==REVIEW))fail(409,"Somente tentativas em revisão podem ser reclassificadas.");
   if(action==="reclassify"){const latest=await tx.pmgVoipCall.findFirst({where:{contactId:call.contactId,state:{not:"RELEASED"}},orderBy:{createdAt:"desc"},select:{id:true}});if(latest?.id!==call.id)fail(409,"Classifique apenas a tentativa mais recente.");}
   if((call.contact.status==="RESERVED"||call.contact.status==="BLOCKED")&&action==="reclassify")fail(409,"Contato com chamada ativa.");
   const nextCallAt=result==="CALLBACK"?validSchedule(b.nextCallAt):null;
   if(result==="CALLBACK"&&!nextCallAt)fail(400,"Retorno: de 15 minutos a 30 dias, em horário comercial.");
   const notes=str(b.notes,1500); const details=b.details&&typeof b.details==="object"?b.details:{};
   const whatsapp=details.whatsapp?pilotPhone(str(details.whatsapp,40)):null;
   if(details.whatsapp&&!whatsapp)fail(400,"WhatsApp inválido.");
   const duration=Number(b.durationSeconds);const durationSeconds=typeof b.durationSeconds==="number"&&Number.isInteger(duration)&&duration>=0&&duration<=86400?duration:null;
   if(action==="finish"&&durationSeconds===null)fail(400,"Informe a duração SIP confirmada (zero se não houve atendimento).");
   const history:Prisma.InputJsonValue=action==="reclassify"?[...(Array.isArray(call.history)?call.history:[]),{result:call.result,notes:call.notes,at:new Date().toISOString(),userId:a.userId}]:[];
   // Atividade e resultado na mesma transação. Nunca criar pedido ou mensagem.
   const linked=await handoff(tx,a,{phone:call.phone,name:call.contact.name,result,notes,nextCallAt,whatsapp,callId:call.id});
   await tx.pmgVoipCall.update({where:{id:call.id},data:{handoffState:linked.message||null,handoffActivityId:linked.activityId,state:"FINISHED",result,notes,responsibleName:str(details.responsibleName,140)||call.responsibleName,whatsapp:whatsapp||call.whatsapp,durationSeconds:action==="finish"?durationSeconds:call.durationSeconds,finishedAt:call.finishedAt||new Date(),history}});
   // Encerrar lembrete de retorno anterior somente após encerramento confirmado.
   if(action==="finish"){
    const previous=await tx.pmgVoipCall.findMany({where:{contactId:call.contactId,id:{not:call.id},handoffActivityId:{not:null}},select:{handoffActivityId:true}});
    const ids=previous.flatMap(x=>x.handoffActivityId?[x.handoffActivityId]:[]);
    if(ids.length)await tx.salesCustomerActivity.updateMany({where:{id:{in:ids},company_id:a.companyId,seller_id:a.userId,scheduled_at:{not:null},status:{in:["pendente","atrasado"]}},data:{status:"concluido",completed_at:new Date(),completed_by:a.userId,notify:false}});
   }
   await tx.pmgVoipContact.update({where:{id:call.contactId},data:{status:result==="NO_CONTACT"?"BLOCKED":nextCallAt?"PENDING":"DONE",nextCallAt}});
   return {handoff:{state:linked.state,message:linked.message}};
  }
  if(action==="schedule"){
   if(campaign.archived)fail(409,"Restaure a campanha antes de reagendar.");
   const c=await tx.pmgVoipContact.findFirst({where:{campaignId,id:str(b.contactId,100)}});
   const at=validSchedule(b.nextCallAt);
   if(!c||!at||c.attempts<1||c.status==="BLOCKED"||c.status==="RESERVED")fail(409,"Contato ou data não elegível para reagendamento.");
   const last=await tx.pmgVoipCall.findFirst({where:{contactId:c.id,state:"FINISHED"},orderBy:{createdAt:"desc"}});
   if(!last||["NO_CONTACT","INVALID_NUMBER"].includes(last.result||""))fail(409,"Contato não elegível para reagendamento.");
   if(await tx.pmgVoipCall.count({where:{company_id:a.companyId,phone:c.phone,result:"NO_CONTACT"}})||await tx.juliaContact.count({where:{phone:c.phone,status:"DO_NOT_CALL",campaign:{company_id:a.companyId}}}))fail(403,"Contato bloqueado.");
   if(await crmBlocked(tx,a.companyId,c.phone))fail(403,"Contato bloqueado no CRM.");
   if(last.handoffActivityId)await tx.salesCustomerActivity.updateMany({where:{id:last.handoffActivityId,company_id:a.companyId,seller_id:a.userId},data:{scheduled_at:at,status:"pendente",notify:true}});
   else {const linked=await handoff(tx,a,{phone:c.phone,name:c.name,result:"CALLBACK",notes:"Nova tentativa agendada",nextCallAt:at,whatsapp:null,callId:last.id});await tx.pmgVoipCall.update({where:{id:last.id},data:{handoffActivityId:linked.activityId,handoffState:linked.message||null}});}
   await tx.pmgVoipContact.update({where:{id:c.id},data:{status:"PENDING",nextCallAt:at}});return {};
  }
  fail(400,"Ação inválida.");
 },{maxWait:5000,timeout:20000});
 return ok(data);
});}
