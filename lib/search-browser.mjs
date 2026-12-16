import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {GOOGLE_HOST_PATTERN,PINTEREST_HOST_PATTERN,imageResultLocation,nativeCard} from './search-evidence.mjs';
import {externalSearchLink} from './search-navigation.mjs';
import {searchBaiduDirect} from './search-direct.mjs';

// Each run owns anonymous, ephemeral contexts. Browser cookies/credentials are never exported.
export const PROVIDERS=[
  {id:'pinterest',name:'Pinterest',home:'https://www.pinterest.com/',host:PINTEREST_HOST_PATTERN},
  {id:'huaban',name:'花瓣',home:'https://huaban.com/',host:/(^|\.)huaban\.com$/},
  {id:'baidu',name:'百度识图',home:'https://graph.baidu.com/pcpage/index?tpl=pc',host:/(^|\.)baidu\.com$/},
  {id:'google',name:'Google Lens',home:'https://www.google.com/imghp?hl=zh-CN',host:GOOGLE_HOST_PATTERN}
];
const nativeOnly=id=>id==='pinterest'||id==='huaban';
const runs=new Map(),connectedContexts=new Map();let browserPromise;
const profileRoot=path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))),'data','browser-profiles');
export const browserState={state:'idle',message:'四站搜图浏览器尚未启动'};
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
export function providerUrl(id,query=''){
  const q=encodeURIComponent(query);
  return {baidu:'https://image.baidu.com/search/index?tn=baiduimage&word='+q,google:'https://www.google.com/search?udm=2&q='+q}[id];
}
function allowedPage(id,value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&PROVIDERS.find(p=>p.id===id)?.host.test(u.hostname);}catch{return false;}}
async function getBrowser(){
  if(!browserPromise)browserPromise=(async()=>{
    const candidates=['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome'];
    let executablePath;for(const p of candidates)try{await fs.access(p);executablePath=p;break;}catch{}
    if(!executablePath)throw new Error('未找到 Microsoft Edge 或 Chrome，请安装浏览器后重试。');
    const b=await chromium.launch({headless:true,executablePath});browserState.state='ready';browserState.message='四站搜图浏览器已就绪';b.on('disconnected',()=>{browserPromise=null;browserState.state='idle';});return b;
  })().catch(e=>{browserPromise=null;browserState.state='error';browserState.message=e.message;throw e;});
  return browserPromise;
}
function publicPane(p){const imageSubmitted=!!p.imageSubmitted&&(!!p.resultConfirmed||p.state==='blocked');return {id:p.id,name:p.name,state:p.state,transport:p.transport||'service',message:p.message,imageSubmitted,resultConfirmed:!!p.resultConfirmed,externalLink:p.externalLink||null,uploadAttempted:!!p.imageSubmitted,mode:p.searchMode==='keyword'?'keyword':imageSubmitted?'image':'pending',url:p.url||p.home,query:p.query,items:p.items||[],products:p.products||[],updatedAt:p.updatedAt||null,hasFrame:!!p.frame&&['ready','keyword'].includes(p.state),revision:p.revision||0};}
export function getRun(id){const r=runs.get(id);if(!r)return null;r.lastAccess=Date.now();return {id:r.id,createdAt:r.createdAt,state:r.state,panes:r.panes.map(publicPane)};}
export function queryImage(id){const r=runs.get(id);if(!r||r.closed)return null;r.lastAccess=Date.now();return r.buffer;}
export async function refreshRun(id){
  const r=runs.get(id);if(!r||r.closed)return null;
  if(!r.refreshing)r.refreshing=Promise.allSettled(r.panes.filter(p=>!p.opening&&!p.busy&&p.page&&!p.page.isClosed()&&(p.authorizing||['unconfirmed','login_required','blocked','needs_upload'].includes(p.state))).map(async p=>{p.busy=true;try{await readStatus(p);}finally{p.busy=false;}})).finally(()=>{r.refreshing=null;});
  await r.refreshing;return getRun(id);
}

function getPane(id,provider){return runs.get(id)?.panes.find(x=>x.id===provider);}
function friendlyNetwork(error){const t=String(error?.message||error);if(/ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED/.test(t))return '当前网络连接被重置，可重试或在原网站继续。';if(/ERR_NAME_NOT_RESOLVED/.test(t))return '当前网络无法解析此平台的域名，尚未上传图片。';if(/ERR_NETWORK|ERR_PROXY|ERR_TUNNEL/.test(t))return '当前网络无法连接此平台，可重试或在原网站继续。';if(/Timeout|timeout/.test(t))return '平台响应超时，可刷新这一分区。';return '此平台暂时无法完成搜图，请打开原网站继续。';}

function extractSniffedJson(provider,urlStr,json,target){
  if(!json||typeof json!=='object')return;
  const safeHttps=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}};
  const seen=new Set(target.map(x=>x.image));
  const add=(image,url,title)=>{
    const img=safeHttps(image),link=safeHttps(url)||img;
    if(!img||!link||seen.has(img)||/logo|avatar|profile|favicon/i.test(img))return;
    if(provider==='zcool'&&!/^\/(?:work|community)\//.test(new URL(link).pathname))return;
    seen.add(img);
    target.push({image:img,url:link,title:String(title||'参考图片').replace(/<[^>]+>/g,'').trim().slice(0,160)||'参考图片'});
  };
  if(provider==='zcool'&&/search|image|similar|album|recommend/i.test(urlStr)){
    const visit=(node,d=0)=>{
      if(!node||typeof node!=='object'||d>6)return;
      if(Array.isArray(node)){for(const x of node)visit(x,d+1);return;}
      const cover=node.cover||node.cover2x||node.coverUrl||node.imageUrl||node.imgUrl||node.image;
      const workUrl=node.pageUrl||node.url||(node.idStr||node.id?`https://www.zcool.com.cn/work/${node.idStr||node.id}.html`:null);
      if(typeof cover==='string'&&/^https:\/\/(?:img|imgoss)\.zcool\.cn\//.test(cover)&&typeof workUrl==='string'&&/zcool\.com\.cn\/(?:work|community)\//.test(workUrl))add(cover,workUrl,node.title||node.name||'站酷案例');
      for(const v of Object.values(node))if(v&&typeof v==='object')visit(v,d+1);
    };
    visit(json);
  }
}

async function readStatus(p){
  if(!p.page||p.page.isClosed())return;
  p.url=p.page.url();let t='';try{t=await p.page.locator('body').innerText({timeout:4000});}catch{}
  const resultNow=!!p.imageSubmitted&&imageResultLocation(p.id,p.url);
  const passwordCount=await p.page.locator('input[type=password]').filter({visible:true}).count();
  const blocked=new URL(p.url).pathname.startsWith('/sorry/')||/405：异常访问|访问被阻止|请求有异常行为|异常流量|人机身份验证|Access Denied|verify you are human|unusual traffic|验证码|安全验证|完成验证|机器人验证/i.test(t);
  const loginForm=p.loginPopup||/^(?:\/login|\/signin)(?:\/|$)/.test(new URL(p.url).pathname)||passwordCount>0||/登录后(?:即可|可)?(?:使用|上传)|Log in to (?:see|continue)|登录或注册/.test(t);
  if(p.authorizing){
    if(blocked){p.state='blocked';p.message='平台要求验证或限制当前访问；请在原网页完成验证后，点击“继续搜图”。';p.items=[];p.frame=null;return;}
    if(loginForm){p.state='login_required';p.message='此平台需要登录。请在本机浏览器中完成登录后，点击“继续搜图”。';p.items=[];p.frame=null;return;}
    p.state='needs_upload';p.message='本机浏览器已就绪。点击“继续搜图”上传当前选区。';p.items=[];p.frame=null;return;
  }
  p.resultConfirmed=resultNow&&!blocked&&!loginForm;
  if(p.resultConfirmed)p.lastGoodUrl=p.url;
  if(blocked){p.state='blocked';p.message='平台要求验证或限制当前访问；请在原网页完成验证后继续搜图。';}
  else if(loginForm){p.state='login_required';p.message='此平台需要登录。请在 Chrome 中连接已有账号，或在主机浏览器中自行登录。';}
  else if(p.searchMode==='keyword'){p.state='keyword';p.message='关键词搜索结果；此分区未使用选区图片。';}
  else if(!p.imageSubmitted){p.state='needs_upload';p.message='已打开平台，但尚未提交选区图片。可在网页中打开搜图上传入口。';}
  else if(/上传失败|上传出错|无法上传|couldn.t upload/i.test(t)){p.state='error';p.message='平台未接收这张图片，请重试上传。';}
  else if(!p.resultConfirmed){p.state='unconfirmed';p.message='已选择局部文件，但尚未确认进入以图搜图结果页。当前页面图片不会作为结果收集；可重试或在原网站检查。';}
  else{p.state='ready';p.message='已提交选区图片，返回平台相似图结果。';}
  if(p.state==='error')p.resultConfirmed=false;
  if(p.state==='blocked'||p.state==='login_required'||(p.searchMode!=='keyword'&&(!p.imageSubmitted||!p.resultConfirmed))){p.items=[];if(['blocked','login_required'].includes(p.state))p.frame=null;else await snapshot(p);return;}
  const domItems=await p.page.locator('img').evaluateAll((nodes,provider)=>{
    const seen=new Set(),items=[];
    for(const n of nodes){const rect=n.getBoundingClientRect();const src=n.currentSrc||n.src||n.getAttribute('data-src')||n.getAttribute('data-original');const a=n.closest('a[href]');const visualResult=n.closest('[aria-label="以图搜图结果"],[data-testid="image-search-results"]');if(provider==='zcool'&&!visualResult&&!/^\/(?:work|community)\//.test(a?.pathname||''))continue;if(!src||!/^https:|^data:image\/(jpeg|png|webp);base64,/.test(src)||n.naturalWidth<110||n.naturalHeight<90||rect.width<70||rect.height<70||seen.has(src))continue;
      if(/logo|avatar|profile|favicon/i.test(src+' '+n.alt))continue;seen.add(src);const u=a?.href||location.href;if(!/^https:/.test(u))continue;items.push({image:src,url:u,title:(n.alt||a?.innerText||'参考图片').slice(0,160),width:n.naturalWidth,height:n.naturalHeight});if(items.length>=32)break;
    }return items;
  },p.id).catch(()=>[]);
  const merged=[],seen=new Set();
  for(const item of [...(p.sniffedItems||[]),...domItems]){
    if(!item?.image||seen.has(item.image))continue;
    if(nativeOnly(p.id)&&(!nativeCard(p.id,item)||p.beforeImages?.has(item.image)))continue;
    if(p.id==='baidu'&&/^shitu-query[^.]*\./.test(new URL(item.image).hostname))continue;
    seen.add(item.image);merged.push(item);
    if(merged.length>=32)break;
  }
  p.items=merged.map((item,i)=>({...item,id:p.id+'-'+i,provider:p.id}));
  if(p.id==='baidu'){
    p.products=await p.page.evaluate(()=>{
      const out=[],seen=new Set();
      const cards=[...document.querySelectorAll('[class*="product"],[class*="goods"],[class*="commodity"],[class*="card"],[class*="item"],a[href]')];
      for(const el of cards){
        if(out.length>=24)break;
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
        if(seen.has(key))continue;
        seen.add(key);
        out.push({title:titleLine.slice(0,120),price,priceText:'¥'+price.toFixed(2),platform:platLine.slice(0,30),image:/^https:/.test(imgSrc)?imgSrc:'',url:href});
      }
      return out;
    }).catch(()=>[]);
  }
  if(p.state==='keyword'&&!p.items.length){p.state='error';p.message='没有可用的关键词图片，请在原站检查。';}
  if(p.state==='ready'&&!p.items.length){p.state='unconfirmed';p.resultConfirmed=false;p.message='选区图片已提交，'+p.name+'相似图仍未返回；可在原站检查或重试。';}
  await snapshot(p);
}

async function snapshot(p){if(!p.page||p.page.isClosed()||p.authorizing)return;try{p.frame=await p.page.screenshot({type:'jpeg',quality:75,timeout:7000,mask:[p.page.locator('input[type=password],input[type=email],input[autocomplete="one-time-code"]')]});p.updatedAt=Date.now();p.revision=(p.revision||0)+1;}catch{}}
async function clickFirst(page,selectors){
  for(const selector of selectors){
    const matches=await page.locator(selector).filter({visible:true}).all();
    for(const candidate of matches.reverse()){
      try{await candidate.click({timeout:1500});return true;}catch{}
    }
  }
  return false;
}
async function chooseFileFromInput(page,selectors,file){
  for(const selector of selectors){
    const input=page.locator(selector).first();
    try{await input.waitFor({state:'attached',timeout:8000});await input.setInputFiles(file,{timeout:10000});return true;}catch{}
  }
  return false;
}
export async function uploadImage(p,buffer){
  const page=p.page;const file={name:'material-region.jpg',mimeType:'image/jpeg',buffer};
  p.searchMode='image';
  if(nativeOnly(p.id)){
    Object.assign(p,{imageSubmitted:false,resultConfirmed:false,items:[],frame:null,sniffedItems:[],loginPopup:false,lastGoodUrl:null});
    if(imageResultLocation(p.id,page.url()))await page.goto(p.home,{waitUntil:'domcontentloaded',timeout:24000});
    p.beforeImages=new Set(await page.locator('img').evaluateAll(nodes=>nodes.map(n=>n.currentSrc||n.src)));
  }
  if(p.id==='zcool'){
    const opener=page.getByRole('button',{name:/^(图片搜索|以图搜图)$/}).filter({visible:true}).first();
    await opener.waitFor({state:'visible',timeout:12000});
    await opener.click({timeout:10000});
    p.imageSubmitted=await chooseFileFromInput(page,['.zcool-top-nav-search__upload-field input[type=file]','[class*="top-nav-search"] input[type=file]'],file);
    if(!p.imageSubmitted)throw new Error('站酷搜图上传入口未响应');
  }else if(p.id==='google'){
    const panel=page.getByText(/使用 Google 智能镜头搜索任意图片|Search any image with Google Lens/).first();
    for(let attempt=0;attempt<3;attempt++){
      if(await panel.isVisible().catch(()=>false))break;
      await clickFirst(page,['[aria-label="按图搜索"]','[aria-label="Search by image"]','[aria-label*="Google Lens"]']);
      try{await panel.waitFor({state:'visible',timeout:5000});break;}catch{if(attempt===2)throw new Error('Google image search dialog timeout');}
    }
    p.imageSubmitted=await chooseFileFromInput(page,['input[type=file][name="encoded_image"]'],file);
    if(!p.imageSubmitted)throw new Error('Google Lens 上传入口未响应');
  }else if(p.id==='baidu'){
    await page.locator('.ci-merge-upload-wrapper,[class*="soutu-btn"],[class*="camera"]').first().waitFor({state:'visible',timeout:12000}).catch(()=>{});
    await clickFirst(page,['.ci-merge-upload-wrapper','.ci-upload-panel','[class*="soutu-btn"]','[class*="camera"]']);
    await page.waitForTimeout(800);const input=page.locator('input[type=file]').last();
    if(await input.count()){await input.setInputFiles(file);p.imageSubmitted=true;}
    else{const chooser=page.waitForEvent('filechooser',{timeout:5000}).catch(()=>null);await clickFirst(page,['text=点击上传图片或文件','[class*="upload-local"]','[class*="local-upload"]','[class*="upload-btn"]','text=上传图片','text=本地上传']);const fc=await chooser;if(fc){await fc.setFiles(file);p.imageSubmitted=true;}}
  }else if(p.id==='pinterest'){
    const opened=await clickFirst(page,['button[aria-label="Pinterest 镜头"]','button[aria-label="Pinterest Lens"]','button[aria-label="Search by image"]','[data-test-id="lens-search-button"]']);
    if(opened)p.imageSubmitted=await chooseFileFromInput(page,['input[type=file]#lens-file-upload,[role=dialog][aria-label*="Lens"] input[type=file],[role=dialog][aria-label*="镜头"] input[type=file]'],file);
    if(!p.imageSubmitted)throw new Error('Pinterest 视觉搜索入口未响应');
  }else if(p.id==='huaban'){
    const clicked=await clickFirst(page,['button[data-button-name*="以图搜"]','button:has-text("以图搜索")','button:has-text("以图搜图")','[data-button-name*="以图搜"]','[aria-label*="以图搜"]','[class*="image-search"]']);
    if(!clicked){
      const opener=page.getByRole('button',{name:/以图搜/}).filter({visible:true}).last();
      await opener.waitFor({state:'visible',timeout:12000});
      await opener.click({timeout:10000});
    }
    p.imageSubmitted=await chooseFileFromInput(page,['[data-button-name="以图搜图弹窗"] input[type=file]'],file);
    if(!p.imageSubmitted)throw new Error('花瓣搜图上传入口未响应');
  }
  if(p.imageSubmitted){p.state='searching';p.message='选区已上传，正在等待相似图…';}
}
export async function routeSearchRequest(route,p,run){
  // Closing a completed/cancelled background search can reject in-flight route
  // operations. The callback must settle instead of terminating the web server.
  try{
    if(run.closed||p.page.isClosed())return await route.abort();
    const req=route.request();
    if(req.isNavigationRequest()&&req.frame()===p.page.mainFrame()&&!allowedPage(p.id,req.url())){
      p.externalLink=externalSearchLink(p.id,req.url());p.restoreSearch=!!p.lastGoodUrl;return await route.abort();
    }
    let target;try{target=new URL(req.url());}catch{}
    if(target&&(['localhost','127.0.0.1','::1'].includes(target.hostname)||/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(target.hostname)))return await route.abort();
    await route.continue();
  }catch{try{await route.abort();}catch{}}
}
async function openPane(run,p){
  p.opening=true;
  p.sniffedItems=[];
  try{
    // Fast path: Baidu direct HTTP upload without launching a browser.
    if(p.id==='baidu'&&!p.forceBrowser){
      p.state='searching';p.message='正在通过后端直连百度识图…';
      try{
        const direct=await searchBaiduDirect(run.buffer);
        if(run.closed)return;
        Object.assign(p,{state:'ready',transport:'direct',searchMode:'image',imageSubmitted:true,resultConfirmed:true,url:direct.url,lastGoodUrl:direct.url,items:direct.items,message:direct.message,updatedAt:Date.now(),revision:(p.revision||0)+1});
        return;
      }catch{
        // Gracefully fall back to Playwright if Baidu changes its direct endpoint.
        p.transport='service';
      }
    }
    const b=await getBrowser();if(run.closed)return;
    const connected=!p.shared&&connectedContexts.get(p.id);p.sharedContext=!!connected;
    p.context=connected||await b.newContext({viewport:{width:1000,height:740},locale:'zh-CN',userAgent:UA,acceptDownloads:false});
    p.page=await p.context.newPage();p.page.setDefaultTimeout(7000);
    if(!connected)p.page.on('popup',async popup=>{
      if(popup.url()==='about:blank')await popup.waitForURL(/^https:/,{timeout:2500}).catch(()=>{});
      if(allowedPage(p.id,popup.url())&&/^\/(login|signin)(\/|$)/.test(new URL(popup.url()).pathname))p.loginPopup=true;
      await popup.close().catch(()=>{});
    });
    if(!nativeOnly(p.id))p.page.on('response',async res=>{
      try{
        const ct=res.headers()['content-type']||'';
        if(ct.includes('json'))extractSniffedJson(p.id,res.url(),await res.json(),p.sniffedItems);
      }catch{}
    });
    await p.page.route('**/*',route=>routeSearchRequest(route,p,run));
    p.state='opening';p.message='正在打开官方搜图页';
    p.phase='打开页面';let response;
    try{response=await p.page.goto(p.home,{timeout:24000,waitUntil:'domcontentloaded'});}catch(e){
      if(!/Timeout|timeout/.test(e.message)||!allowedPage(p.id,p.page.url())||!await p.page.locator('body').isVisible().catch(()=>false))throw e;
    }
    await p.page.waitForTimeout(1200);await snapshot(p);
    if(response?.status()>=400){p.state='blocked';p.message='平台返回访问限制（HTTP '+response.status()+'），可在原网站继续。';return;}
    const body=await p.page.locator('body').innerText({timeout:3000}).catch(()=>'');if(/405：异常访问|访问被阻止|unusual traffic|Access Denied/i.test(body)){await readStatus(p);return;}
    if(p.id==='pinterest'){
      await readStatus(p);
      if(['blocked','login_required'].includes(p.state))return;
    }
    p.phase='上传选区';await uploadImage(p,run.buffer);await snapshot(p);
    for(let i=0;i<4&&!run.closed;i++){await p.page.waitForTimeout(i===0?2000:3500);await readStatus(p);if(['ready','blocked','login_required'].includes(p.state))break;}
  }catch(e){if(!run.closed){
    await readStatus(p).catch(()=>{});
    if(!['ready','blocked','login_required','unconfirmed'].includes(p.state)){
      p.state='error';p.message=p.phase==='上传选区'&&/Timeout|timeout/.test(e.message)?'已打开'+p.name+'，但搜图上传入口未能响应。请连接已登录的 Chrome 后重新上传当前选区。':(p.phase?p.phase+'：':'')+friendlyNetwork(e);
    }
    if(!['blocked','login_required'].includes(p.state))await snapshot(p);
  }}
  finally{
    p.opening=false;if(!run.closed){p.url=p.page&&!p.page.isClosed()?p.page.url():(p.url||p.home);p.updatedAt=Date.now();run.state=run.panes.some(p=>p.opening||['queued','opening','searching'].includes(p.state))?'running':'settled';}}
}
export function createRun(buffer,query='',providerIds=PROVIDERS.map(p=>p.id),options={}){
  const active=[...runs.values()].filter(x=>!x.closed&&!x.released);
  if(active.length>=4){
    const done=active.filter(x=>x.state==='settled'&&x.panes.every(p=>p.shared&&!p.busy&&!p.authorizing&&!p.opening)).sort((a,b)=>a.lastAccess-b.lastAccess)[0];
    if(!done)throw new Error('已有四组搜图正在运行，请稍后重试。');
    done.released=true;
    for(const p of done.panes){
      void closePane(p);
      p.page=null;p.context=null;p.frame=null;p.imageCache?.clear();
    }
    const retired=[...runs.values()].filter(x=>x.released);
    if(retired.length>12)void closeRun(retired[0].id);
  }
  const id=randomUUID();const run={id,buffer,query,createdAt:Date.now(),lastAccess:Date.now(),state:'running',closed:false,panes:PROVIDERS.filter(p=>providerIds.includes(p.id)).map(p=>({...p,query,state:'queued',message:'等待打开',imageSubmitted:false,items:[],revision:0,shared:options.shared===true,forceBrowser:options.forceBrowser===true}))};
  runs.set(id,run);for(const p of run.panes)void openPane(run,p);return getRun(id);
}
async function closePane(p){if(p.sharedContext)await p.page?.close().catch(()=>{});else await p.context?.close().catch(()=>{});}
export async function closeRun(id){const r=runs.get(id);if(!r)return;r.closed=true;r.buffer=null;await Promise.allSettled(r.panes.map(closePane));runs.delete(id);}
export async function retryPane(id,provider){const r=runs.get(id),p=getPane(id,provider);if(!r||!p)throw new Error('搜图任务不存在。');if(r.released)throw new Error('旧任务已释放，请重新点击四站同时搜图。');await closePane(p);Object.assign(p,{state:'queued',loginPopup:false,searchMode:'image',imageSubmitted:false,resultConfirmed:false,items:[],frame:null,page:null,context:null,authorizing:false});r.state='running';void openPane(r,p);return publicPane(p);}
export async function connectProvider(id,provider){
  const r=runs.get(id),p=getPane(id,provider);if(!r||!p)throw new Error('请先框选并启动搜图。');
  await closePane(p);let context=connectedContexts.get(provider);
  if(!context){
    let executablePath;for(const file of ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'])try{await fs.access(file);executablePath=file;break;}catch{}
    if(!executablePath)throw new Error('未找到 Edge 或 Chrome。');
    context=await chromium.launchPersistentContext(path.join(profileRoot,provider),{executablePath,headless:false,viewport:{width:1000,height:740},locale:'zh-CN',userAgent:UA});
    connectedContexts.set(provider,context);context.on('close',()=>connectedContexts.delete(provider));
  }
  p.context=context;p.sharedContext=true;p.page=await context.newPage();p.authorizing=true;p.frame=null;p.items=[];p.imageSubmitted=false;p.state='login_required';p.message='请在这台电脑弹出的浏览器中自行登录或验证，完成后点击“继续搜图”。';
  await p.page.goto(p.home,{waitUntil:'domcontentloaded',timeout:25000}).catch(()=>{});await p.page.bringToFront();return publicPane(p);
}
export async function frame(id,provider){const p=getPane(id,provider);if(!p)throw new Error('分区不存在。');if(!p.frame&&p.page)await snapshot(p);return p.frame||null;}
export async function action(id,provider,body){
  const r=runs.get(id),p=getPane(id,provider);
  if(!r||!p)throw new Error('搜图任务已关闭，请重新搜索。');
  if(nativeOnly(provider)&&body.type==='keyword')throw new Error('此平台仅支持用图片搜索。');
  if(!p.page||p.page.isClosed()){
    if(body.type==='keyword'){
      p.forceBrowser=true;p.searchMode='keyword';
      const b=await getBrowser();p.context=await b.newContext({viewport:{width:1000,height:740},locale:'zh-CN',userAgent:UA,acceptDownloads:false});p.page=await p.context.newPage();
      await p.page.goto(providerUrl(provider,String(body.query||r.query).slice(0,180)),{waitUntil:'domcontentloaded',timeout:20000});await readStatus(p);return publicPane(p);
    }
    throw new Error('当前为直连结果，无需操作网页；可点击“以图搜图 ↗”在原站打开。');
  }
  r.lastAccess=Date.now();
  if(p.busy||p.opening)throw new Error('正在更新此分区，请稍候。');p.busy=true;
  try{
  if(p.authorizing&&body.type!=='resume')throw new Error('请先在本机浏览器完成登录，再点击“继续搜图”。');
  if(body.type==='scroll')await p.page.mouse.wheel(0,Math.max(-1800,Math.min(1800,Number(body.delta)||0)));
  else if(body.type==='click'){
    const x=Math.max(0,Math.min(999,Number(body.x)||0)),y=Math.max(0,Math.min(739,Number(body.y)||0));
    const href=await p.page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('a[href]')?.href||'',{x,y});
    const external=externalSearchLink(provider,href);if(external){p.externalLink=external;p.message='已保留搜图结果。该图片指向外部案例，可点击“查看外部案例”。';return publicPane(p);}
    const fc=p.page.waitForEvent('filechooser',{timeout:1800}).catch(()=>null);await p.page.mouse.click(x,y);const chooser=await fc;if(chooser){const identity=await chooser.element().evaluate(n=>({accept:n.accept,context:n.closest('form')?.getAttribute('action')||'',html:n.parentElement?.className||''}));if(p.id==='google'||p.id==='baidu'||/search|lens|搜图/.test(identity.context+' '+identity.html)){await chooser.setFiles({name:'material-region.jpg',mimeType:'image/jpeg',buffer:r.buffer});p.imageSubmitted=true;}else throw new Error('该上传入口可能用于发布内容，已停止。请使用搜图入口。');}
  }else if(body.type==='refresh')await p.page.reload({waitUntil:'domcontentloaded',timeout:20000});
  else if(body.type==='back')await p.page.goBack({waitUntil:'domcontentloaded',timeout:15000});
  else if(body.type==='upload')await uploadImage(p,r.buffer);
  else if(body.type==='resume'){
    await readStatus(p);
    if(p.state==='ready'||p.state==='keyword')return publicPane(p);
    if(['blocked','login_required'].includes(p.state))return publicPane(p);
    p.authorizing=false;await uploadImage(p,r.buffer);
  }
  else if(body.type==='keyword'){
    p.loginPopup=false;p.sniffedItems=[];p.imageSubmitted=false;p.searchMode='keyword';await p.page.goto(providerUrl(provider,String(body.query||r.query).slice(0,180)),{waitUntil:'domcontentloaded',timeout:20000});await readStatus(p);return publicPane(p);
  }else throw new Error('不支持的网页操作。');
  await p.page.waitForTimeout(900);if(p.restoreSearch&&p.lastGoodUrl){p.restoreSearch=false;await p.page.goto(p.lastGoodUrl,{waitUntil:'domcontentloaded',timeout:15000});}await readStatus(p);return publicPane(p);
  }finally{p.busy=false;}
}
export async function pickImage(id,provider,body){const p=getPane(id,provider);if(!p?.page)throw new Error('网页未就绪。');return p.page.evaluate(({x,y})=>{const e=document.elementFromPoint(x,y);const img=e?.tagName==='IMG'?e:e?.querySelector('img');if(!img||img.naturalWidth<80)return null;return {image:img.currentSrc||img.src,url:img.closest('a[href]')?.href||location.href,title:(img.alt||'搜图参考案例').slice(0,160)};},{x:Math.max(0,Math.min(999,Number(body.x)||0)),y:Math.max(0,Math.min(739,Number(body.y)||0))});}
export async function imageBytes(id,provider,index){const p=getPane(id,provider);const item=p?.items[index];if(!item)throw new Error('图片不存在。');if(item.image.startsWith('data:image/'))return Buffer.from(item.image.split(',')[1],'base64');
  const allowedImage=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&/^(?:(?:mms\d+|t\d+|img\d+|gimg\d+|f\d+|pics\d+|imgsa|timgsa|imgsrc)\.baidu\.com|img\d*\.bdstatic\.com|himg\.bdimg\.com|(?:i\.)?pinimg\.com|(?:gd-)?hbimg(?:-edge)?\.huaban\.com|(?:gd-)?hbimg\d*\.huabanimg\.com|encrypted-tbn\d+\.gstatic\.com|lh\d+\.googleusercontent\.com)$/.test(u.hostname);}catch{return false;}};
  if(allowedImage(item.image)){
    p.imageCache??=new Map();let pending=p.imageCache.get(item.image);
    if(!pending){pending=(async()=>{let url=item.image;for(let hop=0;hop<3;hop++){
      const response=await fetch(url,{headers:{'User-Agent':UA,Accept:'image/*'},redirect:'manual',signal:AbortSignal.timeout(12000)});
      if(response.status>=300&&response.status<400&&response.headers.get('location')){const next=new URL(response.headers.get('location'),url).href;if(!allowedImage(next))throw new Error('图片来源跳转不受支持。');url=next;continue;}
      if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw new Error('参考图片未能读取。');
      const chunks=[];let length=0;for await(const c of response.body){length+=c.length;if(length>5_000_000)throw new Error('参考图片过大。');chunks.push(c);}return Buffer.concat(chunks);
    }throw new Error('参考图片跳转次数过多。');})();p.imageCache.set(item.image,pending);pending.catch(()=>p.imageCache.delete(item.image));}
    return pending;
  }
  if(!p.page)throw new Error('直连图片域名不在公开缩略图白名单中，请点击原链接查看。');
  const data=await p.page.locator('img').evaluateAll((ns,src)=>{const n=ns.find(n=>(n.currentSrc||n.src)===src);if(!n)return null;try{const c=document.createElement('canvas');const s=Math.min(1,1200/Math.max(n.naturalWidth,n.naturalHeight));c.width=n.naturalWidth*s;c.height=n.naturalHeight*s;c.getContext('2d').drawImage(n,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.88);}catch{return null;}},item.image);
  if(data)return Buffer.from(data.split(',')[1],'base64');
  const img=p.page.locator('img').filter({visible:true});for(const n of await img.all()){if(await n.evaluate(n=>n.currentSrc||n.src)===item.image)return n.screenshot({type:'jpeg',quality:90,timeout:5000});}throw new Error('图片暂未显示，可滚动到图片后重试。');
}
const gc=setInterval(()=>{for(const r of runs.values())if(Date.now()-r.lastAccess>20*60*1000)void closeRun(r.id);},60000);gc.unref();
