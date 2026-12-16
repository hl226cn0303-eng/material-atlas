import test from 'node:test';
import assert from 'node:assert/strict';
import {createShareServer} from '../lib/share-site.mjs';
import {editStore} from '../lib/image-edits.mjs';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
test('out of order, repeated edit chunks save two intact images once without exposing server paths',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'atlas-check-'));
  const store=editStore(root,{readImage:async s=>({buffer:Buffer.from(s.split(',')[1],'base64')})});
  let saves=0;
  const upstream=http.createServer(async(req,res)=>{
    assert.equal(req.url,'/api/image-edits');
    assert.equal(req.headers['x-material-shared'],'1');
    const parts=[];for await(const part of req)parts.push(part);
    saves++;
    const task=await store.create(JSON.parse(Buffer.concat(parts).toString()));
    res.writeHead(201,{'content-type':'application/json'});res.end(JSON.stringify(task));
  });
  const start=async server=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return 'http://127.0.0.1:'+server.address().port;
  };
  const share=createShareServer({upstream:await start(upstream)});
  t.after(async()=>{share.close();upstream.close();await fs.rm(root,{recursive:true,force:true});});
  const site=await start(share);
  const jpg=await fs.readFile(new URL('../public/demo-room.jpg',import.meta.url));
  const data='data:image/jpeg;base64,'+jpg.toString('base64');
  const body=Buffer.from(JSON.stringify({target:data,reference:data,request:'调整背景光线'}));
  const count=Math.ceil(body.length/32000);
  const prefix=site+'/api/transfer/edit/'+randomUUID()+'/'+count+'/';
  const send=i=>fetch(prefix+i,{method:'POST',body:body.subarray(i*32000,(i+1)*32000)});
  for(let i=count-1;i>=0;i--)assert.equal((await send(i)).status,200);
  await send(0);
  let result;
  for(let i=0;i<100;i++){
    result=await (await fetch(prefix+'result')).json();
    if(result.finished)break;
    await delay(20);
  }
  assert.equal(saves,1);
  assert.equal(result.data.status,'prepared');
  assert.equal(result.data.taskPath,undefined);
  for(const role of ['target','reference']){
    assert.equal(result.data.inputs[role].path,undefined);
    assert.ok(jpg.equals(await fs.readFile(path.join(root,result.data.id,role+'.jpg'))));
  }
});

test('a fifth search reclaims settled shared browser capacity and preserves earlier results',async t=>{
 const {createRun,getRun,closeRun}=await import('../lib/search-browser.mjs');
 const ids=[];
 t.after(async()=>Promise.all(ids.map(closeRun)));
 t.mock.method(globalThis,'fetch',async url=>Response.json({data:String(url).includes('/upload')?{url:'https://graph.baidu.com/s',sign:'example'}:{list:[{thumbUrl:'https://mms0.baidu.com/example.jpg'}]}}));
 for(let i=0;i<6;i++){
   const {id}=createRun(Buffer.from('image'),'',['baidu'],{shared:true});
   ids.push(id);
   for(let n=0;n<40&&getRun(id).state==='running';n++)await delay(10);
   assert.equal(getRun(id).panes[0].state,'ready');
 }
 assert.equal(getRun(ids[0]).panes[0].items.length,1);
});
