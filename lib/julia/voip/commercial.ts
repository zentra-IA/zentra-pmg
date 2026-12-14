import "server-only";
import type { Prisma } from "@prisma/client";
export function variants(phone:string){const ddd=phone.slice(0,2),local=phone.slice(2),pretty=local.slice(0,-4)+"-"+local.slice(-4);return [phone,`55${phone}`,`+55${phone}`,`(${ddd}) ${pretty}`,`${ddd} ${pretty}`,`+55 (${ddd}) ${pretty}`];}
export async function crmBlocked(tx:Prisma.TransactionClient,companyId:string,phone:string){
 const list=variants(phone);
 const [lead,customer,prospect]=await Promise.all([
  tx.leads.findFirst({where:{company_id:companyId,phone:{in:list},opt_out:true},select:{id:true}}),
  tx.salesCustomer.findFirst({where:{company_id:companyId,status:"bloqueado",OR:[{phone:{in:list}},{whatsapp:{in:list}}]},select:{id:true}}),
  tx.prospect.findFirst({where:{company_id:companyId,active:false,OR:[{phone1:{in:list}},{phone2:{in:list}}]},select:{id:true}})
 ]);
 return Boolean(lead||customer||prospect);
}
// Nunca assumir posse de uma carteira existente, nem criar mensagem/conversa WhatsApp.
// Criar apenas atividade comercial quando um resultado humano justificar seguimento.
export async function handoff(tx:Prisma.TransactionClient,a:{companyId:string;userId:string},v:{phone:string;name:string;result:string;notes:string;nextCallAt:Date|null;whatsapp:string|null;callId:string}){
 if(!["INTERESTED","WHATSAPP_REQUEST","CALLBACK","SALE"].includes(v.result))return {state:"none",message:"",activityId:null};
 const phones=[...new Set([...variants(v.phone),...(v.whatsapp?variants(v.whatsapp):[])])];
 const [leads,customers]=await Promise.all([
  tx.leads.findMany({where:{company_id:a.companyId,phone:{in:phones}},select:{id:true,owner_user_id:true,opt_out:true},take:3}),
  tx.salesCustomer.findMany({where:{company_id:a.companyId,OR:[{phone:{in:phones}},{whatsapp:{in:phones}}]},select:{id:true,seller_id:true,status:true},take:3})
 ]);
 if(leads.some(l=>l.owner_user_id!==a.userId||l.opt_out)||customers.some(c=>c.seller_id!==a.userId||c.status==="bloqueado")||leads.length>1||customers.length>1){return {state:"review",message:"CRM: vínculo não criado; carteira diferente, bloqueada ou correspondência ambígua. Revise manualmente.",activityId:null};}
 let leadId=leads[0]?.id||null;const customerId=customers[0]?.id||null;
 // O lead novo não entra na automação WhatsApp. Apenas o telefone efetivamente discado.
 if(!leadId&&!customerId&&v.result!=="CALLBACK"){
  // createMany + skipDuplicates evita sobrescrever lead criado concorrencialmente.
  await tx.leads.createMany({data:[{company_id:a.companyId,owner_user_id:a.userId,name:v.name,phone:`55${v.phone}`,status:"novo",ai_paused:true,paused:true,opening_sent:false,opt_out:false}],skipDuplicates:true});
  const linked=await tx.leads.findFirst({where:{company_id:a.companyId,phone:`55${v.phone}`},select:{id:true,owner_user_id:true,opt_out:true}});
  if(!linked||linked.owner_user_id!==a.userId||linked.opt_out)return {state:"review",message:"CRM: contato já vinculado ou indisponível. Nenhuma carteira foi alterada.",activityId:null};
  leadId=linked.id;
 }
 const title=({INTERESTED:"Interesse por ligação VoIP",WHATSAPP_REQUEST:"Cliente pediu WhatsApp (confirmar autorização)",CALLBACK:"Retorno VoIP",SALE:"Venda informada por ligação VoIP"} as Record<string,string>)[v.result];
 const activity=await tx.salesCustomerActivity.create({data:{company_id:a.companyId,seller_id:a.userId,customer_id:customerId,lead_id:leadId,phone:`55${v.phone}`,origin:"voip",type:"followup",title,description:[v.name,v.notes,`Tentativa VoIP ${v.callId}`].filter(Boolean).join("\n"),scheduled_at:v.nextCallAt,status:"pendente",notify:!!v.nextCallAt}});
 return {state:"linked",message:"Atividade registrada no CRM da Júlia, sem envio de mensagem.",activityId:activity.id};
}
