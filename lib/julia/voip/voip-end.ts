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
