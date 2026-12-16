const providers=new Set(['pinterest','huaban','baidu','google','zcool']);
const states=new Set(['idle','queued','opening','searching','ready','reference_ready','keyword','login_required','blocked','needs_upload','unconfirmed','error','connection_required']);
const stages=new Set(['finding_entry','entry_missing','input_missing','file_selected','search_requested','waiting_results','results_confirmed','references_confirmed','platform_error','blocked','login_required']);
const commands=new Set(['ping','start','poll','action','stop','image','view']);
const count=n=>Number.isInteger(n)&&n>=0?Math.min(n,1000):0;
// An allowlist deliberately excludes URLs, page text, images, account data and arbitrary errors.
export function safeDiagnostic(body){
  if(!body||typeof body!=='object'||!/^d-[a-z0-9-]{8,60}$/.test(body.clientId||''))throw new Error('诊断标识无效。');
  return {clientId:body.clientId,build:/^\d{8}[a-z]$/.test(body.build||'')?body.build:null,connected:body.connected===true,version:/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(body.version||'')?body.version:null,command:commands.has(body.command)?body.command:null,failed:body.failed===true,
    panes:(Array.isArray(body.panes)?body.panes:[]).filter(p=>p&&providers.has(p.id)).slice(0,4).map(p=>({id:p.id,state:states.has(p.state)?p.state:'error',route:null,stage:stages.has(p.diagnostic?.stage)?p.diagnostic.stage:null,inputCount:count(p.diagnostic?.inputCount),entryClicked:p.diagnostic?.entryClicked===true,confirmClicked:p.diagnostic?.confirmClicked===true,resultCount:count(p.items?.length??p.resultCount),candidateCount:count(p.diagnostic?.candidates),uploadAttempted:p.uploadAttempted===true,resultConfirmed:p.resultConfirmed===true,hasFrame:p.hasFrame===true}))};
}
export function diagnosticStore({limit=16,ttl=15*60*1000,now=Date.now}={}){
  const clients=new Map();
  const prune=()=>{for(const [id,x]of clients)if(now()-x.updatedAt>ttl)clients.delete(id);};
  return {record(body){prune();const item={...safeDiagnostic(body),updatedAt:now()};clients.delete(item.clientId);clients.set(item.clientId,item);while(clients.size>limit)clients.delete(clients.keys().next().value);return {received:true};},list(){prune();return [...clients.values()].reverse();}};
}
