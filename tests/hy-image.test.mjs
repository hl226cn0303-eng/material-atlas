import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {createImageProvider,imageModels,isImageModel} from '../lib/image-provider.mjs';
import {hyImageModel,hyImageEndpoint} from '../lib/hy-image.mjs';
import {editStore} from '../lib/image-edits.mjs';

const png=await sharp({create:{width:16,height:16,channels:3,background:'#284b42'}}).png().toBuffer();
const outputURL='http://hunyuan-image-tob-1258344703.cos.ap-guangzhou.myqcloud.com/test.png';
const success=(url=outputURL)=>({status:'succeeded',choices:[{delta:{type:'image',image:{url}},finish_reason:null}]});
const inputs={prompt:'图1为原图，图2为参考。只调整顶面，保留店招。',target:Buffer.from('target'),reference:Buffer.from('reference')};
const provider=fetchImpl=>createImageProvider({model:hyImageModel,readCredential:async()=>'unit-test-credential',fetchImpl});

test('HY replaces Seedream and uses the official local-edit messages contract',async()=>{
  assert.equal(imageModels[hyImageModel],'HY Image 3.5');
  assert.equal(isImageModel('doubao-seedream-5-5-261028'),false);
  const calls=[];
  const generate=await provider(async(url,options)=>{
    calls.push({url,options});
    if(calls.length===1){
      assert.equal(url,hyImageEndpoint);assert.equal(options.method,'POST');
      assert.equal(options.headers.Authorization,'Bearer unit-test-credential');
      const body=JSON.parse(options.body);
      assert.equal(body.model,hyImageModel);assert.equal(body.task_type,'image2image');
      assert.equal(body.generation_mode,'single_local_edit');assert.equal(body.allow_auto_multi,false);
      assert.equal(body.generate_max_pixels,4194304);assert.equal(body.size,undefined);
      const message=body.messages[0];assert.equal(message.role,'user');
      assert.equal(message.content[0].text,inputs.prompt);
      assert.deepEqual(message.content.slice(1).map(x=>Buffer.from(x.image_url.url.split(',')[1],'base64').toString()),['target','reference']);
      return Response.json(success());
    }
    assert.equal(url,outputURL.replace('http:','https:'));
    assert.equal(options.method,'GET');assert.equal(options.headers,undefined);
    assert.equal(options.redirect,'error');assert.equal(options.signal,calls[0].options.signal);
    return new Response(png,{headers:{'Content-Type':'image/png'}});
  });
  assert.equal(await generate(inputs),'data:image/png;base64,'+png.toString('base64'));
  assert.equal(calls.length,2);
});

test('HY rejects unsuccessful and moderated HTTP 200 responses without downloading',async()=>{
  for(const body of [
    {...success(),status:'failed'}, {...success(),status:'cancelled'},
    {...success(),error:{message:'private-provider-body'}},
    {status:'succeeded',choices:[{delta:{type:'image',image:{url:outputURL}},finish_reason:'content_filter'}]},
    {status:'succeeded',choices:[]}
  ]){
    let calls=0;
    const generate=await provider(async()=>{calls++;return Response.json(body);});
    await assert.rejects(generate(inputs),error=>error.statusCode===502&&!error.message.includes('private-provider-body'));
    assert.equal(calls,1);
  }
});

test('HY downloads partial image deliveries but rejects unsafe, redirected or non-image results',async()=>{
  for(const url of ['https://127.0.0.1/private','http://localhost/file','https://example.com/file',
    'https://hunyuan-image-tob-1258344703.cos.ap-guangzhou.myqcloud.com.evil.example/a',
    'https://user:password@hunyuan-image-tob-1258344703.cos.ap-guangzhou.myqcloud.com/a',
    outputURL+':bad#fragment']){
    let calls=0;
    const generate=await provider(async()=>{calls++;return Response.json(success(url));});
    await assert.rejects(generate(inputs),{statusCode:502});assert.equal(calls,1);
  }
  for(const response of [new Response('redirect',{status:302}),new Response('<html>not image</html>'),
    new Response('too large',{headers:{'Content-Length':String(8*1024*1024+1)}})]){
    let calls=0;
    const generate=await provider(async()=>++calls===1?Response.json(success()):response);
    await assert.rejects(generate(inputs),{statusCode:502});
  }
  let calls=0;
  const partial=await provider(async()=>++calls===1?Response.json({...success(),status:'partial'}):new Response(png));
  assert.match(await partial(inputs),/^data:image\/png;base64,/);
});

test('HY service failures and transport errors never leak upstream bodies or signed URLs',async()=>{
  for(const status of [400,401,402,403,429,500]){
    const generate=await provider(async()=>new Response('private-provider-body',{status}));
    await assert.rejects(generate(inputs),error=>!!error.statusCode&&!/private-provider|unit-test-credential/.test(error.message));
  }
  let calls=0;
  const generate=await provider(async()=>{
    if(++calls===1)return Response.json(success());
    throw new Error('private-signed-url-details');
  });
  await assert.rejects(generate(inputs),error=>error.statusCode===502&&!error.message.includes('private-signed-url'));
});

test('HY complete adapter saves a valid image with correct model metadata and history recovery',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-hy-edit-'));
  try{
    const generate=await provider(async(url)=>url===hyImageEndpoint?Response.json(success()):new Response(png));
    const readImage=async image=>({buffer:await sharp(Buffer.from(image.split(',')[1],'base64')).jpeg().toBuffer()});
    const store=editStore(dir,{readImage});
    const image='data:image/png;base64,'+png.toString('base64');
    const task=await store.create({model:hyImageModel,target:image,reference:image,request:'只修改吊顶，保留店招'});
    const completed=await store.generate(task.id,{model:hyImageModel,overrideGenerator:generate});
    assert.equal(completed.attempt.state,'complete');assert.equal(completed.result.model,hyImageModel);
    assert.equal(completed.result.origin,'ai_generated');
    const saved=await store.asset(task.id,'result.jpg');assert.equal((await sharp(saved).metadata()).format,'jpeg');
    assert.equal((await editStore(dir,{readImage}).get(task.id)).result.model,hyImageModel);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('Qwen contract remains unchanged after replacing Seedream',async()=>{
  const generate=await createImageProvider({model:'qwen-image-3.0-pro',workspace:'llm-test',readCredential:async()=>'unit-test-credential',fetchImpl:async(url,options)=>{
    assert.equal(url,'https://llm-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/images/generations');
    const body=JSON.parse(options.body);assert.equal(body.prompt_extend,false);assert.equal(body.size,'auto');assert.equal(body.image.length,2);
    return Response.json({data:[{b64_json:png.toString('base64')}]});
  }});
  assert.equal(await generate(inputs),'data:image/png;base64,'+png.toString('base64'));
});
