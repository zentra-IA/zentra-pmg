import "server-only";
import { JuliaAccessError } from "@/lib/julia/access";
import { pilotConfig,pilotPhone,pilotRamal } from "./voip-pilot";
export function voipGate() {
 const enabled=process.env.PMG_VOIP_ENABLED==="true";
 const config=pilotConfig(process.env.PMG_VOIP_WSS||"",process.env.PMG_VOIP_DOMAIN||"",process.env.PMG_VOIP_FORMAT||"national");
 const ramal=(process.env.PMG_VOIP_ALLOWED_RAMAL||"").trim();
 const progressive=process.env.PMG_VOIP_PROGRESSIVE_ENABLED==="true";
 const testPhone=pilotPhone(process.env.PMG_VOIP_TEST_PHONE||"");
 const dailyLimit=Number(process.env.PMG_VOIP_DAILY_LIMIT||"50");
 const ready=enabled&&!!config&&pilotRamal(ramal)&&Number.isInteger(dailyLimit)&&dailyLimit>=1&&dailyLimit<=400&&(progressive||!!testPhone);
 return {enabled,ready,config,ramal,progressive,testPhone,dailyLimit};
}
export function fail(status:number,message:string):never {throw new JuliaAccessError(status,message);}
