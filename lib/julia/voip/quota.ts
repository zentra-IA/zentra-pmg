// Estimativa local de duração SIP; não é o saldo oficial da operadora.
export const MAX_TALK_SECONDS=295*60;
export function quotaCycle(start:string,end:string,baseline:string,now=Date.now()) {
 const from=Date.parse(start),to=Date.parse(end),extra=Number(baseline);
 if(!start||!end||!baseline.trim()||!Number.isFinite(from)||!Number.isFinite(to)||from>=to||to-from>32*86400000||now<from||now>=to||!Number.isSafeInteger(extra)||extra<0||extra>300*60)return null;
 return {from:new Date(from),to:new Date(to),baseline:extra};
}
export function quotaRemaining(seconds:number,baseline:number){return Math.max(0,MAX_TALK_SECONDS-Math.max(0,Math.ceil(seconds))-baseline);}
