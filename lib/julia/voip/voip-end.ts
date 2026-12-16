// Classification of final SIP events only; a SIP acceptance is not proof of human answer.
export function explicitVoicemailSignal(value:unknown){return /^(?:voice[ -]?mail(?: detected)?|answering machine(?: detected)?|caixa postal(?: detectada)?)$/i.test(String(value||"").trim());}
type End={accepted:boolean;code?:number;cause:string;reason?:string;cancel:"timeout"|"operator"|"voicemail"|"provider-voicemail"|null};
export function classifyVoipEnd(e:End):{result:string;pause:boolean}{
 const text=(e.cause+" "+(e.reason||"")).trim();
 const systemic=[401,403,407,488,500,502,503,504].includes(e.code||0)||/authenticat|connection error|webrtc error|service unavailable|internal server error|registration|rtp timeout|network error/i.test(text);
 if(systemic)return {result:"VOIP_REVIEW",pause:true};
 if(e.cancel==="voicemail"||e.cancel==="provider-voicemail"||explicitVoicemailSignal(e.cause)||explicitVoicemailSignal(e.reason))return {result:"VOICEMAIL",pause:false};
 if(e.accepted)return {result:"wrap",pause:false};
 if(e.cancel==="timeout")return {result:"NO_ANSWER",pause:false};
 if(e.cancel==="operator")return {result:"VOIP_REVIEW",pause:false};

 if(e.code===486||e.code===600||/\bbusy\b/i.test(text))return {result:"BUSY",pause:false};
 if([404,484,604].includes(e.code||0))return {result:"INVALID_NUMBER",pause:false};
 if([408,480,487,603].includes(e.code||0)||/no answer|no user responding|cancel(?:l?ed)|declined|rejected/i.test(text)&&e.code!==403)return {result:"NO_ANSWER",pause:false};
 return {result:"VOIP_REVIEW",pause:true};
}

// Only a remote final negative INVITE response proves the unanswered attempt
// was rejected. A local failure, missing response or accepted call is not proof.
// Authorization, billing and rate-limit responses must not be worked around.
type FinalFailure={accepted:boolean;originator?:string;code?:number;cause?:string;reason?:string};
export function isFinalVoipFailure(e:FinalFailure):boolean {
 return !e.accepted && e.originator==="remote" && typeof e.code==="number" && Number.isInteger(e.code) && e.code>=400 && e.code<=699;
}
export function autoAdvanceVoipFailure(e:FinalFailure):boolean {
 return isFinalVoipFailure(e) && ![401,402,403,407,429].includes(e.code!) && !/authenticat|forbidden|payment required|rate limit|too many requests|quota|blocked by policy/i.test((e.cause||"")+" "+(e.reason||""));
}
export function voipFailureDelay(consecutive:number):number {
 return Math.min(60000,3000*Math.pow(2,Math.max(0,Math.min(5,consecutive-1))));
}

// Local settling margin, not a provider-advertised rate limit or proof of BYE acknowledgement.
export const VOIP_SETTLE_MS=5000;
export function voipSettleRemaining(endedAt:number,now:number):number {
 return endedAt>0?Math.max(0,VOIP_SETTLE_MS-(now-endedAt)):0;
}
// Keep only selected diagnostic fields; never dump the SIP message or auth headers.
export function voipRefusalDetail(e:FinalFailure & {callId?:string;retryAfter?:string;at:string}):string {
 const clean=(v:unknown)=>String(v??"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,160).trim();
 return [`SIP ${e.code??"?"}`,clean(e.cause),clean(e.reason),`horário ${clean(e.at)}`,clean(e.callId)?`Call-ID ${clean(e.callId)}`:"",clean(e.retryAfter)?`Retry-After ${clean(e.retryAfter)}`:""].filter(Boolean).join(" · ");
}
