import {providers,studioURL,providerPage,publicThumbnail,resultState} from './policy.mjs';
import {installNetworkSniffer,chooseSearchFile,confirmSearchFile} from './upload-page.mjs';
import {createSearchTab,focusSearchTab} from './tab-navigation.mjs';

const native=globalThis.MaterialNative;
const runs=new Map(),ownedTabs=new Map();
const STORAGE_KEY='material_atlas_runs_v2';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let hydrated=false;

async function persist(){
  try{
    const activeRuns=[...runs.values()].filter(r=>!r.closed);
    const latestId=activeRuns.at(-1)?.id;
    const serialized=activeRuns.map(r=>({
      id:r.id,owner:r.owner,origin:r.origin,query:r.query,closed:!!r.closed,
      image:r.id===latestId&&typeof r.image==='string'&&r.image.length<=2_500_000?r.image:null,
      panes:r.panes.map(({busy,...rest})=>rest)
    }));
    await chrome.storage?.session?.set({[STORAGE_KEY]:serialized});
  }catch{}
}
async function hydrate(){
  if(hydrated)return;
  hydrated=true;
  try{
    const data=await chrome.storage?.session?.get(STORAGE_KEY);
    for(const r of data?.[STORAGE_KEY]||[]){
      if(r.closed)continue;
      for(const p of r.panes||[]){
        if(['opening','searching'].includes(p.state)){
          p.state=p.submitted?'unconfirmed':'needs_upload';
          p.message=p.submitted?'连接器已恢复，正在检查搜图结果…':'连接器已恢复，可继续上传或重试。';
        }
        if(p.tabId)ownedTabs.set(p.tabId,p);
      }
      runs.set(r.id,r);
    }
  }catch{}
}

async function execute(p,func,args=[]){
  const tab=await chrome.tabs.get(p.tabId);
  if(!providerPage(p.id,tab.url))throw new Error('搜图标签页已离开对应平台，请重试。');
  // Pinterest and Huaban use page-owned React upload controls. Running their
  // upload/inspection functions in the page world lets the native File and
  // input events cross the same realm as the site's listeners.
  const out=await chrome.scripting.executeScript({target:{tabId:p.tabId},world:'MAIN',func,args});
  return out[0]?.result;
}
async function loaded(tabId){
  for(let i=0;i<36;i++){
    const t=await chrome.tabs.get(tabId);
    if(t.status==='complete')return;
    await sleep(400);
  }
}
function publicPane(p){
  return {
    id:p.id,name:p.name,state:p.state,message:p.message,
    url:p.url||p.home,mode:p.mode||'image',transport:'chrome',
    items:p.items||[],products:p.products||[],imageSubmitted:p.state==='ready',
    uploadAttempted:!!p.submitted,resultConfirmed:p.state==='ready',
    hasFrame:false,frame:null,revision:p.revision||0,
    externalLink:p.externalLink||null,diagnostic:p.diagnostic||null
  };
}
function publicRun(r){
  return {
    id:r.id,
    state:r.panes.some(p=>['opening','searching'].includes(p.state))?'running':'settled',
    panes:r.panes.map(publicPane)
  };
}

async function inspect(p){
  const signals=await execute(p,function(id){
    const visible=n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0;};
    const text=document.body?.innerText||'';
    const blocked=/unusual traffic|verify you are human|人机身份验证|验证码|安全验证|完成验证|访问被阻止|405：异常访问/i.test(text)||location.pathname.startsWith('/sorry/');
    const passwordVisible=[...document.querySelectorAll('input[type=password]')].some(visible);
    const nativeOnly=id==='pinterest'||id==='huaban';
    const items=[],seen=new Set();
    for(const s of (nativeOnly?[]:window.__materialSniffedItems||[])){
      if(!s?.image||seen.has(s.image))continue;
      seen.add(s.image);
      items.push({image:s.image,url:s.url||location.href,title:s.title||'参考图片'});
      if(items.length>=28)break;
    }
    for(const n of document.images){
      if(items.length>=28)break;
      const src=n.currentSrc||n.src||n.getAttribute('data-src')||n.getAttribute('data-original')||n.getAttribute('data-lazy-src');
      if(!src||!/^(?:https:|data:image\/(?:jpeg|png|webp);base64,)/.test(src)||seen.has(src))continue;
      if(/logo|avatar|profile|favicon|banner|advert/i.test(src+' '+(n.alt||'')))continue;
      const r=n.getBoundingClientRect();
      if(nativeOnly&&(n.naturalWidth<100||n.naturalHeight<80||!r.width||!r.height))continue;
      if(r.width===0&&n.naturalWidth===0)continue;
      if(r.width>0&&r.height>0&&(r.width/r.height>3.8||r.width<50||r.height<50))continue;
      if(n.naturalWidth>0&&n.naturalHeight>0&&(n.naturalWidth<100||n.naturalHeight<80||n.naturalWidth/n.naturalHeight>3.8))continue;
      if(src.startsWith('https:')&&/^shitu-query/i.test(new URL(src).hostname))continue;
      if(id==='google'&&src.startsWith('https:')&&new URL(src).hostname==='lens.usercontent.google.com'&&new URL(src).pathname==='/image')continue;

      const card=n.closest('article,li,[data-test-id="pin"],[class*="card"],[class*="item"],[class*="pin"]')||n.parentElement;
      const anchor=n.closest('a[href]')||card?.querySelector('a[href*="/pin/"],a[href*="/pins/"],a[href]');
      const url=anchor?.href||location.href;
      if(!/^https:/.test(url))continue;

      if(id==='pinterest'){
        const isPinCdn=src.startsWith('https:')&&/(^|\.)pinimg\.com$/i.test(new URL(src).hostname);
        if(!isPinCdn)continue;
      }
      if(id==='huaban'){
        const isHuabanCdn=src.startsWith('https:')&&/huaban/i.test(new URL(src).hostname);
        if(!isHuabanCdn&&n.naturalWidth===0)continue;
      }
      seen.add(src);
      items.push({image:src,url,title:(n.alt||anchor?.innerText||'参考图片').trim().slice(0,160)||'参考图片'});
    }
    if(!nativeOnly&&!window.__materialLinkGuard){
      window.__materialLinkGuard=true;
      document.addEventListener('click',e=>{
        const a=e.target?.closest?.('a[href]');if(!a)return;
        try{const u=new URL(a.href),h=location.hostname.split('.').slice(-2).join('.');if(u.protocol==='https:'&&u.hostname!==h&&!u.hostname.endsWith('.'+h)){e.preventDefault();e.stopImmediatePropagation();window.__materialExternalLink=u.href;}}catch{}
      },true);
    }
        const products=[],seenProd=new Set();
    if(id==='baidu'){
      const cards=[...document.querySelectorAll('[class*="product"],[class*="goods"],[class*="commodity"],[class*="card"],[class*="item"],a[href]')];
      for(const el of cards){
        if(products.length>=24)break;
        const txt=(el.innerText||'').trim();
        if(!txt||txt.length>260||!/[¥￥]\s*\d/.test(txt))continue;
        const r=el.getBoundingClientRect();
        if(r.width<90||r.width>520||r.height<80||r.height>520)continue;
        const pm=txt.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)/);
        if(!pm)continue;
        const price=Number(pm[1]);
        if(!Number.isFinite(price)||price<=0||price>1000000)continue;
        const lines=txt.split(/\n+/).map(x=>x.trim()).filter(Boolean);
        const titleLine=lines.find(l=>!/^[¥￥]/.test(l)&&l.length>=4&&!/^(?:淘宝|天猫|京东|拼多多|1688|阿里巴巴|苏宁|唯品会|小红书|抖音|得物|考拉|全部|家装建材)$/.test(l))||'';
        if(!titleLine)continue;
        const platLine=lines.find(l=>/^(?:淘宝|天猫|京东|拼多多|1688|阿里巴巴|苏宁|唯品会|小红书|抖音|建材网)/.test(l))||'百度相关商品';
        const imgEl=el.querySelector('img');
        const imgSrc=imgEl?.currentSrc||imgEl?.src||'';
        const linkEl=el.tagName==='A'?el:(el.closest('a[href]')||el.querySelector('a[href]'));
        const href=linkEl?.href&&/^https:/.test(linkEl.href)?linkEl.href:location.href;
        const key=titleLine.slice(0,30)+'|'+price;
        if(seenProd.has(key))continue;
        seenProd.add(key);
        products.push({title:titleLine.slice(0,120),price,priceText:'¥'+price.toFixed(2),platform:platLine.slice(0,30),image:/^https:/.test(imgSrc)?imgSrc:'',url:href});
      }
    }
    const loginModal=[...document.querySelectorAll('[role=dialog],.ant-modal,[data-test-id*=login]')].some(n=>visible(n)&&/登录|Log in|Sign up/i.test(n.innerText));
    const loginText=/登录后(?:即可|可)?(?:使用|上传)|Log in to (?:see|continue)/i.test(text);
    const login=passwordVisible||loginModal||loginText||/^\/(?:login|signin)(?:\/|$)/.test(location.pathname);
    return {url:location.href,blocked,login,items,products,sniffed:(window.__materialSniffedItems||[]).length,externalLink:window.__materialExternalLink||null};
  },[p.id]);
  if(native.only(p.id)){
    const seen=new Set(p.before||[]);
    signals.items=signals.items.filter(item=>{
      if(!native.card(p.id,item)||seen.has(item.image)||seen.has(item.url))return false;
      seen.add(item.url);seen.add(item.image);return true;
    });
  }
  p.url=signals.url;
  p.externalLink=signals.externalLink;
  Object.assign(p,resultState(p,signals));
  p.items=['ready','keyword'].includes(p.state)?signals.items.map((x,i)=>({...x,id:p.id+'-'+i,provider:p.id})):[];p.products=Array.isArray(signals.products)?signals.products:[];
  if(p.diagnostic){
    p.diagnostic.stage=p.state==='ready'?'results_confirmed':['blocked','login_required'].includes(p.state)?p.state:p.diagnostic.stage;
    p.diagnostic.candidates=signals.items.length;
    p.diagnostic.sniffed=signals.sniffed||0;
    p.diagnostic.pagePath=new URL(signals.url).pathname;
  }
  if(p.state==='ready'){p.lastGoodUrl=p.url;p.revision=(p.revision||0)+1;}
  void persist();
}

async function upload(p,r){
  p.mode='image';p.state='searching';p.message='正在寻找图片上传入口…';p.submitted=false;p.items=[];
  p.diagnostic={stage:'finding_entry',inputCount:0,entryClicked:false,confirmClicked:false,candidates:0,channel:'chrome_no_debugger'};
  p.lastGoodUrl=null;p.before=[];p.url=p.home;
  if(!native.only(p.id))await execute(p,installNetworkSniffer,[p.id]).catch(()=>{});
  const {before,...outcome}=await execute(p,chooseSearchFile,[p.id,r.image])||{};
  p.before=before||[];
  p.submitted=!!outcome.submitted;Object.assign(p.diagnostic,outcome);delete p.diagnostic.submitted;
  if(p.submitted&&!native.only(p.id)){
    await sleep(600);
    try{const confirmation=await execute(p,confirmSearchFile,[p.id]);p.diagnostic.confirmClicked=confirmation?.clicked===true;p.diagnostic.stage=confirmation?.stage||'waiting_results';}catch{p.diagnostic.stage='waiting_results';}
  }
  for(let attempt=0;attempt<14&&!r.closed;attempt++){
    try{
      if(!native.only(p.id)&&(attempt===1||attempt===3))await execute(p,installNetworkSniffer,[p.id]).catch(()=>{});
      await inspect(p);
    }catch{
      if(attempt===13)throw new Error('result_inspection_failed');
      await sleep(900);continue;
    }
    if(!p.submitted||!['unconfirmed','needs_upload'].includes(p.state)){
      if(p.state==='ready'&&native.only(p.id)&&p.items.length<8&&attempt<4){
        p.state='searching';p.message='正在加载相似图片…';await sleep(1000);continue;
      }
      break;
    }
    if(attempt<13){p.state='searching';p.message=p.submitted?'图片已提交，正在接收相似图数据…':'正在等待图片上传入口…';await sleep(1300);}
  }
}

async function open(p,r){
  p.busy=true;
  try{
    await loaded(p.tabId);
    await sleep(900);
    if(!r.closed)await upload(p,r);
  }catch{
    p.state='error';
    p.message='Chrome 未能完成此平台的搜图步骤。请点“打开原网页”检查，或点击重试。';
    p.items=[];
    p.diagnostic={...p.diagnostic,stage:'platform_error'};
  }finally{
    p.busy=false;
    void persist();
  }
}

async function closeRun(r){
  r.closed=true;r.image=null;
  for(const p of r.panes){
    ownedTabs.delete(p.tabId);
    if(!p.human)await chrome.tabs.remove(p.tabId).catch(()=>{});
  }
  runs.delete(r.id);
  void persist();
}

async function command(message,sender){
  await hydrate();
  if(!studioURL(sender.url)||!sender.tab?.id)throw new Error('仅允许指定的魔镜页面使用连接器。');
  const body=message.payload||{};
  if(message.command==='ping')return {connected:true,version:chrome.runtime.getManifest().version,browser:'Chrome',mode:'direct_data'};
  if(message.command==='start'){
    if(typeof body.image!=='string'||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image)||body.image.length>11_000_000)throw new Error('局部图片格式无效。');
    for(const r of runs.values())if(r.owner===sender.tab.id)await closeRun(r);
    const requestedIds=Array.isArray(body.providers)&&body.providers.length?body.providers:providers.map(p=>p.id);
    const selected=providers.filter(p=>requestedIds.includes(p.id));
    const r={id:crypto.randomUUID(),owner:sender.tab.id,origin:new URL(sender.url).origin,image:body.image,query:String(body.query||'').slice(0,180),panes:[]};
    runs.set(r.id,r);
    await Promise.all(selected.map(async provider=>{
      const tab=await createSearchTab(chrome,sender,provider.home);
      const p={...provider,tabId:tab.id,state:'opening',message:'正在使用当前 Chrome 打开…',items:[]};
      r.panes.push(p);ownedTabs.set(tab.id,p);
      void open(p,r);
    }));
    void persist();
    return publicRun(r);
  }
  const r=runs.get(body.runId);
  if(!r||r.owner!==sender.tab.id||r.origin!==new URL(sender.url).origin)throw new Error('Chrome 搜图任务已关闭，请重新开始搜图。');
  if(message.command==='stop'){await closeRun(r);return {closed:true};}
  if(message.command==='poll'){
    await Promise.allSettled(r.panes.filter(p=>!p.busy&&!(native.only(p.id)&&p.state==='ready')&&!['opening','searching'].includes(p.state)).map(async p=>{
      p.busy=true;
      try{await inspect(p);}catch{p.state='error';p.message='原站页面暂时无法读取。请在 Chrome 中检查网站是否能正常加载（包括网络与 DNS），然后重试。';p.items=[];}finally{p.busy=false;}
    }));
    return publicRun(r);
  }
  const p=r.panes.find(p=>p.id===body.provider);if(!p)throw new Error('平台不存在。');
  if(message.command==='image'){
    const item=p.items[body.index];
    if(!item||body.expected&&body.expected!==item.image)throw new Error('此图片已更新。');
    if(item.image.startsWith('data:image/'))return {image:item.image,url:item.url,title:item.title};
    if(!publicThumbnail(item.image))throw new Error('此图片无法公开读取，请在原网页保存后手动导入。');
    const response=await fetch(item.image,{credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw new Error('公开缩略图读取失败。');
    const reader=response.body.getReader(),parts=[];let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>5_000_000){await reader.cancel();throw new Error('图片超过 5 MB。');}parts.push(value);}
    const blob=new Blob(parts);
    const bitmap=await createImageBitmap(blob),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height)),canvas=new OffscreenCanvas(Math.ceil(bitmap.width*scale),Math.ceil(bitmap.height*scale));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    const bytes=new Uint8Array(await (await canvas.convertToBlob({type:'image/jpeg',quality:.85})).arrayBuffer());
    let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return {image:'data:image/jpeg;base64,'+btoa(text),url:item.url,title:item.title};
  }
  if(message.command!=='action')throw new Error('不支持的操作。');
  if(body.action?.type==='focus'){
    p.human=true;
    const tab=await focusSearchTab(chrome,sender,p.tabId,p.lastGoodUrl||p.home);
    ownedTabs.delete(p.tabId);p.tabId=tab.id;ownedTabs.set(tab.id,p);
    void persist();
    return publicPane(p);
  }
  if(p.busy)throw new Error('正在更新此分区，请稍候。');
  p.busy=true;
  try{
    const a=body.action||{};
    if(['retry','upload','resume'].includes(a.type)){
      const tab=await chrome.tabs.get(p.tabId).catch(()=>null);
      if(!tab||!providerPage(p.id,tab.url)){
        if(tab)await chrome.tabs.update(p.tabId,{url:p.home});
        else{const t=await createSearchTab(chrome,sender,p.home);ownedTabs.delete(p.tabId);p.tabId=t.id;ownedTabs.set(t.id,p);}
        await loaded(p.tabId);
      }
      if(a.type==='resume'){await inspect(p);if(p.state==='ready')return publicPane(p);}
      if(!native.only(p.id)&&a.type==='retry'&&p.submitted){await inspect(p);if(p.state==='ready')return publicPane(p);}
      if(!r.image)throw new Error('请重新点击“四站同时搜图”提交当前选区。');
      if(native.only(p.id)||a.type==='retry'&&p.submitted){
        Object.assign(p,{state:'searching',submitted:false,items:[],lastGoodUrl:null});
        await chrome.tabs.update(p.tabId,{url:p.home});
        await loaded(p.tabId);
        await sleep(900);
      }
      await upload(p,r);
    }else if(a.type==='keyword'){
      if(native.only(p.id))throw new Error('此平台仅支持用图片搜索。');
      p.mode='keyword';p.submitted=false;
      const q=encodeURIComponent(String(a.query||r.query||'').slice(0,180));
      const url={baidu:'https://image.baidu.com/search/index?tn=baiduimage&word='+q,google:'https://www.google.com/search?udm=2&q='+q}[p.id];
      const tab=await chrome.tabs.get(p.tabId).catch(()=>null);
      if(tab)await chrome.tabs.update(p.tabId,{url});
      else{const t=await createSearchTab(chrome,sender,url);ownedTabs.delete(p.tabId);p.tabId=t.id;ownedTabs.set(t.id,p);}
      await loaded(p.tabId);await inspect(p);
    }else{
      throw new Error('连接器 2.0 已切换为免调试直出模式，请直接点击“打开原网页”或浏览下方画廊。');
    }
    return publicPane(p);
  }finally{p.busy=false;void persist();}
}

chrome.runtime.onMessage.addListener((message,sender,reply)=>{command(message,sender).then(result=>reply({result}),e=>reply({error:e.message}));return true;});
chrome.tabs.onRemoved.addListener(async id=>{await hydrate();const p=ownedTabs.get(id);if(p){p.state='error';p.message='搜图标签页已关闭，请点击重试。';p.items=[];void persist();}});
chrome.tabs.onUpdated.addListener(async(id,change)=>{await hydrate();const p=ownedTabs.get(id);if(p&&change.url&&!providerPage(p.id,change.url)&&p.lastGoodUrl){p.externalLink=change.url.startsWith('https:')?change.url:null;void chrome.tabs.update(id,{url:p.lastGoodUrl});}});
chrome.action.onClicked.addListener(()=>chrome.tabs.create({url:'https://106-55-7-68.sslip.io/'}));
