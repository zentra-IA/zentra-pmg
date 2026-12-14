export const VOIP_STAGES = [
 {id:"NEW",label:"Novos / a ligar",color:"border-slate-400"},
 {id:"ACTIVE",label:"Em ligação / reserva",color:"border-blue-500"},
 {id:"ANSWERED",label:"Atendidos",color:"border-sky-500"},
 {id:"INTERESTED",label:"Interessados",color:"border-emerald-500"},
 {id:"WHATSAPP",label:"Pediu WhatsApp",color:"border-green-500"},
 {id:"CALLBACK",label:"Retorno agendado",color:"border-amber-500"},
 {id:"NO_ANSWER",label:"Sem contato",color:"border-orange-500"},
 {id:"NO_INTEREST",label:"Sem interesse",color:"border-slate-500"},
 {id:"SALE",label:"Venda",color:"border-emerald-700"},
 {id:"REVIEW",label:"Revisão",color:"border-violet-500"},
 {id:"INVALID",label:"Inválidos / encerrados",color:"border-rose-500"},
 {id:"BLOCKED",label:"Não contatar / bloqueado",color:"border-red-700"},
] as const;
export type VoipStage=typeof VOIP_STAGES[number]["id"];
export function normalizeSegment(value:unknown):string|null {
 if(typeof value!=="string")return null;
 return value.trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR").slice(0,100).trim()||null;
}
export function voipStage(status:string,nextCallAt:string|Date|null,result:string|null|undefined):VoipStage {
 if(status==="BLOCKED"||result==="NO_CONTACT")return "BLOCKED";
 if(status==="RESERVED")return "ACTIVE";
 if(status==="PENDING")return nextCallAt?"CALLBACK":"NEW";
 switch(result){
  case "ANSWERED":return "ANSWERED";
  case "INTERESTED":return "INTERESTED";
  case "WHATSAPP_REQUEST":return "WHATSAPP";
  case "CALLBACK":return "CALLBACK";
  case "NO_INTEREST":return "NO_INTEREST";
  case "SALE":return "SALE";
  case "NO_ANSWER":case "BUSY":case "VOICEMAIL":return "NO_ANSWER";
  case "INVALID_NUMBER":case "BUSINESS_CLOSED":case "WRONG_PERSON":return "INVALID";
  default:return "REVIEW";
 }
}
