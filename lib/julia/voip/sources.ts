import "server-only";
import type { Prisma } from "@prisma/client";
import { pilotPhone } from "./voip-pilot";
import { variants } from "./commercial";
import { normalizeSegment } from "./kanban";
import { fail } from "./server";

type Access = {companyId:string; userId:string};
type Source = {sourceKind:string; sourceRef:string|null; phone:string};
export type VoipCommercialInfo = {source:string; externalId?:string|null; city?:string|null; segment?:string|null; lastOrderAt?:string|null; creditLimit?:number|null; paymentMethod?:string|null; responsibleName?:string|null; whatsapp?:string|null; previousNotes?:string|null; address?:string|null; email?:string|null; cnpj?:string|null};
const radarWhere=(a:Access)=>({company_id:a.companyId,active:true,exports:{some:{company_id:a.companyId,clientId:a.userId}}});
const radarSelect={id:true,name:true,phone1:true,phone2:true,externalId:true,city:true,state:true,segment:true,lastOrderAt:true,creditLimit:true,paymentMethod:true,address:true,email:true} as const;
const externalWhere=(a:Access)=>({company_id:a.companyId,seller_id:a.userId,status:{not:"descartado"}});
const externalSelect={id:true,company_name:true,phone:true,owner_name:true,buyer_name:true,whatsapp:true,notes:true,address:true,email:true,cnpj:true,prospect_company:{select:{city_hint:true,region_hint:true,segment_hint:true}}} as const;
export async function importSource(tx:Prisma.TransactionClient,a:Access,kind:string,raw:unknown){
 if(!Array.isArray(raw)||raw.length<1||raw.length>400)fail(400,"Selecione de 1 a 400 contatos.");
 const ids=[...new Set(raw.filter((x):x is string=>typeof x==="string"&&x.length>0&&x.length<=100))];
 if(ids.length!==new Set(raw).size)fail(400,"Identificadores inválidos.");
 if(kind==="PROSPECTING"&&ids.some(id=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))fail(400,"Identificador de prospecção inválido.");
 const list=kind==="RADAR"?(await tx.prospect.findMany({where:{...radarWhere(a),id:{in:ids}},select:radarSelect})).map(p=>({id:p.id,name:p.name,phone:p.phone1,segment:normalizeSegment(p.segment)})):kind==="PROSPECTING"?(await tx.externalProspectLead.findMany({where:{...externalWhere(a),id:{in:ids}},select:externalSelect})).map(p=>({id:p.id,name:p.company_name||"Contato",phone:p.phone,segment:normalizeSegment(p.prospect_company.segment_hint)})):fail(400,"Origem inválida.");
 const byId=new Map(list.map(p=>[p.id,p]));const seen=new Set<string>();
 return ids.flatMap((id,position)=>{const p=byId.get(id);const phone=pilotPhone(p?.phone||"");if(!p||!phone||seen.has(phone))return [];seen.add(phone);return [{name:p.name.slice(0,180),phone,position,sourceKind:kind,sourceRef:id,segment:p.segment}];});
}
// A ficha é consultada no servidor a cada reserva; não confiar em dados do navegador.
export async function commercialInfo(tx:Prisma.TransactionClient,a:Access,c:Source):Promise<{allowed:boolean;info:VoipCommercialInfo}>{
 const phones=variants(c.phone);
 let external:VoipCommercialInfo|null=null;
 if(c.sourceKind==="PROSPECTING"){
  const p=await tx.externalProspectLead.findFirst({where:{...externalWhere(a),id:c.sourceRef||"00000000-0000-0000-0000-000000000000"},select:externalSelect});
  if(!p||pilotPhone(p.phone||"")!==c.phone)return {allowed:false,info:{source:"Prospecção"}};
  external={source:"Prospecção",city:[p.prospect_company.city_hint,p.prospect_company.region_hint].filter(Boolean).join(" - "),segment:p.prospect_company.segment_hint,responsibleName:p.buyer_name||p.owner_name,whatsapp:p.whatsapp,previousNotes:p.notes,address:p.address,email:p.email,cnpj:p.cnpj};
 }
 const candidates=await tx.prospect.findMany({where:{...radarWhere(a),...(c.sourceKind==="RADAR"?{id:c.sourceRef||""}:{OR:[{phone1:{in:phones}},{phone2:{in:phones}}]})},select:radarSelect,take:2});
 const p=candidates.length===1?candidates[0]:null;
 const match=p&&[p.phone1,p.phone2].some(x=>pilotPhone(x||"")===c.phone);
 if(c.sourceKind==="RADAR"&&!match)return {allowed:false,info:{source:"Radar"}};
 if(p&&match)return {allowed:true,info:{...external,source:external?"Prospecção + Radar":"Radar",externalId:p.externalId,city:[p.city,p.state].filter(Boolean).join(" - ")||external?.city,segment:p.segment||external?.segment,lastOrderAt:p.lastOrderAt?.toISOString(),creditLimit:p.creditLimit,paymentMethod:p.paymentMethod,address:p.address||external?.address,email:p.email||external?.email}};
 return {allowed:true,info:external||{source:c.sourceKind==="JULIA"?"Lista da Júlia":"Manual"}};
}
