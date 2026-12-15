import "server-only";
import { JuliaAccessError } from "@/lib/julia/access";
import { pilotConfig,pilotPhone,pilotRamal } from "./voip-pilot";
import {quotaCycle} from "./quota";
export function voipGate() {
 const enabled=process.env.PMG_VOIP_ENABLED==="true";
 const config=pilotConfig(process.env.PMG_VOIP_WSS||"",process.env.PMG_VOIP_DOMAIN||"",process.env.PMG_VOIP_FORMAT||"national");
 const ramal=(process.env.PMG_VOIP_ALLOWED_RAMAL||"").trim();
 const progressive=process.env.PMG_VOIP_PROGRESSIVE_ENABLED==="true";
 const testPhone=pilotPhone(process.env.PMG_VOIP_TEST_PHONE||"");
 const cycle=quotaCycle(process.env.PMG_VOIP_CYCLE_START||"",process.env.PMG_VOIP_CYCLE_END||"",process.env.PMG_VOIP_BASELINE_SECONDS||"");
 const ready=enabled&&!!config&&pilotRamal(ramal)&&!!cycle&&(progressive||!!testPhone);
 return {enabled,ready,config,ramal,progressive,testPhone,cycle};
}
export function fail(status:number,message:string):never {throw new JuliaAccessError(status,message);}
