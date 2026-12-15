"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {createContext,useContext,useEffect,useRef,useState,useCallback,type ReactNode} from "react";
import VoipProgressive from "./VoipProgressive";
type Gate={enabled:boolean;ready:boolean;progressive:boolean;owner:string;ramal:string;config:{wss:string;domain:string;format:string}|null};
type Panel={gate:Gate;id:string;name:string;targetContactId?:string;segment?:string|null,contactIds?:string[]};
const Ctx=createContext<{open:(id:string,name:string,target?:string,segment?:string|null,contactIds?:string[])=>Promise<void>;busy:boolean;panelOpen:boolean;restore:()=>void}>({open:async()=>{},busy:false,panelOpen:false,restore:()=>{}});
export const usePmgVoip=()=>useContext(Ctx);
export async function voipFetch(path="",body?:object){
 const r=await fetch("/api/crm/julia-voip"+path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"}:{cache:"no-store"});
 const d=await r.json();if(!r.ok||!d.success)throw Error(d.error||"VoIP indisponível.");return d;
}
// A identidade autorizada vem da API existente da Júlia, não do nome em localStorage.
export function VoipHeaderButton(){
 const pathname=usePathname();
 const {panelOpen,restore}=usePmgVoip();
 const [allowed,setAllowed]=useState(false);
 useEffect(()=>{
  let alive=true,serial=0;
  const check=async()=>{
   const token=++serial;
   try{
    const r=await fetch("/api/crm/ai-dialer/session",{cache:"no-store"});
    const d=await r.json();
    if(alive&&token===serial)setAllowed(r.ok&&d.success===true);
   }catch{if(alive&&token===serial)setAllowed(false);}
  };
  void check();
  window.addEventListener("focus",check);
  return()=>{alive=false;window.removeEventListener("focus",check);};
 },[pathname]);
 if(!allowed)return null;
 const style={background:"#4338ca",color:"white"};
 return panelOpen
  ? <button type="button" className="pmg-btn" style={style} title="Restaurar discador VoIP" onClick={restore}>☎ VoIP</button>
  : <Link className="pmg-btn" style={style} title="Abrir discador VoIP da Júlia" href="/crm/dashboard/dialer/julia/voip">☎ VoIP</Link>;
}
export function VoipEntry(){
 const [visible,setVisible]=useState(false);
 useEffect(()=>{let live=true;voipFetch("?view=config").then(d=>{if(live){setVisible(d.enabled===true);if(d.enabled)window.dispatchEvent(new Event("pmg:voip-access"));}}).catch(()=>{});return()=>{live=false;};},[]);
 if(!visible)return null;
 return <Link href="/crm/dashboard/dialer/julia/voip" style={{display:"inline-block",padding:"12px 18px",borderRadius:12,background:"#4338ca",color:"white",fontWeight:800,margin:"12px 0",textDecoration:"none"}}>☎ Ligação humana · Nvoip</Link>;
}
export default function PmgVoipProvider({children}:{children:ReactNode}){
 const pathname=usePathname();
 const inDesk=pathname==="/crm/dashboard/dialer/julia/voip";
 const [panel,setPanel]=useState<Panel|null>(null),[min,setMin]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false),generation=useRef(0);
 const [watch,setWatch]=useState(true),[due,setDue]=useState<Array<{id:string;name:string;phone:string;nextCallAt:string;campaignId:string;campaign:{name:string}}>>([]);
 const [dueReady,setDueReady]=useState(false),[dueError,setDueError]=useState(false);
 const noticed=useRef(new Set<string>()),prepared=useRef(new Set<string>());
 useEffect(()=>{setWatch(true);},[pathname]);
 useEffect(()=>{const on=()=>setWatch(true),off=()=>{setWatch(false);setDue([]);setDueReady(false);noticed.current.clear();prepared.current.clear();};window.addEventListener("pmg:voip-access",on);window.addEventListener("pmg:julia-lock",off);return()=>{window.removeEventListener("pmg:voip-access",on);window.removeEventListener("pmg:julia-lock",off);};},[]);
 useEffect(()=>{if(!watch)return;let live=true,polling=false;const poll=async()=>{if(polling)return;polling=true;try{const response=await fetch("/api/crm/julia-voip?view=due",{cache:"no-store"});if(response.status===401||response.status===403){if(live){setDue([]);setDueReady(false);setWatch(false);noticed.current.clear();prepared.current.clear();}return;}const d=await response.json();if(!response.ok||!d.success)throw Error("Agenda indisponível");if(live){const rows=d.enabled?d.due||[]:[];setDue(rows);setDueReady(!!d.ready&&!!d.progressive);setDueError(false);const keys=new Set<string>(rows.map((r:{id:string;nextCallAt:string})=>r.id+":"+r.nextCallAt));for(const r of rows){const key=r.id+":"+r.nextCallAt;if(!noticed.current.has(key)){window.dispatchEvent(new Event("pmg:voip-return-due"));if(typeof Notification!=="undefined"&&Notification.permission==="granted"){try{new Notification("Retorno VoIP agendado",{body:`${r.name} · ${r.campaign.name}. Abra a agenda para autorizar.` ,tag:key});}catch{}}}}noticed.current=keys;}}catch{if(live){setDueReady(false);setDueError(true);}}finally{polling=false;}};void poll();const t=setInterval(poll,10000);window.addEventListener("focus",poll);window.addEventListener("pmg:voip-updated",poll);return()=>{live=false;clearInterval(t);window.removeEventListener("focus",poll);window.removeEventListener("pmg:voip-updated",poll);};},[watch]);
 const close=useCallback(()=>{generation.current++;lock.current=false;setBusy(false);setPanel(null);setMin(false);},[]);
 const open=useCallback(async(id:string,name:string,targetContactId?:string,segment?:string|null,contactIds?:string[])=>{
  if(lock.current)return;lock.current=true;setBusy(true);setError("");const token=++generation.current;
  try{const gate:Gate=await voipFetch("?view=config");if(!gate.ready||!gate.config)throw Error("Configure o ramal e habilite o piloto Nvoip.");
   if(!gate.progressive&&!targetContactId)throw Error("Piloto: selecione uma ligação individual.");
   if(token===generation.current){setPanel({gate,id,name,targetContactId,segment,contactIds});setMin(false);}
  }catch(e){if(token===generation.current){setError(e instanceof Error?e.message:"Não foi possível abrir o painel.");lock.current=false;}}
  finally{if(token===generation.current)setBusy(false);}
 },[]);
 useEffect(()=>{if(!watch||!dueReady||dueError||panel||busy||lock.current||!due.length)return;const r=due[0];const key=r.id+":"+r.nextCallAt;if(prepared.current.has(key))return;prepared.current.add(key);void open(r.campaignId,r.campaign.name,r.id);},[watch,dueReady,dueError,panel,busy,due,open]);
 useEffect(()=>{const end=()=>close();window.addEventListener("pmg:julia-lock",end);window.addEventListener("pagehide",end);return()=>{generation.current++;window.removeEventListener("pmg:julia-lock",end);window.removeEventListener("pagehide",end);};},[close]);
 useEffect(()=>{if(!panel)return;let alive=true,checking=false;const check=async()=>{if(checking)return;checking=true;try{const g:Gate=await voipFetch("?view=config");if(alive&&(!g.ready||g.owner!==panel.gate.owner||g.ramal!==panel.gate.ramal||JSON.stringify(g.config)!==JSON.stringify(panel.gate.config)||g.progressive!==panel.gate.progressive))throw Error("A autorização foi alterada.");}catch{if(alive){close();setError("Sessão ou autorização perdida. Confira a Nvoip e revise eventual tentativa pendente.");}}finally{checking=false;}};const t=setInterval(check,15000);return()=>{alive=false;clearInterval(t);};},[panel,close]);
 return <Ctx.Provider value={{open,busy:busy||!!panel,panelOpen:!!panel,restore:()=>setMin(false)}}>{children}
 {watch&&due.length>0&&<aside role="alert" className="fixed bottom-5 left-4 z-[1550] max-w-[min(360px,calc(100vw-32px))] rounded-2xl border border-amber-400 bg-amber-50 p-4 text-amber-950 shadow-xl space-y-2"><strong>⏰ {due.length}{due.length===50?"+":""} retorno(s) aguardando</strong><p>{due[0].name} · {due[0].campaign.name}</p><p className="text-xs">{new Date(due[0].nextCallAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}{dueError?" · última consulta desatualizada":""}</p><div className="flex flex-wrap gap-2"><button className="rounded-lg bg-indigo-700 px-3 py-2 text-white font-semibold disabled:opacity-40" disabled={!!panel||busy||!dueReady||dueError} onClick={()=>void open(due[0].campaignId,due[0].campaign.name,due[0].id)}>Preparar ligação</button><Link className="underline p-2" href="/crm/dashboard/dialer/julia/voip?tab=returns" onClick={()=>window.dispatchEvent(new Event("pmg:voip-returns"))}>Ver agenda</Link></div>{panel&&<p className="text-xs">Se estiver na fila comum, conclua a tentativa e feche a mesa para preparar o retorno. Se a mesa for deste retorno, autorize nela.</p>}</aside>}
 {error&&<div role="alert" style={{position:"fixed",right:16,bottom:90,zIndex:1500,maxWidth:380,background:"white",padding:16,border:"1px solid #f59e0b",borderRadius:12}}>{error}<button className="ml-3 underline" onClick={()=>setError("")}>Fechar</button></div>}
 {panel&&panel.gate.config&&<aside aria-label="Discador flutuante PMG" style={{position:"fixed",right:16,bottom:90,zIndex:1500,width:min?"min(360px,calc(100vw - 32px))":inDesk?"min(1060px,calc(100vw - 32px))":"min(480px,calc(100vw - 32px))",maxHeight:"calc(100dvh - 120px)",overflowY:"auto",background:"white",color:"#172033",borderRadius:20,boxShadow:"0 15px 50px #0004",border:"1px solid #ddd"}}>
  <header className="sticky top-0 z-10 flex gap-2 items-center bg-indigo-800 text-white p-4"><strong className="flex-1">Mesa de ligações · VoIP</strong><button aria-label={min?"Expandir mesa":"Minimizar mesa"} onClick={()=>setMin(x=>!x)} className="rounded border px-3 py-2">{min?"+":"−"}</button><button className="rounded border px-3 py-2" onClick={()=>{if(window.confirm("Desconectar o ramal? Se houver chamada, confirme o encerramento na Nvoip e revise a tentativa antes de continuar."))close();}}>Fechar</button></header>
  <div className="p-3"><VoipProgressive config={panel.gate.config} ramal={panel.gate.ramal} campaignId={panel.id} name={panel.name} minimized={min} wide={inDesk&&!min} targetContactId={panel.targetContactId} segment={panel.segment} contactIds={panel.contactIds}/></div>
 </aside>}
 </Ctx.Provider>;
}
