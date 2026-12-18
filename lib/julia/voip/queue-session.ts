// A selected scope is never silently widened: the operator explicitly authorizes
// continuing the full campaign. The server still checks eligibility on every call.
export type VoipQueueScope={targetContactId?:string;segment?:string|null;contactIds?:string[]};
export function hasSelectedQueue(scope:VoipQueueScope){
 return !!scope.targetContactId||scope.segment!==undefined||!!scope.contactIds?.length;
}
export function queueMode(scope:VoipQueueScope){
 return scope.targetContactId?"Ligação individual":scope.contactIds?.length?"Contatos selecionados":scope.segment!==undefined?"Segmento selecionado":"Campanha completa";
}
export function continueQueue(scope:VoipQueueScope,progressive:boolean){
 return progressive&&hasSelectedQueue(scope)?{}:null;
}
export type QueueDiagnostic={candidates:number;invalid:number;pilotRestricted:number;scheduledElsewhere:number;blocked:number;sourceUnavailable:number};
export function emptyQueueDiagnostic(candidates:number):QueueDiagnostic{
 return {candidates,invalid:0,pilotRestricted:0,scheduledElsewhere:0,blocked:0,sourceUnavailable:0};
}
