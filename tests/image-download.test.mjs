import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {downloadGeneratedImage,publicImageAddress,imageLookup} from '../lib/image-download.mjs';
import {createImageProvider} from '../lib/image-provider.mjs';
import {editStore} from '../lib/image-edits.mjs';

const source=await sharp({create:{width:12,height:12,channels:3,background:'#aa8866'}}).png().toBuffer();
const fakeDownload=(bytes=source,status=200,headers={})=>(url,options,callback)=>{
  assert.equal(options.headers.Authorization,undefined);
  assert.equal(options.lookup,imageLookup);assert.equal(options.agent,false);
  const response=Readable.from([bytes]);response.statusCode=status;response.headers=headers;
  queueMicrotask(()=>callback(response));return new EventEmitter();
};

test('downloaded PNG is decoded and normalized to a persistable JPEG',async()=>{
  const result=await downloadGeneratedImage('https://images.example.com/result.png?signature=test',{requestImpl:fakeDownload()});
  const meta=await sharp(Buffer.from(result.split(',')[1],'base64')).metadata();
  assert.equal(meta.format,'jpeg');assert.equal(meta.width,12);
});

test('image downloads reject private and reserved network targets',async()=>{
  for(const address of ['127.0.0.1','10.1.2.3','169.254.169.254','172.20.1.1','192.168.1.1','100.64.1.1','0.0.0.0','224.0.0.1','::1','fc00::1','fe80::1','::ffff:127.0.0.1','2001:db8::1'])assert.equal(publicImageAddress(address),false,address);
  assert.equal(publicImageAddress('93.184.216.34'),true);
  assert.equal(publicImageAddress('2606:4700:4700::1111'),true);
  await new Promise(resolve=>imageLookup('localhost',{all:true},error=>{assert.ok(error);resolve();}));
  for(const url of ['http://images.example.com/a.png','https://127.0.0.1/a.png','https://[::1]/a.png','https://user:password@example.com/a.png','https://example.com:8443/a.png','file:///a.png']){
    await assert.rejects(downloadGeneratedImage(url,{requestImpl:()=>assert.fail('must not connect')}),{code:'IMAGE_DOWNLOAD_FAILED'});
  }
});

test('redirects and non-image responses are rejected without exposing URLs',async()=>{
  for(const requestImpl of [fakeDownload(source,302,{location:'http://localhost/private'}),fakeDownload(Buffer.from('<html>not an image</html>')),fakeDownload(source,200,{'content-length':String(33*1024*1024)})]){
    await assert.rejects(downloadGeneratedImage('https://images.example.com/a?signature=private-test',{requestImpl}),error=>error.code==='IMAGE_DOWNLOAD_FAILED'&&!error.message.includes('private-test'));
  }
  await assert.rejects(downloadGeneratedImage('https://images.example.com/a',{requestImpl:()=>{throw Error('private transport details');}}),error=>!error.message.includes('private transport details'));
});

test('URL-only provider response completes a task and saves a viewable result',async()=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'mirror-url-result-'));
  let posts=0,downloads=0;
  try{
    const generate=await createImageProvider({readCredential:async()=>'unit-test-credential',fetchImpl:async(url,options)=>{
      posts++;assert.equal(options.body.get('model'),'gpt-image-2');
      return Response.json({data:[{url:'https://images.example.com/result.png'}]});
    },downloadImage:async(url,options)=>{downloads++;return downloadGeneratedImage(url,{...options,requestImpl:fakeDownload()});}});
    const store=editStore(folder,{generateImage:generate,readImage:async value=>({buffer:Buffer.from(value.split(',')[1],'base64')})});
    const data='data:image/png;base64,'+source.toString('base64');
    const task=await store.create({title:'URL compatibility test',request:'Test wall edit',target:data,reference:data});
    const result=await store.generate(task.id);
    assert.equal(result.status,'generated');assert.equal(result.attempt.state,'complete');assert.ok(result.resultUrl);
    assert.equal((await sharp(await store.asset(task.id,'result.jpg')).metadata()).format,'jpeg');
    assert.equal(posts,1);assert.equal(downloads,1);
    const saved=await fs.readFile(path.join(folder,task.id,'task.json'),'utf8');
    assert.ok(!saved.includes('unit-test-credential'));assert.ok(!saved.includes('images.example.com'));
  }finally{await fs.rm(folder,{recursive:true,force:true});}
});
