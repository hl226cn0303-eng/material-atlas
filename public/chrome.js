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
  // Only the connector injected into this exact dashboard may own its searches.
  // Do not redirect work to another Chrome profile, window or server session.
  window.MaterialChrome={
    async call(command,payload={},timeout=45000){
      try{
        const result=await direct(command,payload,timeout);
        window.MaterialDiagnostics.report(command,result);return result;
      }catch(error){window.MaterialDiagnostics.report(command,null,true);throw error;}
    },
    async waitForConnection(timeout=24000){
      return window.MaterialChrome.call('ping',{},Math.min(timeout,2500)).then(x=>!!x?.connected,()=>false);
    }
  };
})();
