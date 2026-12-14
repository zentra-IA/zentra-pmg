"use client";
import {useEffect,useState} from "react";
import {voipFetch} from "./VoipGlobal";
export async function checkVoipImport(){const d=await voipFetch("?view=config");if(!d.enabled)throw Error("VoIP desativado. Habilite o módulo antes de importar.");}
export default function VoipSourceButton({disabled,onClick,label}:{disabled:boolean;onClick:()=>void;label:string}){
 const [allowed,setAllowed]=useState(false);
 useEffect(()=>{let live=true;const check=async()=>{try{await checkVoipImport();if(live)setAllowed(true);}catch{if(live)setAllowed(false);}};void check();window.addEventListener("focus",check);return()=>{live=false;window.removeEventListener("focus",check);};},[]);
 if(!allowed)return null;
 return <button type="button" disabled={disabled} onClick={onClick} className="rounded-xl bg-indigo-700 text-white font-semibold px-4 py-3 disabled:opacity-40">{label}</button>;
}
