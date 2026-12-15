export const RETRY_RESULTS = ["NO_ANSWER","BUSY","VOICEMAIL"] as const;
export function retryEligible(c:{status:string;nextCallAt:unknown;result:string|null|undefined}) {
 return c.status==="DONE" && !c.nextCallAt && RETRY_RESULTS.some(r=>r===c.result);
}
export function normalQueueDate(target:boolean,now=new Date()) {
 return target?{OR:[{nextCallAt:null},{nextCallAt:{lte:now}}]}:{nextCallAt:null};
}
export function returnState(value:string|Date,now=Date.now()) {
 return new Date(value).getTime()<=now?"due":"future";
}
