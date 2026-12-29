import {gzipSync} from 'node:zlib';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const publicRoot=path.join(root,'public');
const textTypes=/javascript|text\/css|text\/html/;
export function shareBase(value=''){
  const base=value.replace(/\/$/,'');
  if(base&&!/^\/s\/[a-z0-9-]+$/.test(base))throw new Error('分享路径格式无效。');
  return base;
}
export function ownerOnlyRoute(route){
  return route==='/api/search/lens-api/configure'||route==='/api/image-edits/configure'||route==='/api/chrome/open'||(route.startsWith('/api/chrome/relay/')&&!['/api/chrome/relay/status','/api/chrome/relay/call'].includes(route))||/\/api\/search\/runs\/[^/]+\/[^/]+\/connect$/.test(route);
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
function stripPaths(value){
  if(Array.isArray(value))return value.map(stripPaths);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['taskPath','path'].includes(key)).map(([key,item])=>[key,stripPaths(item)]));
  return value;
}
export function createShareServer({upstream='http://127.0.0.1:4177',basePath=''}={}){
  const base=shareBase(basePath),target=new URL(upstream);
  if(target.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(target.hostname))throw new Error('分享服务只能连接本机材境网站。');
  const transfer=makeTransfers(target);
  return http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    try{
      const incoming=new URL(req.url,'http://localhost');
      let route=incoming.pathname;
      if(base&&route===base){res.writeHead(302,{Location:base+'/'});return res.end();}
      if(base&&route.startsWith(base+'/'))route=route.slice(base.length);
      if(!route.startsWith('/')||route.startsWith('//')||route.includes('\\'))return json(res,400,{error:'地址无效。'});
      if(req.headers.origin){
        const originHost=new URL(req.headers.origin).host;
        const forwardedHost=String(req.headers['x-forwarded-host']||'').split(',')[0].trim();
        if(![req.headers.host,forwardedHost].includes(originHost))return json(res,403,{error:'请从材境网站页面发起操作。'});
      }
      if(req.headers['sec-fetch-site']==='cross-site'&&!['GET','HEAD'].includes(req.method))return json(res,403,{error:'不允许跨站写入。'});
      if(route.startsWith('/api/transfer/'))return await transfer(req,res,route);
      if(ownerOnlyRoute(route))return json(res,403,{error:'这项配置只能由网站管理员在主机本地完成。'});
      if(route==='/api/chrome/diagnostics')return json(res,200,req.method==='GET'?{clients:[]}:{accepted:true});
      if(route==='/healthz'){const health=await fetch(new URL('/api/health',target),{signal:AbortSignal.timeout(3000)});if(!health.ok||(await health.json()).service!=='material-atlas')return json(res,503,{status:'offline'});return json(res,200,{service:'material-share',status:'ready'});}
      // 团队版允许访客经 relay 借用主机已登录 Chrome 搜图：status/call 透传到主服务；
      // register/take/reply 仍由 ownerOnlyRoute 限制为本机管理员，防止访客冒充服务端。
      if(route==='/atlas.js'||route==='/atlas.css'){
        const js=route.endsWith('.js');
        const files=js?['share-runtime.js','pwa.js','native.js','chrome.js','chrome-ui.js','cost-engine.js','quote-ui.js','cost-ui.js','edit-ui.js','studio.js','runtime-health.js']:['studio.css','cost.css','edit.css'];
        const parts=await Promise.all(files.map(f=>fs.readFile(f==='native.js'?path.join(root,'chrome-extension',f):path.join(publicRoot,f),'utf8')));
        const bytes=Buffer.from(parts.join(js?'\n;\n':'\n'));
        const gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'');
        res.writeHead(200,{'Content-Type':js?'application/javascript; charset=utf-8':'text/css; charset=utf-8','Cache-Control':'no-cache',Vary:'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})});
        return res.end(gzip?gzipSync(bytes):bytes);
      }
      if(route==='/share-runtime.js'){
        const bytes=await fs.readFile(path.join(publicRoot,'share-runtime.js'));
        res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(bytes);
      }
      const headers={'host':target.host,'accept':req.headers.accept||'*/*','x-material-shared':'1'};
      if(req.headers['x-personal-image-key'])headers['x-personal-image-key']=req.headers['x-personal-image-key'];
      if(req.headers['content-type'])headers['content-type']=req.headers['content-type'];
      if(req.headers.origin)headers.origin=target.origin;
      if(req.headers['sec-fetch-site'])headers['sec-fetch-site']=req.headers['sec-fetch-site'];
      const controller=new AbortController();
      res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      const response=await fetch(new URL(route+incoming.search,target),{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:req,duplex:'half'}:{}),redirect:'manual',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(300000)])});
      const type=route==='/manifest.json'?'application/manifest+json':response.headers.get('content-type')||'application/octet-stream';
      let bytes=Buffer.from(await response.arrayBuffer());
      if(type.includes('application/json')){
        let body=JSON.parse(bytes.toString('utf8'));
        if(route==='/api/image-edits/status')body={...body,available:false,canConfigure:false,personalKeyRequired:true,remembered:false,message:'分享访问模式：请在下方输入所选模型的个人 API Key 后再修改成图。'};
        if(route==='/api/health')body={service:body.service,status:body.status,build:body.build,shared:true};
        if(route==='/api/status'){const {extensionPath,...safe}=body;body={...safe,addresses:[],shared:true};}
        if((route==='/api/image-edits'||route.startsWith('/api/image-edits/')))body=stripPaths(body);
        bytes=Buffer.from(JSON.stringify(body));
      }else if(type.includes('text/html')&&['/','/search-launch.html'].includes(route)){
        let html=bytes.toString('utf8');
        html=html.replace(/(href|src)="\/(?!\/)/g,`$1="${base}/`);
        html=html.replace('<head>','<head><meta name="material-share-base" content="'+base+'"><script src="'+base+'/share-runtime.js"></script>');
        html=html.replace('连接办公室同一网络后，打开下面的地址。','把下面的网址发给已获邀请的同事，电脑或手机均可打开。');
        if(route==='/'&&!base&&html.includes('/runtime-health.js?v=')){
          const version=html.match(/studio\.js\?v=([a-z0-9]+)/i)?.[1]||'1';
          html=html.replace(/<script (?:defer )?src="\/[a-z.-]+\.js(?:\?v=[a-z0-9]+)?"><\/script>/gi,'')
            .replace(/<link rel="stylesheet" href="\/[a-z.-]+\.css\?v=[a-z0-9]+">/gi,'')
            .replace('</head>','<link rel="stylesheet" href="/atlas.css?v='+version+'"><script defer src="/atlas.js?v='+version+'"></script></head>');
        }
        bytes=Buffer.from(html);
      }
      res.statusCode=response.status;
      res.setHeader('Content-Type',type);res.setHeader('Cache-Control',textTypes.test(type)?'no-cache':'no-store');
      for(const header of ['content-security-policy','content-disposition'])if(response.headers.get(header))res.setHeader(header,response.headers.get(header));
      if(response.headers.get('location'))res.setHeader('Location',response.headers.get('location'));
      res.end(req.method==='HEAD'?undefined:bytes);
    }catch{
      if(!res.headersSent)json(res,502,{error:'材境主服务暂时无法访问，请联系管理员确认主服务仍在运行。'});else res.end();
    }
  });
}

// Retry individual byte ranges without replaying the underlying operation.
// No credentials, generation requests or arbitrary proxy targets are accepted.
function makeTransfers(target){
  const paths={edit:'/api/image-edits',search:'/api/search/runs',baidu:'/api/search/direct/baidu'};
  const jobs=new Map();
  return async(req,res,route)=>{
    const m=route.match(/^\/api\/transfer\/(edit|search|baidu)\/([a-f0-9-]{36})\/(\d{1,3})\/(\d{1,3}|result)$/);
    if(!m)return json(res,404,{error:'无效上传地址'});
    const [,op,id,total,index]=m,count=Number(total);
    if(count<1||count>(op==='edit'?512:192))return json(res,413,{error:'请先缩小图片'});
    let job=jobs.get(id);
    if(job&&(job.op!==op||job.count!==count))return json(res,409,{error:'图片上传批次不匹配'});
    if(index==='result'){
      if(!job||req.method!=='GET')return json(res,410,{error:'上传已过期，请重新提交'});
      if(!job.done)return json(res,202,{waiting:true});
      if(job.status>=400)return json(res,job.status,job.data);
      return json(res,job.status,{finished:true,data:job.data});
    }
    if(req.method!=='POST'||Number(index)>=count)return json(res,400,{error:'图片分段无效'});
    const chunks=[];let size=0;
    for await(const part of req){
      if((size+=part.length)>49152)return json(res,413,{error:'图片分段过大'});
      chunks.push(part);
    }
    job=jobs.get(id);
    if(!job){
      if(jobs.size>=96||[...jobs.values()].filter(j=>!j.done).length>=8)return json(res,429,{error:'目前上传任务较多，请稍后再试'});
      job={op,count,parts:new Map()};jobs.set(id,job);
      setTimeout(()=>jobs.delete(id),360000).unref();
    }
    if(job.op!==op||job.count!==count)return json(res,409,{error:'上传批次不匹配'});
    if(job.parts){
      job.parts.set(Number(index),Buffer.concat(chunks));
      if(job.parts.size===count){
        const body=Buffer.concat(Array.from({length:count},(_,i)=>job.parts.get(i)));
        job.parts=null;
        fetch(new URL(paths[op],target),{method:'POST',body,headers:{'content-type':'application/json','x-material-shared':'1',origin:target.origin},signal:AbortSignal.timeout(120000),redirect:'error'})
          .then(async r=>{job.status=r.status;job.data=stripPaths(await r.json());})
          .catch(()=>{job.status=502;job.data={error:'后台处理未完成，请检查任务状态'};})
          .finally(()=>{job.done=true;});
      }
    }
    return json(res,200,{accepted:true});
  };
}
