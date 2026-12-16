import {randomUUID} from 'node:crypto';

const commands=new Set(['start','poll','action','stop','image']);
const providers=new Set(['pinterest','huaban','baidu','google']);
const actions=new Set(['focus','retry','upload','resume','keyword','scroll','click']);
const idPattern=/^[a-zA-Z0-9-]{8,80}$/;

// A local dashboard can use an already-connected Chrome dashboard as its
// search bridge. No cookies, credentials, browser history or login forms are
// read. The public sharing gateway must never expose these loopback routes.
export function localRelayRequest(req,port=4177){
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress))return false;
  if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers?.host))return false;
  if(req.headers['sec-fetch-site']==='cross-site')return false;
  const origin=req.headers.origin;
  return origin?origin==='http://'+req.headers.host:req.method==='GET';
}
export function sharedRelayCallerRequest(req){
  if(req.headers['sec-fetch-site']==='cross-site')return false;
  const origin=req.headers.origin;
  if(origin){
    try{
      const oh=new URL(origin).host;
      const fh=String(req.headers['x-forwarded-host']||'').split(',')[0].trim();
      if(oh!==req.headers.host&&oh!==fh)return false;
    }catch{return false;}
  }
  return true;
}

function validateCall(command,payload){
  if(!commands.has(command)||!payload||typeof payload!=='object')throw new Error('不支持的 Chrome 搜图操作。');
  if(command==='start'){
    if(typeof payload.image!=='string'||payload.image.length>11_000_000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(payload.image))throw new Error('选区图片无效。');
    const out={image:payload.image,query:String(payload.query||'').slice(0,180)};
    if(Array.isArray(payload.providers)){
      const filtered=[...new Set(payload.providers.filter(p=>providers.has(p)))];
      if(filtered.length)out.providers=filtered;
    }
    return out;
  }
  if(!idPattern.test(payload.runId||''))throw new Error('搜图任务标识无效。');
  const value={runId:payload.runId};
  if(command==='poll'||command==='stop')return value;
  if(!providers.has(payload.provider))throw new Error('搜图平台无效。');
  value.provider=payload.provider;
  if(command==='image'){
    if(!Number.isInteger(payload.index)||payload.index<0||payload.index>31)throw new Error('图片序号无效。');
    return {...value,index:payload.index};
  }
  if(!actions.has(payload.action?.type))throw new Error('不支持的搜图动作。');
  const out={type:payload.action.type,...Object.fromEntries(['x','y','delta'].filter(k=>Number.isFinite(payload.action[k])).map(k=>[k,payload.action[k]]))};
  if(typeof payload.action.query==='string'&&payload.action.query.trim())out.query=payload.action.query.trim().slice(0,180);
  return {...value,action:out};
}

export function chromeRelay({now=Date.now,aliveMs=45000,waitMs=20000,commandMs=60000}={}){
  const clients=new Map(),pending=new Map(),owners=new Map();
  function prune(){
    for(const [id,c]of clients)if(now()-c.seen>aliveMs){
      if(c.wake)c.wake([]);
      clients.delete(id);
      for(const job of [...pending.values()])if(job.clientId===id)settle(job,new Error('本机 Chrome 已断开，请重新连接后搜图。'));
      for(const [run,owner]of owners)if(owner===id)owners.delete(run);
    }
  }
  function freshestClient(){
    prune();
    let best=null;
    for(const c of clients.values()){
      if(!best||c.seen>=best.seen)best=c;
    }
    return best;
  }
  function settle(job,error,result){
    if(!pending.delete(job.id))return;
    clearTimeout(job.timer);
    if(error)job.reject(error);else job.resolve(result);
    job.payload=null;
  }
  function client(id){prune();const c=clients.get(id);if(!c)throw new Error('Chrome 连接已过期，请刷新 Chrome 看板。');return c;}
  function drain(c){const batch=c.queue.splice(0);return batch.filter(id=>pending.has(id)).map(id=>{const p=pending.get(id);return {id:p.id,command:p.command,payload:p.payload};});}
  return {
    register({clientId,version}={}){
      prune();
      if(!idPattern.test(clientId||'')||!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(version||''))throw new Error('Chrome 连接信息无效。');
      if(!clients.has(clientId)&&clients.size>=6)throw new Error('已连接多个 Chrome 看板，请关闭多余页面。');
      const c=clients.get(clientId)||{id:clientId,queue:[]};Object.assign(c,{version,seen:now()});clients.set(clientId,c);
      return {registered:true};
    },
    status(){const c=freshestClient();return {available:!!c,version:c?.version||null};},
    async take({clientId}={}){
      const c=client(clientId);c.seen=now();
      const batch=drain(c);if(batch.length)return {commands:batch};
      if(c.wake)c.wake([]);
      const jobs=await new Promise(resolve=>{
        const finish=value=>{clearTimeout(timer);if(c.wake===finish)c.wake=null;resolve(value);};
        const timer=setTimeout(()=>finish([]),waitMs);c.wake=finish;
      });
      c.seen=now();return {commands:jobs};
    },
    async call({command,payload}={}){
      prune();const value=validateCall(command,payload);
      const c=command==='start'?freshestClient():clients.get(owners.get(value.runId));
      if(!c)throw new Error(command==='start'?'尚未连接已登录的 Chrome，请先打开 Chrome 看板。':'此搜图任务的 Chrome 已断开，请重新搜图。');
      // Reserve four slots for progress and controls when galleries request thumbnails.
      if(pending.size>=(command==='image'?20:24))throw new Error('Chrome 正在处理其他搜图操作，请稍候。');
      const result=await new Promise((resolve,reject)=>{
        const job={id:randomUUID(),clientId:c.id,command,payload:value,resolve,reject};
        job.timer=setTimeout(()=>settle(job,new Error('Chrome 搜图操作等待超时，请检查原网页后重试。')),commandMs);
        pending.set(job.id,job);c.queue.push(job.id);
        if(c.wake)c.wake(drain(c));
      });
      if(command==='start'){
        if(!idPattern.test(result?.id||''))throw new Error('Chrome 未返回有效的搜图任务。');
        owners.set(result.id,c.id);
      }
      if(command==='stop')owners.delete(value.runId);
      return result;
    },
    reply({clientId,id,result,error}={}){
      const c=client(clientId),job=pending.get(id);c.seen=now();
      if(!job)return {received:false};
      if(job.clientId!==clientId)throw new Error('搜图回传不属于此 Chrome 页面。');
      settle(job,error?new Error('Chrome：'+String(error).slice(0,240)):null,result);
      return {received:true};
    },
    close(){for(const c of clients.values())c.wake?.([]);clients.clear();owners.clear();for(const job of [...pending.values()])settle(job,new Error('Chrome 搜图服务已关闭。'));}
  };
}
