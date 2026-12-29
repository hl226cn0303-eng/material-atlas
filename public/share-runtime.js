(()=>{
  const base=document.querySelector('meta[name="material-share-base"]')?.content||'';
  const url=value=>typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&(!base||!(value===base||value.startsWith(base+'/')))?base+value:value;
  const operations=new Map([['/api/search/runs','search'],['/api/search/direct/baidu','baidu'],['/api/image-edits','edit']]);
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function reliable(path,opts={}){
    for(let attempt=0;;attempt++){
      try{
        const r=await fetch(url(path),opts);
        if(attempt>=2||![429,502,503,504].includes(r.status))return r;
      }catch(e){if(opts.signal?.aborted||attempt>=2)throw e;}
      await delay(1500*(attempt+1));
    }
  }
  async function send(input,options={}){
    const op=operations.get(input);
    if(!op||options.method!=='POST'||typeof options.body!=='string'){
      if((options.method||'GET')==='GET'&&typeof input==='string'&&/^\/api\/(status|image-edits|search|cases)/.test(input))return reliable(input,options);
      return fetch(url(input),options);
    }
    const bytes=new TextEncoder().encode(options.body),size=49152,count=Math.ceil(bytes.length/size);
    if(!crypto.randomUUID||!count)return fetch(url(input),options);
    const path='/api/transfer/'+op+'/'+crypto.randomUUID()+'/'+count+'/';
    const signal=AbortSignal.timeout(240000);
    let next=0,done=0;
    const worker=async()=>{
      while(next<count){
        const i=next++;
        const r=await reliable(path+i,{method:'POST',body:bytes.slice(i*size,(i+1)*size),signal});
        if(!r.ok)throw Error(r.status===429?'上传队列繁忙，请稍后再试。':'图片上传中断（HTTP '+r.status+'），请重新提交。');
        done++;
        if(op==='edit'){
          const label=document.querySelector('#edit-status');
          if(label)label.textContent='正在上传改图素材 '+Math.round(done/count*100)+'%';
        }
      }
    };
    await Promise.all(Array.from({length:Math.min(3,count)},worker));
    for(;;){
      const r=await reliable(path+'result',{signal,cache:'no-store'});
      if(r.status!==202&& !r.ok)return r;
      const data=await r.json();
      if(data.finished)return new Response(JSON.stringify(data.data),{status:r.status,headers:{'content-type':'application/json'}});
      await delay(2500);
    }
  }
  window.MaterialShare={base,url,fetch:send,home:()=>location.origin+base+'/'};
})();
