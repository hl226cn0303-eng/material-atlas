import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {diagnosticStore} from './lib/chrome-diagnostics.mjs';
import {chromeRelay,localRelayRequest,sharedRelayCallerRequest} from './lib/chrome-relay.mjs';
import {chromeLaunchURL,launchChrome} from './lib/chrome-launch.mjs';
import {editStore} from './lib/image-edits.mjs';
import {createImageProvider,imageProviderStatus,credentialStore,imageEndpointStore,defaultImageModel,imageModels,isImageModel} from './lib/image-provider.mjs';
import {materialCatalog} from './lib/material-catalog.mjs';
import {materialQuotes} from './lib/material-quotes.mjs';
import {modelProjectStore} from './lib/model-projects.mjs';
import {sketchupScript} from './lib/sketchup-generator.mjs';
import {sketchupBridgeStore} from './lib/sketchup-bridge.mjs';
import sharp from 'sharp';
import {MATERIALS,STYLES,SCENES,normalizePin,normalizeSource,normalizeReference,pinImageUrl,parsePin,validDataImage,pinterestUrl,rankCase} from './lib/core.mjs';
import {inspectImage,embedImage,modelState} from './lib/vision.mjs';
import {segmentImage,segmentState} from './lib/segmentation.mjs';
import {createRun,getRun,queryImage,refreshRun,closeRun,retryPane,frame,action,imageBytes,browserState,connectProvider} from './lib/search-browser.mjs';
import {searchBaiduDirect,lensApiStatus,configureLensApi} from './lib/search-direct.mjs';
import {searchBaiduWithFallback} from './lib/baidu-search.mjs';
const ROOT=path.dirname(fileURLToPath(import.meta.url));
const chromeDiagnostics=diagnosticStore();
const localChrome=chromeRelay();
const directRuns=new Map();
const PORT=Number(process.argv.find(x=>x.startsWith('--port='))?.split('=')[1]||4177);
const HOST=process.argv.find(x=>x.startsWith('--host='))?.slice(7)||'127.0.0.1';
const DATA=path.resolve(ROOT,process.argv.find(x=>x.startsWith('--data='))?.slice(7)||'data');const PUBLIC=path.join(ROOT,'public');
await fs.mkdir(path.join(DATA,'images'),{recursive:true});await fs.mkdir(path.join(DATA,'boards'),{recursive:true});
const products=await materialCatalog(DATA);
const quotes=materialQuotes();
const modelProjects=modelProjectStore(DATA);
const sketchupBridge=sketchupBridgeStore(DATA);
const manualImageAuth=process.argv.includes('--image-auth=manual');
const imageCredentialStore=credentialStore(DATA);
const gptEndpointStore=imageEndpointStore(DATA);
const gptEndpoint={value:await gptEndpointStore.read()};
const sessionImageProviders=new Map();
const isImageOwner=req=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&!req.headers['x-material-shared'];
const validImageKey=value=>value.length>=16&&value.length<=4096&&!/[\r\n]/.test(value);
const modelUnavailable=model=>imageModels[model]+' 尚未配置，请填写该服务的 API Key。';
const imageEdits=editStore(path.join(DATA,'image-edits'),{generateImage:await createImageProvider(manualImageAuth?{readCredential:async()=>'',endpointRef:gptEndpoint}:{store:imageCredentialStore,endpointRef:gptEndpoint}),readImage:async value=>{
  if(typeof value==='string'&&/^\/media\/[a-f0-9-]{36}\.jpg$/.test(value)){
    const buffer=await fs.readFile(path.join(DATA,'images',path.basename(value)));
    return imageInfo('data:image/jpeg;base64,'+buffer.toString('base64'));
  }
  return imageInfo(value);
}});
let cases=[];try{cases=JSON.parse(await fs.readFile(path.join(DATA,'cases.json'),'utf8'));}catch{}
if(manualImageAuth)imageProviderStatus.message='当前使用手动认证模式。请在本机页面连接出图服务；重启后需重新连接。';
let storeQueue=Promise.resolve();const jobs=new Map();const searchCache=new Map();let importBusy=0;
const addresses=Object.values(os.networkInterfaces()).flat().filter(x=>x?.family==='IPv4'&&!x.internal).map(x=>x.address);
function saveCases(){const text=JSON.stringify(cases);storeQueue=storeQueue.catch(()=>{}).then(async()=>{const tmp=path.join(DATA,'cases.tmp');await fs.writeFile(tmp,text);await fs.rename(tmp,path.join(DATA,'cases.json'));});return storeQueue;}
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function json(req,max=13_000_000){if(!req.headers['content-type']?.startsWith('application/json'))throw new Error('请使用 JSON 请求。');let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>max)throw new Error('提交内容过大，请压缩后重试。');chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('请求格式无效。');}}
function text(s,max=200){return typeof s==='string'?s.trim().slice(0,max):'';}
function publicCase(c){const {embedding,...rest}=c;return {...rest,indexed:!!embedding};}
async function imageInfo(image){if(!validDataImage(image))throw new Error('只支持 PNG、JPEG、WebP 图片，且图片需小于 8 MB。');const raw=Buffer.from(image.split(',')[1],'base64');const converted=await sharp(raw,{limitInputPixels:25_000_000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer();const stats=await sharp(converted).resize(32,32,{fit:'fill'}).removeAlpha().stats();return {buffer:converted,color:stats.channels.slice(0,3).map(c=>Math.round(c.mean)),data:'data:image/jpeg;base64,'+converted.toString('base64')};}
async function persistImage(info){const name=randomUUID()+'.jpg';await fs.writeFile(path.join(DATA,'images',name),info.buffer);return '/media/'+name;}
async function fetchDirectThumbnail(url){
  const allowed=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&/^(?:(?:mms\d+|t\d+|img\d+|gimg\d+|f\d+|pics\d+|imgsa|timgsa|imgsrc)\.baidu\.com|img\d*\.bdstatic\.com|himg\.bdimg\.com|encrypted-tbn\d+\.gstatic\.com|lh\d+\.googleusercontent\.com)$/.test(u.hostname);}catch{return false;}};
  let target=url;
  for(let hop=0;hop<3;hop++){
    if(!allowed(target))throw new Error('图片来源域名不在公开缩略图白名单中。');
    const r=await fetch(target,{headers:{'User-Agent':'Mozilla/5.0','Accept':'image/*'},redirect:'manual',signal:AbortSignal.timeout(12000)});
    if(r.status>=300&&r.status<400&&r.headers.get('location')){target=new URL(r.headers.get('location'),target).href;continue;}
    if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))throw new Error('直连参考图片读取失败。');
    const chunks=[];let size=0;for await(const c of r.body){size+=c.length;if(size>5_000_000)throw new Error('参考图片过大。');chunks.push(c);}
    return Buffer.concat(chunks);
  }
  throw new Error('参考图片跳转次数过多。');
}
async function publicFetch(url,kind='pinterest'){
  let target=new URL(url);
  for(let i=0;i<4;i++){
    const allowed=kind==='image'?!!pinImageUrl(target.href):target.protocol==='https:'&&/^(www|[a-z]{2})\.pinterest\.com$/.test(target.hostname);
    if(!allowed)throw new Error('来源跳转到了不支持的地址。');
    const r=await fetch(target,{headers:{'User-Agent':'Mozilla/5.0','Accept':kind==='image'?'image/*':'text/html'},redirect:'manual',signal:AbortSignal.timeout(18000)});
    if(r.status>=300&&r.status<400&&r.headers.get('location')){target=new URL(r.headers.get('location'),target);continue;}
    if(!r.ok)throw new Error('Pinterest 暂未开放此内容的公开预览。');
    const max=kind==='image'?8_000_000:4_000_000;let length=0;const chunks=[];for await(const chunk of r.body){length+=chunk.length;if(length>max)throw new Error('来源内容过大。');chunks.push(chunk);}
    const buf=Buffer.concat(chunks);if(kind==='image'&&!r.headers.get('content-type')?.startsWith('image/'))throw new Error('来源没有返回图片。');return buf;
  }throw new Error('来源跳转次数过多。');
}
function backgroundIndex(item,data){embedImage(data).then(async v=>{const c=cases.find(x=>x.id===item.id);if(c){c.embedding=v;await saveCases();}}).catch(()=>{});}
async function newCase(body){
  if(cases.length>=1000)throw new Error('团队案例库已达 1000 张，请先整理。');
  let info,title,description,url;
  if(body.pinUrl){url=normalizePin(body.pinUrl);const existing=cases.find(c=>c.url===url);if(existing)return publicCase(existing);const page=(await publicFetch(url)).toString('utf8');const pin=parsePin(page,url);const canonical=page.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];if(canonical&&canonical.includes('/pin/')&&!canonical.includes('/pin/'+url.match(/\/pin\/(\d+)/)[1]+'/'))throw new Error('该链接跳转到了其他 Pin，请核对原始链接。');const raw=await publicFetch(pin.image,'image');info=await imageInfo('data:image/jpeg;base64,'+raw.toString('base64'));title=text(body.title,160)||pin.title;description=pin.description;
  }else{info=await imageInfo(body.image);title=text(body.title,160)||'手动收集的参考案例';description=text(body.description,1200);url=body.source?normalizeSource(body.source):null;}
  const item={id:randomUUID(),title,description,url,referenceUrl:normalizeReference(body.referenceUrl),image:await persistImage(info),materials:Array.isArray(body.materials)?body.materials.filter(x=>MATERIALS.some(m=>m.id===x)).slice(0,12):[],color:info.color,createdAt:new Date().toISOString(),source:body.pinUrl?'Pinterest 公开预览':url?(new URL(url).hostname.endsWith('zcool.com.cn')?'站酷':new URL(url).hostname.includes('huaban')?'花瓣':new URL(url).hostname.includes('baidu')?'百度':new URL(url).hostname.includes('google')?'Google':'Pinterest'):'人工导入',embedding:null};cases.unshift(item);await saveCases();backgroundIndex(item,info.data);return publicCase(item);
}
function safeBoard(body){
  if(!body||typeof body!=='object')throw new Error('看板数据无效。');
  const image=validDataImage(body.image)?body.image:null;
  const regions=(Array.isArray(body.regions)?body.regions:[]).slice(0,16).map(r=>({id:text(r.id,80)||randomUUID(),name:text(r.name,100),materialId:MATERIALS.some(m=>m.id===r.materialId)?r.materialId:'wood',image:validDataImage(r.image)?r.image:null,mask:typeof r.mask==='string'&&r.mask.startsWith('data:image/png;')&&validDataImage(r.mask)?r.mask:null,box:r.box&&['x','y','w','h'].every(k=>Number.isFinite(r.box[k])&&r.box[k]>=0&&r.box[k]<=1)&&r.box.x+r.box.w<=1.001&&r.box.y+r.box.h<=1.001?r.box:null,confirmed:!!r.confirmed,note:text(r.note,400),decisionReason:text(r.decisionReason,800),tradeoffs:text(r.tradeoffs,800),confirmedBy:text(r.confirmedBy,80),confirmedAt:r.confirmed?text(r.confirmedAt,40):'',outcome:text(r.outcome,1000)}));
  for(let i=0;i<regions.length;i++){const cost=globalThis.MaterialCost.safeCost(body.regions[i]?.cost);if(cost?.selected&&cost.selected.materialId!==regions[i].materialId)throw new Error('已选产品与区域材料类别不符，请重新选材。');if(cost)regions[i].cost=cost;}
  const savedIds=[...new Set((Array.isArray(body.savedIds)?body.savedIds:[]).filter(x=>typeof x==='string'&&cases.some(c=>c.id===x)))].slice(0,100);
  const caseLinks=Object.fromEntries(regions.map(r=>[r.id,(Array.isArray(body.caseLinks?.[r.id])?body.caseLinks[r.id]:[]).filter(id=>savedIds.includes(id)).slice(0,100)]));
  const rawDecision=body.decision&&typeof body.decision==='object'?body.decision:{};
  const rawOptions=Array.isArray(rawDecision.options)?rawDecision.options:[];
  const decisionOption=index=>({name:text(rawOptions[index]?.name,120),reason:text(rawOptions[index]?.reason,600),tradeoffs:text(rawOptions[index]?.tradeoffs,500)});
  const safeCount=value=>Number.isFinite(Number(value))?Math.max(0,Math.min(99,Math.round(Number(value)))):null;
  const decision={problem:text(rawDecision.problem,800),constraints:text(rawDecision.constraints,800),options:[decisionOption(0),decisionOption(1)],selected:['a','b','hold'].includes(rawDecision.selected)?rawDecision.selected:'',reason:text(rawDecision.reason,1000),pending:text(rawDecision.pending,800),owner:text(rawDecision.owner,80),outcome:text(rawDecision.outcome,800),rounds:safeCount(rawDecision.rounds),revisions:safeCount(rawDecision.revisions),adoption:['not-shared','shared','adopted','revised'].includes(rawDecision.adoption)?rawDecision.adoption:'not-shared',updatedAt:text(rawDecision.updatedAt,40)};
  return {...(Object.hasOwn(body,'activeId')?{activeId:regions.some(r=>r.id===body.activeId)?body.activeId:null}:{}),title:text(body.title,120)||'未命名材料看板',brief:text(body.brief,1000),image,scene:SCENES.some(x=>x.id===body.scene)?body.scene:'living',style:STYLES.some(x=>x.id===body.style)?body.style:'warm',regions,savedIds,caseLinks,decision,theme:['paper','dark','gallery'].includes(body.theme)?body.theme:'paper'};
}
async function pinterestSearch(q){
  const existing=searchCache.get(q);if(existing&&Date.now()-existing.time<300000)return existing.data;
  const searchUrl=pinterestUrl(q);let items=[];let state='handoff';
  try{const html=(await publicFetch(searchUrl)).toString('utf8');const data=html.match(/<script[^>]*id="__PWS_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];if(data){const obj=JSON.parse(data);const seen=new Set();let visited=0;function walk(v){if(!v||typeof v!=='object'||visited++>60000)return;if(v.id&&/^\d{6,25}$/.test(String(v.id))&&v.images){const img=pinImageUrl(v.images.orig?.url||v.images['736x']?.url||v.images['474x']?.url);if(img&&!seen.has(v.id)){seen.add(v.id);items.push({id:String(v.id),title:String(v.title||v.grid_title||v.description||'Pinterest 案例').slice(0,180),image:img,url:'https://www.pinterest.com/pin/'+v.id+'/',source:'Pinterest 公开搜索'});}}for(const x of Object.values(v))walk(x);}walk(obj);}if(items.length)state='available';}catch{}
  const data={state,items:items.slice(0,24),searchUrl,query:q,message:items.length?'来自 Pinterest 公开搜索，尚未评估空间适配。':'Pinterest 此次未提供可读取的公开结果。请在 Pinterest 搜索并复制喜欢的 Pin 链接，回到这里收集成看板。'};searchCache.set(q,{time:Date.now(),data});if(searchCache.size>100)searchCache.delete(searchCache.keys().next().value);return data;
}
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');const p=url.pathname;res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    if(req.method==='POST'||req.method==='DELETE'){
      if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return send(res,403,{error:'请从网站页面发起操作。'});
      if(req.headers['sec-fetch-site']==='cross-site')return send(res,403,{error:'不允许跨站写入。'});
    }
    if(req.method==='GET'&&p==='/api/health')return send(res,200,{service:'material-atlas',status:'ready',build:'20261214-team',pid:process.pid});
    if(req.method==='GET'&&p==='/api/status')return send(res,200,{model:modelState,segmentation:segmentState,browser:browserState,caseCount:cases.length,addresses:[],port:PORT,extensionPath:path.join(ROOT,'chrome-extension'),directSearch:{baidu:true,googleLensApi:lensApiStatus()},materials:MATERIALS,styles:STYLES,scenes:SCENES,pinterest:'Pinterest 视觉搜图；需要登录或验证时请在原站完成'});
    if(req.method==='GET'&&p==='/api/openapi'){
      const guestHeader={name:'x-personal-image-key',in:'header',schema:{type:'string'},description:'访客出图时的个人 API Key（不落盘）'};
      const spec={
        openapi:'3.0.3',
        info:{title:'Material Atlas（魔镜）API',version:'20261228-team',description:'供 iOS/网页客户端复用的接口清单；浏览器端写入请求需携带同源 Origin。'},
        paths:{
          '/api/health':{get:{summary:'健康检查',responses:{200:{description:'服务状态'}}}},
          '/api/status':{get:{summary:'模型与平台状态（材料/风格/空间枚举也在此返回）',responses:{200:{description:'状态'}}}},
          '/api/search/runs':{post:{summary:'提交图片发起四站搜图（202 异步，返回 run.id）',requestBody:{content:{'application/json':{schema:{type:'object',properties:{image:{type:'string'},query:{type:'string'},providers:{type:'array',items:{type:'string'}}}}}}},responses:{202:{description:'已创建搜图任务'}}}},
          '/api/search/runs/{id}':{get:{summary:'轮询搜图结果',responses:{200:{description:'结果'},404:{description:'任务过期'}}},delete:{summary:'结束搜图任务',responses:{200:{description:'已关闭'}}}},
          '/api/analyze':{post:{summary:'本机视觉模型识别材料（202 异步）',responses:{202:{description:'任务'}}}},
          '/api/jobs/{id}':{get:{summary:'轮询异步任务（识别/分割）',responses:{200:{description:'任务状态'}}}},
          '/api/cases':{get:{summary:'团队案例库列表',responses:{200:{description:'案例'}}},post:{summary:'收集案例（Pin 链接或图片）',responses:{201:{description:'新案例'}}}},
          '/api/cases/search':{post:{summary:'按图片/关键词/材料检索案例',responses:{200:{description:'排序结果'}}}},
          '/api/boards':{get:{summary:'团队看板列表',responses:{200:{description:'看板摘要'}}},post:{summary:'保存看板；携带 updatedAt 基线做乐观锁，冲突返回 409',parameters:[{name:'If-Match',in:'header',schema:{type:'string'},description:'可选：上次读到的看板 updatedAt'}],responses:{201:{description:'已保存'},409:{description:'版本冲突，返回服务器当前 updatedAt'}}}},
          '/api/boards/{id}':{get:{summary:'读取看板全量数据',responses:{200:{description:'看板'},404:{description:'不存在'}}}},
          '/api/image-edits':{get:{summary:'改图任务列表',responses:{200:{description:'任务'}}},post:{summary:'创建改图任务（含标注图）',responses:{201:{description:'任务'}}}},
          '/api/image-edits/{id}/generate':{post:{summary:'发起出图；访客需携带 x-personal-image-key',parameters:[guestHeader],responses:{200:{description:'同步出图'},202:{description:'后台出图'}}}},
          '/api/image-edits/{id}/task.json':{get:{summary:'读取改图任务详情',responses:{200:{description:'任务'}}}},
          '/api/material-products':{get:{summary:'材料价格库列表',responses:{200:{description:'产品'}}},post:{summary:'新增/更新产品',responses:{201:{description:'产品'}}}},
          '/api/material-quotes/search':{post:{summary:'在线询价搜索',responses:{200:{description:'报价'}}}},
          '/api/cost/estimate':{post:{summary:'按产品与实测数据估算造价区间',requestBody:{content:{'application/json':{schema:{type:'object',properties:{productId:{type:'string'},cost:{type:'object'}}}}}},responses:{200:{description:'估算区间与提醒'},400:{description:'参数无效'}}}},
          '/api/model-projects':{get:{summary:'建模项目列表',responses:{200:{description:'项目'}}},post:{summary:'保存建模项目',responses:{201:{description:'项目'}}}}
        }
      };
      return send(res,200,spec);
    }
    if(req.method==='POST'&&p==='/api/cost/estimate'){
      const b=await json(req,16_000);
      if(!b||typeof b!=='object')throw new Error('参数无效。');
      const cost=globalThis.MaterialCost.safeCost(b.cost);
      let product=null;
      if(b.productId){product=products.list().find(x=>x.id===b.productId);if(!product)throw new Error('找不到该产品，请刷新价格库后重试。');}
      else if(b.product&&typeof b.product==='object')product=globalThis.MaterialCost.safeProduct(b.product);
      else throw new Error('请提供 productId 或完整产品信息 product。');
      return send(res,200,{estimate:globalThis.MaterialCost.estimate(product,cost||{}),price:globalThis.MaterialCost.price(product)});
    }
    if(req.method==='POST'&&p==='/api/search/lens-api/configure'){
      if(!isImageOwner(req))return send(res,403,{error:'Google Lens API 密钥只能在运行网站的本机配置。'});
      return send(res,200,configureLensApi(await json(req,4000)));
    }
    if(req.method==='POST'&&p==='/api/search/direct/baidu'){
      const b=await json(req),info=await imageInfo(b.image);
      const pane=await searchBaiduWithFallback(info.buffer,{direct:searchBaiduDirect,create:createRun,refresh:refreshRun,close:closeRun});
      const id=randomUUID();
      directRuns.set(id,{id,pane,createdAt:Date.now()});
      if(directRuns.size>20)directRuns.delete(directRuns.keys().next().value);
      return send(res,200,{directId:id,pane});
    }
    const directImgRoute=p.match(/^\/api\/search\/direct\/([a-f0-9-]{36})\/image\/(\d+)\.jpg$/);
    if(req.method==='GET'&&directImgRoute){
      const entry=directRuns.get(directImgRoute[1]);
      const item=entry?.pane?.items?.[Number(directImgRoute[2])];
      if(!item)return send(res,404,{error:'直连参考图片已过期。'});
      const data=await fetchDirectThumbnail(item.image);
      res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private,max-age=120'});
      return res.end(await sharp(data).jpeg().toBuffer());
    }
    if(p.startsWith('/api/chrome/relay/')){
      const operation=p.slice('/api/chrome/relay/'.length);
      const isCallerOp=(req.method==='GET'&&operation==='status')||(req.method==='POST'&&operation==='call');
      const ok=isCallerOp?sharedRelayCallerRequest(req):localRelayRequest(req,PORT);
      if(!ok)return send(res,403,{error:'Chrome 结果回传仅供本机或授权看板使用。'});
      if(req.method==='GET'&&operation==='status')return send(res,200,localChrome.status());
      if(req.method==='POST'&&['register','take','reply','call'].includes(operation))return send(res,200,await localChrome[operation](await json(req,operation==='reply'?15_000_000:13_000_000)));
      return send(res,404,{error:'Chrome 回传操作不存在。'});
    }
    if(req.method==='POST'&&p==='/api/chrome/diagnostics')return send(res,200,chromeDiagnostics.record(await json(req,16000)));
    if(req.method==='GET'&&p==='/api/chrome/diagnostics')return send(res,200,{clients:chromeDiagnostics.list()});
    if(req.method==='GET'&&p==='/api/image-edits/status'){
      const model=url.searchParams.get('model')??defaultImageModel;
      if(!isImageModel(model))return send(res,400,{error:'请选择支持的出图模型。'});
      if(!isImageOwner(req))return send(res,200,{available:false,model,canConfigure:false,personalKeyRequired:true,remembered:false,message:'访客模式：请填写你个人的 '+imageModels[model]+' API Key。'});
      if(model!==defaultImageModel){
        const entry=sessionImageProviders.get(model);
        return send(res,200,{available:!!entry,model,workspace:entry?.workspace,canConfigure:true,personalKeyRequired:false,remembered:false,manualAuthentication:true,message:entry?imageModels[model]+' 已配置，点击“开始修改成图”后调用。':modelUnavailable(model)});
      }
      return send(res,200,{...imageEdits.service(),message:imageProviderStatus.message,configuration:imageProviderStatus.state,remembered:imageProviderStatus.remembered,manualAuthentication:manualImageAuth,personalKeyRequired:false,canConfigure:true,endpoint:gptEndpoint.value});
    }
    if(req.method==='POST'&&p==='/api/image-edits/configure'){
      if(!isImageOwner(req))return send(res,403,{error:'出图认证只能在运行网站的本机配置。'});
      const body=await json(req,6000);
      const model=body.model??defaultImageModel;
      if(!isImageModel(model))return send(res,400,{error:'请选择支持的出图模型。'});
      const credential=typeof body.credential==='string'?body.credential.trim():'';
      if(model===defaultImageModel&&body.endpoint!==undefined&&!body.clear&&!credential){
        try{
          gptEndpoint.value=await gptEndpointStore.write(body.endpoint);
          return send(res,200,{available:imageEdits.service().available,model,endpoint:gptEndpoint.value,message:'GPT Image 2 API 地址已保存，后续改图将使用此地址。'});
        }catch(error){return send(res,error.statusCode||502,{error:error.statusCode?error.message:'API 地址保存失败。'});}
      }
      if(!body.clear&&!validImageKey(credential))return send(res,400,{error:'请输入有效的出图服务密钥。'});
      if(model!==defaultImageModel){
        if(body.clear){
          sessionImageProviders.delete(model);
          return send(res,200,{available:false,remembered:false,model,message:modelUnavailable(model)});
        }
        const workspace=typeof body.workspace==='string'?body.workspace.trim():'';
        try{
          const generate=await createImageProvider({model,workspace,readCredential:async()=>credential});
          sessionImageProviders.set(model,{generate,workspace});
          return send(res,200,{available:true,remembered:false,model,message:imageModels[model]+' 已配置（本次会话）。点击“开始修改成图”后调用。'});
        }catch(error){return send(res,error.statusCode||502,{error:error.statusCode?error.message:'无法配置出图服务。'});}
      }
      if(body.clear){
        await imageCredentialStore.clear();
        imageProviderStatus.remembered=false;imageProviderStatus.state='not_configured';
        imageProviderStatus.message='已清除记住的密钥。如需继续使用，请在下方重新输入。';
        imageEdits.setGenerator(undefined);
        return send(res,200,{available:false,remembered:false,model:'gpt-image-2',message:imageProviderStatus.message});
      }
      const remember=!manualImageAuth&&body.remember!==false;
      if(remember)await imageCredentialStore.write(credential);
      imageProviderStatus.remembered=remember;
      imageEdits.setGenerator(await createImageProvider({readCredential:async()=>credential,endpointRef:gptEndpoint}));
      return send(res,200,{available:true,remembered:remember,model:'gpt-image-2',message:remember?'gpt-image-2 密钥已记住（下次重启自动加载，无需再填）。可以直接开始修改成图。':'gpt-image-2 已连接（仅本次生效）。可以直接开始修改成图。'});
    }
    if(req.method==='GET'&&p==='/api/image-edits')return send(res,200,{items:await imageEdits.list()});
    if(req.method==='POST'&&p==='/api/image-edits')return send(res,201,await imageEdits.create(await json(req,48_000_000)));
    const editRoute=p.match(/^\/api\/image-edits\/([a-f0-9-]{36})(?:\/(target\.jpg|reference\.jpg|annotation\.jpg|previous\.jpg|target-marked\.jpg|reference-marked\.jpg|result\.jpg|task\.json|brief\.html|result|generate))?$/);
    if(editRoute){const [,id,file]=editRoute;
      if(req.method==='GET'&&!file)return send(res,200,await imageEdits.get(id));
      if(req.method==='POST'&&file==='generate'){
        const genBody=await json(req,6000);
        const model=genBody.model??defaultImageModel;
        if(!isImageModel(model))return send(res,400,{error:'请选择支持的出图模型。'});
        const isOwner=isImageOwner(req);
        const personalKey=String(req.headers['x-personal-image-key']||genBody.personalCredential||'').trim();
        if(!isOwner&&!validImageKey(personalKey))return send(res,401,{error:'请先填写你个人的 '+imageModels[model]+' API Key。'});
        try{
          const overrideGenerator=validImageKey(personalKey)
            ?await createImageProvider({model,workspace:typeof genBody.workspace==='string'?genBody.workspace.trim():'',readCredential:async()=>personalKey,...(isOwner&&model===defaultImageModel?{endpointRef:gptEndpoint}:{})})
            :sessionImageProviders.get(model)?.generate;
          const background=genBody.background===true;
          return send(res,background?202:200,await imageEdits.generate(id,{overrideGenerator,model,background}));
        }
        catch(error){return send(res,error.statusCode||502,{error:error.statusCode?error.message:'出图服务未能返回有效结果，请稍后重试。',code:error.code||'IMAGE_GENERATION_FAILED'});}
      }
      if(req.method==='POST'&&file==='result'){const b=await json(req);return send(res,201,await imageEdits.importResult(id,b.image));}
      if(req.method==='GET'&&file&&file!=='result'){
        const bytes=await imageEdits.asset(id,file);
        const preview=file.endsWith('.jpg')&&url.searchParams.get('preview')==='1'&&!url.searchParams.has('download');
        const out=preview?await sharp(bytes).rotate().resize({width:1000,height:1000,fit:'inside',withoutEnlargement:true}).jpeg({quality:70,mozjpeg:true}).toBuffer():bytes;
        res.writeHead(200,{'Content-Type':file.endsWith('.jpg')?'image/jpeg':file.endsWith('.html')?'text/html; charset=utf-8':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'",...(file==='result.jpg'&&url.searchParams.has('download')?{'Content-Disposition':'attachment; filename="material-'+id.slice(0,8)+'.jpg"'}:{}),...(file==='brief.html'?{'Content-Disposition':'attachment; filename="material-edit-brief.html"'}:{})});return res.end(out);
      }
      return send(res,404,{error:'改图操作不存在。'});
    }
    if(req.method==='GET'&&p==='/api/model-projects')return send(res,200,{items:await modelProjects.list()});
    if(req.method==='POST'&&p==='/api/model-projects')return send(res,201,await modelProjects.save(await json(req,2_000_000)));
    if(req.method==='GET'&&p==='/api/sketchup-bridge/status')return send(res,200,await sketchupBridge.status());
    if(req.method==='GET'&&p==='/api/sketchup-bridge/install.rb'){
      const plugin=await fs.readFile(path.join(ROOT,'sketchup-bridge','material_atlas_bridge.rb'));
      res.writeHead(200,{'Content-Type':'application/x-ruby; charset=utf-8','Content-Disposition':'attachment; filename="material_atlas_bridge.rb"','Cache-Control':'no-store'});
      return res.end(plugin);
    }
    const bridgeResultRoute=p.match(/^\/api\/sketchup-bridge\/requests\/([a-f0-9-]{36})$/);
    if(bridgeResultRoute&&req.method==='GET')return send(res,200,await sketchupBridge.result(bridgeResultRoute[1]));
    const sketchRoute=p.match(/^\/api\/model-projects\/([a-f0-9-]{36})\/sketchup(?:\.rb)?$/);
    if(sketchRoute&&req.method==='POST'){const project=await modelProjects.get(sketchRoute[1]);const script=sketchupScript(project);await modelProjects.writeAsset(project.id,'sketchup.rb',script);return send(res,201,{id:project.id,scriptUrl:'/api/model-projects/'+project.id+'/sketchup.rb',message:'SketchUp 建模脚本已生成，请在 SketchUp Ruby Console 中执行。'});}
    if(sketchRoute&&req.method==='GET'){const project=await modelProjects.get(sketchRoute[1]);const script=sketchupScript(project);res.writeHead(200,{'Content-Type':'application/x-ruby; charset=utf-8','Content-Disposition':'attachment; filename="material-atlas-model.rb"','Cache-Control':'no-store'});return res.end(script);}
    const sketchBridgeRoute=p.match(/^\/api\/model-projects\/([a-f0-9-]{36})\/sketchup\/bridge$/);
    if(sketchBridgeRoute&&req.method==='POST'){
      const bridge=await sketchupBridge.status();
      if(!bridge.connected)return send(res,200,{connected:false,message:'SketchUp 桥接插件未连接，请先安装并打开材境桥接插件。'});
      const project=await modelProjects.get(sketchBridgeRoute[1]);
      const queued=await sketchupBridge.queue({title:project.title,components:project.components});
      return send(res,202,{connected:true,...queued,statusUrl:'/api/sketchup-bridge/requests/'+queued.requestId});
    }
    if(req.method==='GET'&&/^\/api\/model-projects\/[a-f0-9-]{36}$/.test(p)){try{return send(res,200,await modelProjects.get(p.split('/').pop()));}catch{return send(res,404,{error:'建模项目不存在。'});}}
    if(req.method==='POST'&&p==='/api/chrome/open'){const b=await json(req,2000),target=chromeLaunchURL(req,b,PORT);if(b.board){await fs.access(path.join(DATA,'boards',b.board+'.json'));}return send(res,200,await launchChrome(target+(target.includes('?')?'&':'?')+'page=20261204c'));}
    if(req.method==='GET'&&p==='/api/material-products')return send(res,200,{items:products.list()});
    if(req.method==='POST'&&p==='/api/material-quotes/search')return send(res,200,await quotes.search(await json(req,4000)));
    if(req.method==='POST'&&p==='/api/material-quotes/adopt'){const quote=quotes.adopt(await json(req,4000));const existing=products.list().find(x=>x.sourceType==='web'&&x.sourceUrl===quote.sourceUrl&&x.materialId===quote.materialId&&x.tier===quote.tier);if(existing)quote.id=existing.id;return send(res,201,await products.upsert(quote));}
    if(req.method==='POST'&&p==='/api/material-products'){const b=await json(req);if(b.image?.startsWith('data:image/'))b.image=await persistImage(await imageInfo(b.image));return send(res,201,await products.upsert(b));}
    if(req.method==='POST'&&p==='/api/material-products/import'){const b=await json(req,2_000_000);return send(res,201,await products.import(b.items));}
    if(req.method==='POST'&&p==='/api/segment'){
      const b=await json(req),info=await imageInfo(b.image);if([...jobs.values()].filter(j=>['queued','running'].includes(j.state)).length>=5)return send(res,429,{error:'已有多个识别任务，请稍后重试。'});
      const id=randomUUID(),job={id,state:'queued',message:'准备提取可见表面',createdAt:Date.now()};jobs.set(id,job);send(res,202,job);
      setImmediate(async()=>{job.state='running';job.message=b.box?'正在贴合选区轮廓':'正在提取并分类可见区域';try{job.result=await segmentImage(info.buffer,{box:b.box,point:b.point});job.state='complete';job.message=job.result.message;}catch{job.state='error';job.message='本地轮廓模型未完成处理，可以继续框选搜图或重试。';}});return;
    }
    if(req.method==='POST'&&p==='/api/search/runs'){const b=await json(req),info=await imageInfo(b.image);return send(res,202,createRun(info.buffer,text(b.query,180),Array.isArray(b.providers)?b.providers:undefined,{shared:req.headers['x-material-shared']==='1'}));}
    const queryRoute=p.match(/^\/api\/search\/runs\/([a-f0-9-]{36})\/query\.jpg$/);
    if(req.method==='GET'&&queryRoute){const data=queryImage(queryRoute[1]);if(!data)return send(res,404,{error:'搜图任务已过期。'});res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(data);}
    const runRoute=p.match(/^\/api\/search\/runs\/([a-f0-9-]{36})(?:\/(pinterest|huaban|baidu|google)(?:\/(frame|action|retry|connect|image)(?:\/(\d+)\.jpg)?)?)?$/);
    if(runRoute){const [,id,provider,op,index]=runRoute;
      if(req.method==='DELETE'&&!provider){await closeRun(id);return send(res,200,{closed:true});}
      if(req.method==='GET'&&!provider){const run=await refreshRun(id);return send(res,run?200:404,run||{error:'搜图任务已过期，请重新搜索。'});}
      if(req.method==='GET'&&op==='frame'){const data=await frame(id,provider);if(!data)return send(res,404,{error:'网页预览尚未生成。'});res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(data);}
      if(req.method==='GET'&&op==='image'&&index!==undefined){const data=await imageBytes(id,provider,Number(index));res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private,max-age=120'});return res.end(await sharp(data).jpeg().toBuffer());}
      if(req.method==='POST'&&op==='retry')return send(res,202,await retryPane(id,provider));
      if(req.method==='POST'&&op==='connect'){if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return send(res,403,{error:'连接账号需要在运行网站的电脑上，通过 localhost 打开后操作。'});return send(res,200,await connectProvider(id,provider));}
      if(req.method==='POST'&&op==='action')return send(res,200,await action(id,provider,await json(req)));
      if(req.method==='POST'&&op==='image'){const b=await json(req),run=getRun(id),pane=run?.panes.find(x=>x.id===provider),i=Number(b.index),item=pane?.items[i];if(!item)throw new Error('这张图片已不在当前结果中，请刷新。');const data=await imageBytes(id,provider,i);return send(res,201,await newCase({image:'data:image/jpeg;base64,'+data.toString('base64'),title:text(b.title,160)||item.title,source:pane.url,referenceUrl:item.url,description:text(b.description,1200),materials:b.materials}));}
      return send(res,404,{error:'搜图操作不存在。'});
    }
    if(req.method==='POST'&&p==='/api/analyze'){
      const b=await json(req);const info=await imageInfo(b.image);if([...jobs.values()].filter(j=>['queued','running'].includes(j.state)).length>=5)return send(res,429,{error:'已有多个识别任务，请稍后重试。'});
      const id=randomUUID();const job={id,state:'queued',message:'等待本机模型处理',createdAt:Date.now()};jobs.set(id,job);if(jobs.size>100){for(const [k,j]of jobs){if(!['queued','running'].includes(j.state)){jobs.delete(k);break;}}}
      send(res,202,job);setImmediate(async()=>{job.state='running';job.message='正在读取图片中的材料与调性';try{job.result=await inspectImage(info.data);job.state='complete';job.message='已生成待确认材料候选';}catch{job.state='error';job.message='本机视觉模型未能完成识别。可以重试，或框选后手动选择材料。';}});return;
    }
    if(req.method==='GET'&&p.startsWith('/api/jobs/')){const j=jobs.get(p.split('/').pop());return send(res,j?200:404,j||{error:'任务不存在或服务已重启。'});}
    if(req.method==='GET'&&p==='/api/pinterest'){const q=text(url.searchParams.get('q'),180);if(!q)return send(res,400,{error:'请填写检索关键词。'});return send(res,200,await pinterestSearch(q));}
    if(req.method==='GET'&&p==='/api/image'){const img=pinImageUrl(url.searchParams.get('url'));if(!img)throw new Error('不支持的图片来源。');const data=await publicFetch(img,'image');res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private,max-age=3600'});return res.end(await sharp(data).rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer());}
    if(req.method==='GET'&&p==='/api/cases')return send(res,200,{items:cases.map(publicCase)});
    if(req.method==='POST'&&p==='/api/cases'){if(importBusy>=3)return send(res,429,{error:'正在收集其他案例，请稍后。'});importBusy++;try{return send(res,201,await newCase(await json(req)));}finally{importBusy--;}}
    if(req.method==='POST'&&p==='/api/cases/search'){
      const b=await json(req);let info=null,embedding=null;if(b.image){info=await imageInfo(b.image);try{embedding=await embedImage(info.data);for(const c of cases.filter(c=>!c.embedding).slice(0,12)){const raw=await fs.readFile(path.join(DATA,'images',path.basename(c.image)));c.embedding=await embedImage('data:image/jpeg;base64,'+raw.toString('base64'));}await saveCases();}catch{}}
      const query=text(b.query,180);const materialId=MATERIALS.some(m=>m.id===b.materialId)?b.materialId:null;const results=cases.map(c=>({...publicCase(c),ranking:rankCase(c,{embedding,color:info?.color,materialId,query})})).sort((a,b)=>(b.ranking.score??-1)-(a.ranking.score??-1));return send(res,200,{items:results.slice(0,60),visualAvailable:!!embedding,method:embedding?'CLIP 图像特征＋平均色＋人工材料标签＋文字':'平均色＋人工材料标签＋文字；未使用视觉向量'});
    }
    if(req.method==='GET'&&p==='/api/boards'){const names=await fs.readdir(path.join(DATA,'boards'));const items=[];for(const name of names.filter(x=>/^[a-f0-9-]+\.json$/.test(x))){try{const b=JSON.parse(await fs.readFile(path.join(DATA,'boards',name),'utf8'));items.push({id:b.id,title:b.title,updatedAt:b.updatedAt,regionCount:b.regions.length,caseCount:b.savedIds.length});}catch{}}return send(res,200,{items:items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,100)});}
    if(req.method==='POST'&&p==='/api/boards'){
      const b=await json(req);
      const id=typeof b.id==='string'&&/^[a-f0-9-]{36}$/.test(b.id)?b.id:randomUUID();
      const dest=path.join(DATA,'boards',id+'.json');
      let current=null;try{current=JSON.parse(await fs.readFile(dest,'utf8'));}catch{}
      const base=(typeof req.headers['if-match']==='string'?req.headers['if-match']:b.updatedAt)?.trim();
      if(base&&current&&current.updatedAt!==base)return send(res,409,{error:'看板已被其他设备更新，请先加载最新版本再保存。',conflict:{updatedAt:current.updatedAt,title:current.title,url:'/?board='+id}});
      if(base&&!current)return send(res,409,{error:'要更新的看板已不存在，可能被删除。'});
      const board=safeBoard(b);
      const saved={...board,id,updatedAt:new Date().toISOString()};
      const tmp=dest+'.'+randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify(saved));await fs.rename(tmp,dest);
      return send(res,201,{id,url:'/?board='+id,updatedAt:saved.updatedAt});
    }
    if(req.method==='GET'&&/^\/api\/boards\/[a-f0-9-]{36}$/.test(p)){try{return send(res,200,JSON.parse(await fs.readFile(path.join(DATA,'boards',p.split('/').pop()+'.json'),'utf8')));}catch{return send(res,404,{error:'看板不存在。'});}}
    if(p.startsWith('/api/'))return send(res,404,{error:'接口不存在。'});
    if(!['GET','HEAD'].includes(req.method))return send(res,405,{error:'不支持的请求。'});
    let file;if(p==='/native.js')file=path.join(ROOT,'chrome-extension','native.js');else if(p==='/')file=path.join(PUBLIC,'studio.html');else if(p==='/classic')file=path.join(PUBLIC,'classic.html');else if(/^\/media\/[a-f0-9-]+\.jpg$/.test(p))file=path.join(DATA,'images',path.basename(p));else if(['/runtime-health.js','/app.js','/styles.css','/studio.js','/studio.css','/pwa.js','/sw.js','/manifest.json','/icon-192.png','/icon-512.png','/icon-maskable-512.png','/apple-touch-icon.png','/favicon.png','/chrome.js','/chrome-ui.js','/cost-engine.js','/cost-ui.js','/quote-ui.js','/edit-ui.js','/edit.css','/cost.css','/chrome-extension.zip','/demo-room.jpg','/search-launch.html','/search-launch.js','/search-launch.css'].includes(p))file=path.join(PUBLIC,p.slice(1));else return send(res,404,{error:'页面不存在。'});
    let data=await fs.readFile(file);
    if(p==='/'){data=Buffer.from(data.toString('utf8').replace('/edit.css?v=20261217restore2','/edit.css?v=20261226sketchup1').replace('/edit-ui.js?v=20261217restore2','/edit-ui.js?v=20261226sketchup4'));}
    res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Cache-Control':p.startsWith('/media/')?'private,max-age=3600':'no-cache','Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob: https://i.pinimg.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"});res.end(req.method==='HEAD'?undefined:data);
  }catch(e){if(!res.headersSent)send(res,400,{error:e.message?.slice(0,240)||'操作未完成，请重试。'});else res.end();}
});
server.requestTimeout=120000;server.listen(PORT,HOST,()=>console.log(JSON.stringify({message:'材境已启动',local:'http://localhost:'+PORT,share:[]})));
