import { normalizeSegment } from "./kanban";
import { pilotPhone } from "./voip-pilot";
export const RESULTS = ["ANSWERED","INTERESTED","CALLBACK","WHATSAPP_REQUEST","NO_INTEREST","SALE","VOICEMAIL","NO_ANSWER","BUSY","WRONG_PERSON","BUSINESS_CLOSED","INVALID_NUMBER","NO_CONTACT","VOIP_REVIEW"] as const;
export const MAX_ATTEMPTS = 3;
export function workHours(date = new Date()) {
  const p = new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",weekday:"short",hour:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const day=p.find(x=>x.type==="weekday")?.value;
  const hour=Number(p.find(x=>x.type==="hour")?.value);
  return day!=="Sat"&&day!=="Sun"&&hour>=9&&hour<18;
}
export function parseRows(text:string) {
 const seen=new Set<string>();
 return text.split(/\r?\n/).filter(x=>x.trim()).slice(0,400).flatMap((line,i)=>{
   const sep=line.includes("\t")?"\t":line.includes(";")?";":",";
   const parts=line.split(sep); const phone=pilotPhone(parts.length===1?parts[0]:parts[1]);
   if(parts.length>3||!phone||seen.has(phone))return [];
   seen.add(phone); return [{name:(parts.length===1?`Contato ${i+1}`:parts[0].trim()||`Contato ${i+1}`).slice(0,180),phone,position:i,segment:normalizeSegment(parts[2])}];
 });
}
export function validSchedule(value:unknown,now=Date.now()) {
 if(typeof value!=="string")return null;
 const d=new Date(value); return Number.isFinite(d.getTime())&&d.getTime()>=now+15*60_000&&d.getTime()<=now+30*86400_000&&workHours(d)?d:null;
}
