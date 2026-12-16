(()=>{
  const request=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):fetch(...args);
  const notice=document.createElement('div');notice.id='runtime-notice';notice.hidden=true;notice.setAttribute('role','status');
  notice.style.cssText='position:fixed;top:0;left:0;right:0;z-index:2000;padding:12px 18px;background:#fff3d6;color:#573e0b;border-bottom:1px solid #e4cd97;font:14px/1.6 sans-serif;display:flex;gap:16px;align-items:center;justify-content:center';
  const text=document.createElement('span'),button=document.createElement('button');button.textContent='重新连接';button.type='button';
  notice.append(text,button);document.body.append(notice);
  let failures=0,offline=false,busy=false;
  const hide=()=>{notice.hidden=true;notice.style.display='none';};hide();
  async function check(){
    if(busy)return;busy=true;
    try{
      const r=await request('/api/health',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      const data=await r.json();if(!r.ok||data.service!=='material-atlas')throw new Error('offline');
      failures=0;if(offline){text.textContent='后台已恢复。参考图和选区仍保留，请重新点击刚才的操作。';button.textContent='收起提示';button.onclick=hide;offline=false;}
    }catch{
      if(++failures<2)return;offline=true;notice.hidden=false;notice.style.display='flex';text.textContent='后台连接暂时中断，正在自动检测恢复。参考图和选区已保留。';button.textContent='重新检测';button.onclick=()=>void check();
    }finally{busy=false;}
  }
  window.addEventListener('online',()=>void check());document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
  setInterval(()=>{if(!document.hidden)void check();},10000);void check();
})();
