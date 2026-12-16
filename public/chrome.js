(()=>{
  const team=window.MaterialShare?.base==='';
  const siteFetch=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):window.fetch(...args);
  const pending=new Map();
  const diagnostic={build:'20261204c',clientId:'d-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),connected:false,version:null,panes:[]};
  window.MaterialDiagnostics={report(command,result,failed=false){
    if(team||command==='image')return;
    if(command==='ping'){diagnostic.connected=!failed&&result?.connected===true;diagnostic.version=result?.version||null;}
    const pane=p=>({id:p.id,state:p.state,resultCount:p.items?.length||0,diagnostic:p.diagnostic,uploadAttempted:p.uploadAttempted,resultConfirmed:p.resultConfirmed,hasFrame:p.hasFrame});
    if(result?.panes)diagnostic.panes=result.panes.map(pane);
    else if(command==='action'&&result?.id){const at=diagnostic.panes.findIndex(p=>p.id===result.id);if(at>=0)diagnostic.panes[at]=pane(result);}
    if(command==='stop'&&!failed)diagnostic.panes=[];
    void siteFetch('/api/chrome/diagnostics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...diagnostic,command,failed}),signal:AbortSignal.timeout(4000)}).catch(()=>{});
  }};
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin||event.data?.channel!=='material-atlas-reply')return;
    const entry=pending.get(event.data.requestId);if(!entry)return;
    pending.delete(event.data.requestId);clearTimeout(entry.timer);
    if(event.data.error)entry.reject(new Error(event.data.error));else entry.resolve(event.data.result);
  });
  function direct(command,payload={},timeout=45000){
    return new Promise((resolve,reject)=>{
      const requestId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
      const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error(command==='ping'?'当前页面没有收到 Chrome 扩展响应。':'Chrome 尚未响应，请查看原网页后重试。'));},timeout);
      pending.set(requestId,{resolve,reject,timer});
      window.postMessage({channel:'material-atlas-request',requestId,command,payload},location.origin);
    });
  }
  const relayServeAllowed=location.port!=='4277'&&!window.MaterialShare&&location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname);
  const directHost=/^(?:localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
  const directAllowed=team||location.protocol==='http:'&&directHost.test(location.hostname)&&(location.port==='4177'||['4277','4278'].includes(location.port)&&['localhost','127.0.0.1'].includes(location.hostname)||location.port==='4180'&&location.pathname.startsWith('/s/material-atlas/'));
  const relayId='chrome-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  let useRelay=false,pumping=false,unloaded=false;
  async function relay(operation,body){
    const response=await siteFetch('/api/chrome/relay/'+operation,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(operation==='call'?65000:25000)});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'本机 Chrome 暂未连接。');return data;
  }
  async function serve(version){
    if(pumping||!relayServeAllowed)return;pumping=true;
    try{
      await relay('register',{clientId:relayId,version});
      while(!unloaded){
        const batch=await relay('take',{clientId:relayId});
        // Keep taking commands while prior provider requests are still waiting.
        void Promise.allSettled(batch.commands.map(async job=>{
          let result,error;
          try{result=await direct(job.command,job.payload,55000);}catch(e){error=e.message;}
          try{await relay('reply',{clientId:relayId,id:job.id,result,error});}catch{}
          if(result&&['start','poll','stop'].includes(job.command))window.dispatchEvent(new CustomEvent('material-chrome-relay',{detail:{command:job.command,payload:job.payload,result}}));
        }));
      }
    }catch{
      if(!unloaded)setTimeout(()=>{if(!unloaded)void window.MaterialChrome.call('ping',{},2500).catch(()=>{});},3000);
    }finally{pumping=false;}
  }
  window.addEventListener('pagehide',()=>{unloaded=true;});
  window.addEventListener('pageshow',event=>{
    unloaded=false;
    if(event.persisted&&relayServeAllowed)void window.MaterialChrome.call('ping',{},2500).catch(()=>{});
  });
  window.MaterialChrome={
    async call(command,payload={},timeout=45000){
      try{
        let result;
        if(team){result=await direct(command,payload,command==='ping'?Math.min(timeout,900):timeout);}else if(command==='ping'&&!directAllowed){
          const state=await relay('status').catch(()=>null);
          if(!state?.available)throw new Error('主机 Chrome 看板未打开');
          useRelay=true;result={connected:true,version:state.version,browser:'Chrome',bridge:'relay'};
        }else if(command==='ping'){
          try{result=await direct(command,payload,timeout);useRelay=false;if(result?.connected)void serve(result.version);}
          catch(error){const state=await relay('status').catch(()=>null);if(!state?.available)throw error;useRelay=true;result={connected:true,version:state.version,browser:'Chrome',bridge:'relay'};}
        }else result=useRelay?await relay('call',{command,payload}):await direct(command,payload,timeout);
        window.MaterialDiagnostics.report(command,result);return result;
      }catch(error){window.MaterialDiagnostics.report(command,null,true);throw error;}
    },
    async waitForConnection(timeout=24000){
      if(team)return window.MaterialChrome.call('ping',{},1200).then(x=>!!x?.connected,()=>false);
      const end=Date.now()+timeout;
      do{
        const state=await relay('status').catch(()=>null);
        if(state?.available){useRelay=true;return true;}
        await new Promise(resolve=>setTimeout(resolve,800));
      }while(Date.now()<end);
      return false;
    }
  };
})();
