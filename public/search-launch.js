(()=>{
  const $=s=>document.querySelector(s),params=new URLSearchParams(location.search);
  const provider=params.get('provider'),run=params.get('run'),names={pinterest:'Pinterest',huaban:'花瓣',baidu:'百度识图',google:'Google Lens'};
  const base=location.pathname.replace(/\/search-launch\.html$/,''),url=p=>base+p;
  const api=async(p,body)=>{const r=await fetch(url(p),{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});const data=await r.json();if(!r.ok)throw new Error(data.error||'无法读取搜图任务');return data;};
  const valid=value=>{try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return false;if(MaterialNative.only(provider))return MaterialNative.result(provider,value);if(provider==='baidu')return u.hostname==='graph.baidu.com'&&u.pathname==='/s';if(provider==='google')return /(^|\.)google\.(com|com\.au|co\.uk|co\.jp|com\.hk|com\.tw|com\.sg|de|fr|ca)$/i.test(u.hostname)&&u.pathname==='/search'&&(['vsrid','lns_surface'].some(k=>u.searchParams.has(k))||u.searchParams.get('udm')==='26'||(u.searchParams.get('tbs')||'').startsWith('sbi:'));}catch{}return false;};
  if(!names[provider]){$('#status').textContent='搜图平台无效，请返回看板重试。';return;}
  $('#heading').textContent=names[provider]+' · 正在以图搜图';
  if(params.has('failed')){$('#status').textContent='搜图任务未能启动，请返回看板查看具体错误后重试。';return;}
  if(!run)return;
  let stopped=false;
  $('#query-image').src=url('/api/search/runs/'+encodeURIComponent(run)+'/query.jpg');$('#query-image').onload=()=>$('#preview').hidden=false;
  $('#save').href=$('#query-image').src;$('#save').hidden=false;
  $('#origin').href={pinterest:'https://www.pinterest.com/',google:'https://www.google.com/imghp',huaban:'https://huaban.com/',baidu:'https://graph.baidu.com/'}[provider];
  $('#origin').hidden=false;
  $('#retry').onclick=async()=>{try{stopped=false;$('#retry').hidden=true;await api('/api/search/runs/'+encodeURIComponent(run)+'/'+provider+'/retry',{});void poll();}catch(e){$('#status').textContent=e.message;$('#retry').hidden=false;}};
  async function poll(){
    try{
      const data=await api('/api/search/runs/'+encodeURIComponent(run)),p=data.panes?.find(p=>p.id===provider);
      if(!p)throw new Error('这项搜图任务已关闭，请返回看板重新搜索。');
      $('#status').textContent=p.message;
      if(p.state==='ready'&&p.mode==='image'&&p.resultConfirmed&&p.imageSubmitted&&p.uploadAttempted&&p.items?.length&&valid(p.url)){$('#heading').textContent='已找到'+names[provider]+'的图片搜索结果';$('#result').href=p.url;$('#result').hidden=false;location.replace(p.url);return;}
      if(data.state!=='running'&&!p.resultConfirmed){$('#heading').textContent=names[provider]+' · '+(['blocked','login_required'].includes(p.state)?'需要本人登录或验证':'图片尚未完成上传');$('#retry').hidden=false;stopped=true;return;}
      if(!stopped)setTimeout(poll,2000);
    }catch(e){$('#status').textContent=e.message;$('#retry').hidden=false;}
  }
  void poll();
})();
