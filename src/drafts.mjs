// An unsigned review is UI intent only; it never reserves or consumes note value.
export const DRAFT_TTL_MS=45*60*1000;
export function reviewDraft(note,request,parent,now=Date.now()){
 return {id:note.id,key:request.key,challenge:request.challenge,scope:request.scope,parent,createdAt:now,expiresAt:now+DRAFT_TTL_MS};
}
export function assertDraft(draft,note,request,parent,now=Date.now()){
 if(!draft||draft.id!==note.id||draft.key!==request.key||draft.challenge!==request.challenge||draft.scope!==request.scope||draft.parent!==parent)throw Error('Payment changed or review cancelled. Review again before signing.');
 if(now<draft.createdAt||now>=draft.expiresAt)throw Error('Unsigned payment expired. Your note remains available. Review again to start a new payment.');
 return true;
}
export function needsRecovery(item,now=Date.now()){
 // Old journals lack timestamps. They must remain recoverable, never become spendable.
 return item.delivery!=='confirmed'&&item.delivery!=='returned'&&Number.isSafeInteger(item.createdAt)&&now>=item.createdAt+DRAFT_TTL_MS;
}
