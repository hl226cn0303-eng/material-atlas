import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createImageProvider,credentialStore,imageEndpointStore,normalizeGptImageEndpoint} from '../lib/image-provider.mjs';

test('image backend sends two ordered inputs to the fixed model and accepts base64 output',async()=>{
  let calls=0;
  const generate=await createImageProvider({readCredential:async()=>'unit-test-credential',fetchImpl:async(url,options)=>{
    calls++;assert.equal(url,'https://api.ppkey.cc/v1/images/edits');assert.equal(options.redirect,'error');
    assert.equal(options.body.get('model'),'gpt-image-2');assert.equal(options.body.get('prompt'),'only edit wall');
    const inputs=options.body.getAll('image[]');assert.deepEqual(inputs.map(f=>f.name),['target.jpg','reference.jpg']);
    assert.deepEqual(await Promise.all(inputs.map(f=>f.text())),['original','reference']);
    return Response.json({data:[{b64_json:Buffer.from('test-image-bytes').toString('base64')}]});
  }});
  const result=await generate({prompt:'only edit wall',target:Buffer.from('original'),reference:Buffer.from('reference')});
  assert.equal(result,'data:image/jpeg;base64,'+Buffer.from('test-image-bytes').toString('base64'));assert.equal(calls,1);
});

test('GPT Image 2 API base address persists and updates an existing connection',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mat-endpoint-'));
  try{
    const store=imageEndpointStore(dir);
    const endpointRef={value:await store.read()};
    assert.equal(endpointRef.value,'https://api.ppkey.cc/v1/images/edits');
    const requests=[];
    const generate=await createImageProvider({readCredential:async()=>'unit-test-credential',endpointRef,fetchImpl:async url=>{
      requests.push(url);
      return Response.json({data:[{b64_json:Buffer.from('test-image-bytes').toString('base64')}]});
    }});
    endpointRef.value=await store.write('https://images.example.com/v1');
    await generate({prompt:'test',target:Buffer.from('target'),reference:Buffer.from('reference')});
    assert.deepEqual(requests,['https://images.example.com/v1/images/edits']);
    assert.equal(await store.read(),endpointRef.value);
    assert.equal(normalizeGptImageEndpoint('https://images.example.com/v1/images/edits/'),endpointRef.value);
    assert.throws(()=>normalizeGptImageEndpoint('http://localhost:4177/v1'),{statusCode:400});
    assert.throws(()=>normalizeGptImageEndpoint('https://images.example.com/v1?key=example'),{statusCode:400});
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('credentialStore remembers and clears gpt-image-2 API key across restarts',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mat-cred-'));
  try{
    const store=credentialStore(dir);
    assert.equal(await store.read(),'');
    await store.write('unit-test-credential');
    assert.equal(await store.read(),'unit-test-credential');
    const generate=await createImageProvider({store,fetchImpl:async()=>Response.json({data:[{b64_json:Buffer.from('ok').toString('base64')}]})});
    assert.equal(typeof generate,'function');
    await store.clear();
    assert.equal(await store.read(),'');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('image backend never exposes credential, provider body, or transport error details',async()=>{
  assert.equal(await createImageProvider({readCredential:async()=>''}),undefined);
  for(const status of [401,403,429,500]){
    const generate=await createImageProvider({readCredential:async()=>'unit-test-credential',fetchImpl:async()=>new Response('private-provider-body',{status})});
    await assert.rejects(generate({target:Buffer.alloc(1),reference:Buffer.alloc(1),prompt:'test'}),error=>!error.message.includes('private-provider-body')&&!error.message.includes('unit-test-credential')&&!!error.statusCode);
  }
  const generate=await createImageProvider({readCredential:async()=>'unit-test-credential',fetchImpl:async()=>{throw new Error('private-transport-details');}});
  await assert.rejects(generate({target:Buffer.alloc(1),reference:Buffer.alloc(1),prompt:'test'}),error=>!error.message.includes('private-transport-details'));
});
