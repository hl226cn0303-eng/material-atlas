import fs from 'node:fs/promises';
import path from 'node:path';
import {hyImageModel,hyImageRequest,hyImageResult} from './hy-image.mjs';
import {downloadGeneratedImage} from './image-download.mjs';
export const defaultGptImageEndpoint='https://api.ppkey.cc/v1/images/edits';
export function normalizeGptImageEndpoint(value){
  let url;
  try{url=new URL(String(value||'').trim());}catch{}
  if(!url||url.protocol!=='https:'||!url.hostname.includes('.')||url.username||url.password||url.search||url.hash||url.port||url.hostname==='localhost'||/^[\d.]+$/.test(url.hostname)){
    throw Object.assign(new Error('请输入 HTTPS 图片 API 地址，例如 https://api.ppkey.cc/v1。'),{statusCode:400});
  }
  const base=url.pathname.replace(/\/+$/,'');
  if(!base||base==='/')throw Object.assign(new Error('API 地址需包含 /v1 或 /images/edits 路径。'),{statusCode:400});
  url.pathname=base.endsWith('/images/edits')?base:base+'/images/edits';
  return url.href;
}
export function imageEndpointStore(dataDir){
  const file=path.join(dataDir,'.image-endpoint.json');
  return {
    async read(){
      try{return normalizeGptImageEndpoint(JSON.parse(await fs.readFile(file,'utf8')).endpoint);}
      catch{return defaultGptImageEndpoint;}
    },
    async write(endpoint){
      const normalized=normalizeGptImageEndpoint(endpoint);
      await fs.mkdir(dataDir,{recursive:true});
      const tmp=file+'.tmp';
      await fs.writeFile(tmp,JSON.stringify({endpoint:normalized}),{encoding:'utf8'});
      await fs.rename(tmp,file);
      return normalized;
    }
  };
}
export const defaultImageModel='gpt-image-2';
export const imageModels=Object.freeze({
  [defaultImageModel]:'GPT Image 2',
  [hyImageModel]:'HY Image 3.5',
  'qwen-image-3.0-pro':'Qwen-Image 3.0 Pro'
});
export const qwenImageModel='qwen-image-3.0-pro';
export function isImageModel(model){return typeof model==='string'&&Object.hasOwn(imageModels,model);}

function imageRequest(model,workspace,{prompt,target,reference,annotation,previous},gptEndpoint){
  if(model===hyImageModel)return hyImageRequest({prompt,target,reference,annotation,previous});
  if(model===defaultImageModel){
    const form=new FormData();
    form.set('model',model);form.set('prompt',prompt);form.set('n','1');form.set('size','auto');form.set('quality','medium');form.set('output_format','jpeg');
    form.append('image[]',new Blob([target],{type:'image/jpeg'}),'target.jpg');
    form.append('image[]',new Blob([reference],{type:'image/jpeg'}),'reference.jpg');
    if(annotation)form.append('image[]',new Blob([annotation],{type:'image/jpeg'}),'annotation.jpg');
    if(previous)form.append('image[]',new Blob([previous],{type:'image/jpeg'}),'previous.jpg');
    return {endpoint:gptEndpoint,body:form,headers:{}};
  }
  const image=[target,reference,annotation,previous].filter(Boolean).map(bytes=>'data:image/jpeg;base64,'+bytes.toString('base64'));
  return {
    endpoint:'https://'+workspace+'.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations',
    body:JSON.stringify({model,prompt,image,response_format:'b64_json',n:1,size:'auto',prompt_extend:false}),
    headers:{'Content-Type':'application/json'}
  };
}
export const imageProviderStatus={state:'checking',model:'gpt-image-2',remembered:false,message:'正在检查出图认证配置。'};

export function credentialStore(dataDir){
  const file=path.join(dataDir,'.image-credential.json');
  return {
    async read(){
      try{
        const raw=JSON.parse(await fs.readFile(file,'utf8'));
        return typeof raw?.credential==='string'?raw.credential.trim():'';
      }catch{return '';}
    },
    async write(credential){
      await fs.mkdir(dataDir,{recursive:true});
      const tmp=file+'.tmp';
      await fs.writeFile(tmp,JSON.stringify({model:'gpt-image-2',credential:String(credential||'').trim(),updatedAt:new Date().toISOString()}),{encoding:'utf8',mode:0o600});
      await fs.rename(tmp,file);
    },
    async clear(){
      await fs.rm(file,{force:true}).catch(()=>{});
    }
  };
}

// Credentials can only come from the application's explicit connection flow.
// Never return, log, export, or expose credentials or provider error bodies.
async function websiteImageCredential(store){
  try{
    if(store){
      const saved=await store.read();
      if(saved){imageProviderStatus.remembered=true;return saved;}
    }
    return '';
  }catch{imageProviderStatus.state='credential_unavailable';imageProviderStatus.message='网站后台无法访问已配置的出图认证，请检查启动权限后重试。';return '';}
}

export async function createImageProvider({model=defaultImageModel,workspace='',store,readCredential,fetchImpl=fetch,endpointRef,downloadImage=downloadGeneratedImage}={}){
  if(!isImageModel(model))throw Object.assign(new Error('请选择支持的出图模型。'),{statusCode:400});
  if(model===qwenImageModel&&!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(workspace)){
    throw Object.assign(new Error('请输入阿里云百炼北京地域的业务空间 ID。'),{statusCode:400});
  }
  const isDefault=model===defaultImageModel;
  const credential=await (readCredential?readCredential():isDefault?websiteImageCredential(store):'');
  if(!credential){
    if(isDefault&&imageProviderStatus.state!=='credential_unavailable'){
      imageProviderStatus.state='not_configured';
      imageProviderStatus.remembered=false;
      imageProviderStatus.message='尚未配置出图认证。请在本机页面下方“连接出图服务”输入一次密钥（默认自动记住，重启无需再填）。';
    }
    return undefined;
  }
  if(isDefault){
    imageProviderStatus.state='configured';
    imageProviderStatus.message=imageProviderStatus.remembered?'gpt-image-2 已自动加载记住的密钥，可以直接开始修改成图。':'gpt-image-2 已配置，可以开始修改成图。';
  }
  let active=false;
  return async function generateImage({prompt,target,reference,annotation,previous}){
    if(active)throw Object.assign(new Error('已有一个成图任务正在处理，请稍后重试。'),{statusCode:429});
    active=true;
    try{
      const {endpoint,body:requestBody,headers}=imageRequest(model,workspace,{prompt,target,reference,annotation,previous},endpointRef?.value||defaultGptImageEndpoint);
      const signal=AbortSignal.timeout(540000);
      const response=await fetchImpl(endpoint,{method:'POST',headers:{...headers,Authorization:'Bearer '+credential},body:requestBody,redirect:'error',signal});
      if(!response.ok){
        const messages={400:'出图服务拒绝了请求。请核对模型开通状态、业务空间 ID（如适用）和输入图片。',401:'出图认证失败，请在本机页面重新输入有效密钥。',403:'当前出图账户没有访问该模型的权限。',402:'出图账户余额不足，请检查服务账户。',429:'出图服务繁忙或额度受限，请稍后重试。'};
        await response.body?.cancel();
        throw Object.assign(new Error(messages[response.status]||'出图服务返回 HTTP '+response.status+'，请先查看服务商记录再重试。'),{statusCode:response.status===429?429:502});
      }
      const chunks=[];let size=0;
      for await(const chunk of response.body){size+=chunk.length;if(size>32_000_000)throw Object.assign(new Error('出图结果超过接收上限，请重试。'),{statusCode:502});chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(new Error('出图服务返回了无法识别的结果。'),{statusCode:502});}
      if(model===hyImageModel)return await hyImageResult(body,{fetchImpl,signal});
      const image=body?.data?.[0]?.b64_json;
      if(!image&&typeof body?.data?.[0]?.url==='string')return await downloadImage(body.data[0].url,{signal});
      if(typeof image!=='string'||!image.length||image.length>12_000_000||!/^[A-Za-z0-9+/=\r\n]+$/.test(image))throw Object.assign(new Error(body?.data?.[0]?.url?'出图服务只返回了图片链接，请检查图片返回格式。':'出图服务没有返回有效图片，请先查看服务商记录。'),{statusCode:502});
      const type=model===qwenImageModel||body.data[0].output_format==='png'?'png':'jpeg';
      return 'data:image/'+type+';base64,'+image.replace(/[\r\n]/g,'');
    }catch(error){
      if(error.statusCode)throw error;
      if(['EACCES','EPERM'].includes(error.cause?.code||error.code))throw Object.assign(new Error('网站进程的出图网络权限被拦截，请通过本机“启动材境.cmd”启动网站后重试。'),{statusCode:502,code:'IMAGE_NETWORK_BLOCKED'});
      throw Object.assign(new Error(error.name==='TimeoutError'?'出图服务等待超时，请稍后重试。':'出图服务连接未完成，请检查网络后重试。'),{statusCode:502});
    }finally{active=false;}
  };
}
