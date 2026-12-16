import test from 'node:test';
import assert from 'node:assert/strict';
import {chromeRelay,localRelayRequest} from '../lib/chrome-relay.mjs';

const image='data:image/jpeg;base64,c2VsZWN0ZWQtcmVnaW9u';
const register=(relay,clientId='chrome-local-1')=>relay.register({clientId,version:'1.4.1'});
const turn=()=>new Promise(resolve=>setImmediate(resolve));

test('relay is restricted to same-origin loopback dashboards, including reads',()=>{
  const req={method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:4177',origin:'http://localhost:4177'}};
  assert.equal(localRelayRequest(req),true);
  assert.equal(localRelayRequest({...req,method:'GET',headers:{host:'127.0.0.1:4177'}}),true);
  for(const candidate of [
    {...req,socket:{remoteAddress:'192.168.3.22'}},
    {...req,headers:{host:'public.example',origin:'http://public.example'}},
    {...req,headers:{host:'localhost:4177',origin:'https://evil.test'}},
    {...req,headers:{host:'localhost:4177'}},
    {...req,headers:{...req.headers,'sec-fetch-site':'cross-site'}}
  ])assert.equal(localRelayRequest(candidate),false);
});

test('same selection traverses Chrome bridge and exact result URLs return without substitution',async()=>{
  const relay=chromeRelay({waitMs:30});register(relay);
  try{
    const taking=relay.take({clientId:'chrome-local-1'});
    const started=relay.call({command:'start',payload:{image,query:'wood',ignored:'must be discarded'}});
    const {commands}=await taking;assert.equal(commands.length,1);
    assert.deepEqual(commands[0].payload,{image,query:'wood'});
    const result={id:'run-12345678',state:'settled',panes:[{id:'huaban',resultConfirmed:true,url:'https://huaban.com/similar?bucket=case&key=selection',items:[{image:'https://hbimg.huaban.com/a.jpg'}]}]};
    relay.reply({clientId:'chrome-local-1',id:commands[0].id,result});
    assert.deepEqual(await started,result);
    const focus=relay.call({command:'action',payload:{runId:result.id,provider:'huaban',action:{type:'focus'}}});
    const focused=await relay.take({clientId:'chrome-local-1'});
    assert.deepEqual(focused.commands[0].payload,{runId:result.id,provider:'huaban',action:{type:'focus'}});
    relay.reply({clientId:'chrome-local-1',id:focused.commands[0].id,result:result.panes[0]});
    assert.equal((await focus).url,result.panes[0].url);
  }finally{relay.close();}
});

test('existing runs stay attached to their Chrome owner even after another dashboard connects',async()=>{
  const relay=chromeRelay();register(relay,'chrome-owner-1');
  try{
    const start=relay.call({command:'start',payload:{image}});
    const first=await relay.take({clientId:'chrome-owner-1'});
    relay.reply({clientId:'chrome-owner-1',id:first.commands[0].id,result:{id:'run-owner-123'}});await start;
    register(relay,'chrome-owner-2');
    const poll=relay.call({command:'poll',payload:{runId:'run-owner-123'}});
    const message=await relay.take({clientId:'chrome-owner-1'});
    assert.throws(()=>relay.reply({clientId:'chrome-owner-2',id:message.commands[0].id,result:{}}),/不属于/);
    relay.reply({clientId:'chrome-owner-1',id:message.commands[0].id,result:{id:'run-owner-123',panes:[]}});
    assert.equal((await poll).id,'run-owner-123');
  }finally{relay.close();}
});

test('missing, stale and unresponsive Chrome connections fail explicitly and release queued images',async()=>{
  let now=0;const relay=chromeRelay({now:()=>now,aliveMs:50,commandMs:15,waitMs:10});
  try{
    await assert.rejects(relay.call({command:'start',payload:{image}}),/尚未连接/);
    register(relay);const call=relay.call({command:'start',payload:{image}});
    await assert.rejects(call,/超时/);
    assert.deepEqual((await relay.take({clientId:'chrome-local-1'})).commands,[]);
    now=51;assert.equal(relay.status().available,false);
    await assert.rejects(relay.take({clientId:'chrome-local-1'}),/过期/);
  }finally{relay.close();}
});

test('relay accepts only fixed search commands and image data, never arbitrary URLs or scripts',async()=>{
  const relay=chromeRelay();register(relay);
  try{
    for(const body of [
      {command:'eval',payload:{script:'anything'}},
      {command:'start',payload:{image:'https://example.com/photo.jpg'}},
      {command:'action',payload:{runId:'run-12345678',provider:'huaban',action:{type:'navigate',url:'https://evil.test'}}},
      {command:'image',payload:{runId:'run-12345678',provider:'huaban',index:-1}},
      {command:'poll',payload:{runId:'../../private'}}
    ])await assert.rejects(relay.call(body));
    await turn();
  }finally{relay.close();}
});

test('thumbnail saturation leaves room for progress and stop commands',async()=>{
  const relay=chromeRelay();register(relay);
  const pending=[];
  try{
    const start=relay.call({command:'start',payload:{image}});
    const started=(await relay.take({clientId:'chrome-local-1'})).commands[0];
    const runId='run-gallery-123';relay.reply({clientId:'chrome-local-1',id:started.id,result:{id:runId}});await start;
    for(let index=0;index<20;index++)pending.push(relay.call({command:'image',payload:{runId,provider:'huaban',index}}).catch(()=>null));
    await assert.rejects(relay.call({command:'image',payload:{runId,provider:'huaban',index:20}}),/其他搜图操作/);
    const poll=relay.call({command:'poll',payload:{runId}});
    const batch=(await relay.take({clientId:'chrome-local-1'})).commands;
    const progress=batch.find(job=>job.command==='poll');assert.ok(progress);
    relay.reply({clientId:'chrome-local-1',id:progress.id,result:{id:runId}});
    assert.equal((await poll).id,runId);
  }finally{relay.close();await Promise.all(pending);}
});
