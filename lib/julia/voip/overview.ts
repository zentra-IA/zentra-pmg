import type { Prisma } from "@prisma/client";

type Scope={company_id:string;user_id:string};
export async function voipOverview(db:Prisma.TransactionClient,scope:Scope,params:URLSearchParams){
 const company=scope.company_id,user=scope.user_id;
 const page=Math.max(0,Math.min(10000,Math.floor(Number(params.get("page"))||0)));
 const segment=(params.get("segment")||"").slice(0,100),origin=(params.get("origin")||"").slice(0,30),campaign=(params.get("campaign")||"").slice(0,100),search=(params.get("q")||"").slice(0,100),result=(params.get("result")||"").slice(0,40);
 const report=params.get("mode")==="reports";
 if(report){
  const range=params.get("range")==="7"?7:params.get("range")==="30"?30:0;
  const now=new Date();
  const start=range?new Date(now.getTime()-range*86400000):new Date(0);
  const [totals,days,segments,campaigns,clients]=await Promise.all([
   db.$queryRaw<Array<{attempts:number;finished:number;withAudio:number;interest:number;whatsapp:number;returns:number;sales:number;seconds:number;unknown:number;today:number}>>`SELECT count(*) FILTER(WHERE state <> 'RELEASED')::int AS attempts,count(*) FILTER(WHERE state='FINISHED')::int AS finished,count(*) FILTER(WHERE state='FINISHED' AND "durationSeconds">0)::int AS "withAudio",count(*) FILTER(WHERE result='INTERESTED')::int AS interest,count(*) FILTER(WHERE result='WHATSAPP_REQUEST')::int AS whatsapp,count(*) FILTER(WHERE result='CALLBACK')::int AS returns,count(*) FILTER(WHERE result='SALE')::int AS sales,COALESCE(sum("durationSeconds") FILTER(WHERE state='FINISHED'),0)::int AS seconds,count(*) FILTER(WHERE state='FINISHED' AND "durationSeconds" IS NULL)::int AS unknown,count(*) FILTER(WHERE state<>'RELEASED' AND (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date=(now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS today FROM pmg_voip_calls WHERE company_id=${company}::uuid AND user_id=${user}::uuid AND "createdAt">=${start}`,
   db.$queryRaw<Array<{day:string;attempts:number;withAudio:number;seconds:number}>>`SELECT to_char((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date,'YYYY-MM-DD') AS day,count(*)::int AS attempts,count(*) FILTER(WHERE state='FINISHED' AND "durationSeconds">0)::int AS "withAudio",COALESCE(sum("durationSeconds") FILTER(WHERE state='FINISHED'),0)::int AS seconds FROM pmg_voip_calls WHERE company_id=${company}::uuid AND user_id=${user}::uuid AND state<>'RELEASED' AND "createdAt">=GREATEST(${start},now() AT TIME ZONE 'UTC' - interval '30 days') GROUP BY 1 ORDER BY 1`,
   db.$queryRaw<Array<{name:string;attempts:number;withAudio:number;sales:number}>>`SELECT COALESCE(c.segment,'Sem segmento') AS name,count(*)::int AS attempts,count(*) FILTER(WHERE l.state='FINISHED' AND l."durationSeconds">0)::int AS "withAudio",count(*) FILTER(WHERE l.result='SALE')::int AS sales FROM pmg_voip_calls l JOIN pmg_voip_contacts c ON c.id=l."contactId" WHERE l.company_id=${company}::uuid AND l.user_id=${user}::uuid AND l.state<>'RELEASED' AND l."createdAt">=${start} GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 100`,
   db.$queryRaw<Array<{name:string;id:string;attempts:number;withAudio:number;sales:number}>>`SELECT c.name,c.id,count(*)::int AS attempts,count(*) FILTER(WHERE l.state='FINISHED' AND l."durationSeconds">0)::int AS "withAudio",count(*) FILTER(WHERE l.result='SALE')::int AS sales FROM pmg_voip_calls l JOIN pmg_voip_campaigns c ON c.id=l."campaignId" WHERE l.company_id=${company}::uuid AND l.user_id=${user}::uuid AND l.state<>'RELEASED' AND l."createdAt">=${start} GROUP BY c.id,c.name ORDER BY 3 DESC,c.id LIMIT 100`,
   db.$queryRaw<Array<{unique:number;waiting:number;due:number}>>`SELECT count(DISTINCT c.phone)::int AS "unique",count(DISTINCT c.phone) FILTER(WHERE c.status='PENDING' AND (c."nextCallAt" IS NULL OR c."nextCallAt"<=now() AT TIME ZONE 'UTC'))::int AS waiting,count(DISTINCT c.phone) FILTER(WHERE c.status='PENDING' AND c."nextCallAt" IS NOT NULL)::int AS due FROM pmg_voip_contacts c JOIN pmg_voip_campaigns p ON p.id=c."campaignId" WHERE p.company_id=${company}::uuid AND p.user_id=${user}::uuid AND NOT p.archived`
  ]);
  return {summary:{...totals[0],...clients[0]},days,segments,campaigns};
 }
 // Escopo do usuário em todas as consultas; agrupamento por número normalizado já armazenado.
 // Opt-out prevalece inclusive quando registrado numa campanha arquivada do mesmo usuário.
 const rows=await db.$queryRaw<Array<{id:string;name:string;phone:string;status:string;attempts:number;nextCallAt:Date|null;campaignId:string;campaignName:string;campaignNames:string;segment:string|null;sourceKind:string;result:string|null;notes:string|null;responsibleName:string|null;whatsapp:string|null;finishedAt:Date|null;total:number}>>`
 WITH candidates AS (
 SELECT c.id,c.name,c.phone,c.status,c.attempts,c."nextCallAt",c."campaignId",p.name AS "campaignName",c.segment,c."sourceKind",l.result,l.notes,l."responsibleName",l.whatsapp,l."finishedAt",p."createdAt" AS campaign_created,
 EXISTS(SELECT 1 FROM pmg_voip_calls b WHERE b.company_id=${company}::uuid AND b.user_id=${user}::uuid AND b.phone=c.phone AND b.result='NO_CONTACT') AS blocked
 FROM pmg_voip_contacts c JOIN pmg_voip_campaigns p ON p.id=c."campaignId"
 LEFT JOIN LATERAL (SELECT result,notes,"responsibleName",whatsapp,"finishedAt" FROM pmg_voip_calls WHERE "contactId"=c.id AND company_id=${company}::uuid AND user_id=${user}::uuid AND state='FINISHED' ORDER BY "createdAt" DESC,id DESC LIMIT 1) l ON true
 WHERE p.company_id=${company}::uuid AND p.user_id=${user}::uuid AND NOT p.archived
 ), ranked AS (
 SELECT *,row_number() OVER(PARTITION BY phone ORDER BY CASE WHEN blocked OR status='BLOCKED' THEN 0 WHEN status='RESERVED' THEN 1 WHEN status='PENDING' AND "nextCallAt" IS NOT NULL THEN 2 ELSE 3 END,"finishedAt" DESC NULLS LAST,campaign_created DESC,id) AS rank FROM candidates
 ), filtered AS (
 SELECT id,name,phone,CASE WHEN blocked THEN 'BLOCKED' ELSE status END AS status,attempts,"nextCallAt","campaignId","campaignName",(SELECT string_agg(DISTINCT pc.name, ', ' ORDER BY pc.name) FROM pmg_voip_contacts cc JOIN pmg_voip_campaigns pc ON pc.id=cc."campaignId" WHERE cc.phone=ranked.phone AND pc.company_id=${company}::uuid AND pc.user_id=${user}::uuid AND NOT pc.archived) AS "campaignNames",segment,"sourceKind",result,notes,"responsibleName",whatsapp,"finishedAt" FROM ranked WHERE rank=1
 AND (${segment}='' OR COALESCE(segment,'')=${segment}) AND (${origin}='' OR "sourceKind"=${origin}) AND (${campaign}='' OR EXISTS(SELECT 1 FROM pmg_voip_contacts cc JOIN pmg_voip_campaigns pc ON pc.id=cc."campaignId" WHERE cc.phone=ranked.phone AND pc.id=${campaign} AND pc.company_id=${company}::uuid AND pc.user_id=${user}::uuid AND NOT pc.archived)) AND (${result}='' OR COALESCE(result,'')=${result}) AND (${search}='' OR strpos(lower(name||' '||phone),lower(${search}))>0)
 ) SELECT *,count(*) OVER()::int AS total FROM filtered ORDER BY name,phone LIMIT 120 OFFSET ${page*120}`;
 return {rows,total:rows[0]?.total??0,page};
}
