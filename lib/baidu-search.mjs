// A rejected direct upload can still be submitted through Baidu's official
// browser upload UI. This uses an isolated background context, never the user's
// Chrome profile. Login or verification remains an explicit failure.
export async function searchBaiduWithFallback(buffer,{direct,create,refresh,close,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,timeoutMs=40000}={}){
  let directError;
  try{return await direct(buffer);}catch(error){directError=error;}
  let id;
  try{
    const created=await create(buffer,'',['baidu'],{forceBrowser:true});id=created.id;
    const deadline=now()+timeoutMs;
    while(now()<deadline){
      const run=await refresh(id),pane=run?.panes?.find(p=>p.id==='baidu');
      if(pane?.state==='ready'&&pane.resultConfirmed&&pane.items?.length){
        return {...pane,transport:'direct',mode:'image',hasFrame:false,frame:null,
          message:'后台搜图已返回 '+pane.items.length+' 张相似参考 · 结果显示在当前面板。',
          diagnostic:{stage:'results_confirmed',candidates:pane.items.length,channel:'backend_browser'}};
      }
      if(['blocked','login_required','error'].includes(pane?.state)){
        throw new Error(pane.message||'百度后台搜图尚未完成，请检查原站后重试。');
      }
      await wait(800);
    }
    throw new Error('百度搜图等待超时；参考图与选区已保留，可以重试。');
  }catch(error){
    if(/无法解析 graph\.baidu\.com/.test(directError?.message||''))throw new Error(directError.message+' 后台浏览器也暂未返回结果。');
    throw error;
  }finally{if(id)await close(id).catch(()=>{});}
}
