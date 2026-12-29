import https from 'node:https';
import {lookup} from 'node:dns';
import {BlockList,isIP} from 'node:net';
import sharp from 'sharp';

const blocked=new BlockList();
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])blocked.addSubnet(ip,bits,'ipv4');
const globalV6=new BlockList();globalV6.addSubnet('2000::',3,'ipv6');
for(const [ip,bits] of [['2001::',23],['2001:db8::',32],['2002::',16]])blocked.addSubnet(ip,bits,'ipv6');
export function publicImageAddress(address){
  const family=isIP(address);
  return family===4?!blocked.check(address,'ipv4'):family===6&&globalV6.check(address,'ipv6')&&!blocked.check(address,'ipv6');
}
const failure=message=>Object.assign(new Error(message),{statusCode:502,code:'IMAGE_DOWNLOAD_FAILED'});
// Validate the addresses used by this connection, not a separate DNS preflight.
export function imageLookup(host,options,callback){
  lookup(host,{...options,all:true},(error,addresses)=>{
    if(error||!addresses?.length||addresses.some(x=>!publicImageAddress(x.address)))return callback(failure('出图服务返回的图片地址无法安全访问。'));
    if(options?.all)return callback(null,addresses);
    callback(null,addresses[0].address,addresses[0].family);
  });
}

export async function downloadGeneratedImage(value,{signal,requestImpl=https.get}={}){
  let url;
  try{url=new URL(value);}catch{}
  if(!url||url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!url.hostname.includes('.')||isIP(url.hostname)||url.hostname.startsWith('['))throw failure('出图服务返回的图片下载地址无效。');
  try{
    const downloadSignal=AbortSignal.any([AbortSignal.timeout(60000),...(signal?[signal]:[])]);
    const response=await new Promise((resolve,reject)=>{
      // Never send the generation API's Authorization header or follow redirects.
      const request=requestImpl(url,{agent:false,lookup:imageLookup,signal:downloadSignal,headers:{Accept:'image/*'}},resolve);
      request.on('error',reject);
    });
    const limit=32*1024*1024;
    if(response.statusCode!==200||Number(response.headers['content-length'])>limit){response.destroy();throw failure('图片已生成，但下载失败或文件过大。请先核对服务商记录，避免重复生成。');}
    const chunks=[];let size=0;
    for await(const chunk of response){
      if((size+=chunk.length)>limit){response.destroy();throw failure('生成图片超过接收上限。');}
      chunks.push(chunk);
    }
    const bytes=Buffer.concat(chunks);
    const source=sharp(bytes,{limitInputPixels:25_000_000});
    const meta=await source.metadata();
    if(!['jpeg','png','webp'].includes(meta.format))throw failure('下载的内容不是受支持的图片。');
    const normalized=await source.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:92}).toBuffer();
    return 'data:image/jpeg;base64,'+normalized.toString('base64');
  }catch(error){
    if(error.code==='IMAGE_DOWNLOAD_FAILED')throw error;
    // Transport errors can contain signed URLs. Do not expose their contents.
    throw failure('图片已生成，但下载或读取失败。请先查看服务商结果，避免重复生成。');
  }
}
