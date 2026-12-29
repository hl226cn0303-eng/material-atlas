// Tencent TokenHub Hy-Image-3.5: single synchronous image edit.
// Official contract: https://cloud.tencent.com/document/product/1823/135745
export const hyImageModel='hy-image-v3.5';
export const hyImageEndpoint='https://tokenhub.tencentmaas.com/v1/wand/hunyuan-image/generation';
const failure=message=>Object.assign(new Error(message),{statusCode:502});

export function hyImageRequest({prompt,target,reference,annotation,previous}){
  return {
    endpoint:hyImageEndpoint,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      model:hyImageModel,task_type:'image2image',generation_mode:'single_local_edit',
      allow_auto_multi:false,generate_max_pixels:4194304,
      messages:[{role:'user',content:[
        {type:'text',text:prompt},
        ...[target,reference,annotation,previous].filter(Boolean).map(bytes=>({
          type:'image_url',image_url:{url:'data:image/jpeg;base64,'+bytes.toString('base64')}
        }))
      ]}]
    })
  };
}

export async function hyImageResult(body,{fetchImpl,signal}){
  // A 200 response can still be a failed/cancelled/moderated generation.
  // Never surface provider error bodies or signed download URLs to the UI/logs.
  const choices=body?.choices;
  if(body?.error||!['succeeded','partial'].includes(body?.status)||!Array.isArray(choices)
    ||choices.some(choice=>choice.finish_reason&&!['stop'].includes(choice.finish_reason))){
    throw failure('HY Image 3.5 未交付图片，可能未通过审核或生成失败。请在腾讯云控制台查看记录。');
  }
  const image=choices.find(choice=>choice.delta?.type==='image'&&choice.delta.image?.url)?.delta.image;
  let url;
  try{url=new URL(image?.url);}catch{}
  // Only download public Tencent COS images returned by this provider.
  // No arbitrary proxy targets, redirects, API credentials or signed-URL logs.
  if(!url||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.port||url.hash
    ||! /^[a-z0-9][a-z0-9-]*\.cos\.[a-z0-9-]+\.myqcloud\.com$/i.test(url.hostname)){
    throw failure('HY Image 3.5 没有返回受支持的图片下载地址。');
  }
  url.protocol='https:';
  const response=await fetchImpl(url.href,{method:'GET',redirect:'error',signal});
  if(!response.ok){
    await response.body?.cancel();
    throw failure('HY Image 3.5 图片下载失败，请稍后查看任务或重新生成。');
  }
  const maxBytes=8*1024*1024;
  if(Number(response.headers.get('content-length'))>maxBytes){
    await response.body?.cancel();
    throw failure('HY Image 3.5 图片超过 8 MB 接收上限，请降低出图尺寸后重试。');
  }
  const chunks=[];let size=0;
  for await(const chunk of response.body){
    if((size+=chunk.length)>maxBytes)throw failure('HY Image 3.5 图片超过 8 MB 接收上限，请降低出图尺寸后重试。');
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  const type=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png'
    :bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg'
    :bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':null;
  if(!type)throw failure('HY Image 3.5 返回的内容不是有效图片。');
  return 'data:image/'+type+';base64,'+bytes.toString('base64');
}
