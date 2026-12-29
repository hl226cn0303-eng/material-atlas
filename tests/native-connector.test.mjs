import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

test('team connector only accepts new native cards from its own tab and refuses a text switch',async t=>{
  const tabs=new Map(),uploads=[],visits=[];
  let handle;
  const event={addListener(){}};
  const sender={url:'https://material-team--hl226-desktop-r4450nf.uua2a.ai/',tab:{id:50,windowId:1}};
  const image='data:image/jpeg;base64,AQID';
  const old='https://i.pinimg.com/old.jpg';
  globalThis.chrome={
    runtime:{onMessage:{addListener(fn){handle=fn;}},getManifest:()=>({version:'2.2.0'})},
    action:{onClicked:event},
    tabs:{
      onUpdated:event,onRemoved:event,
      async create({url,windowId,active}){assert.equal(windowId,sender.tab.windowId);assert.equal(active,false);const id=tabs.size+1;visits.push(url);tabs.set(id,{id,url,status:'complete'});return tabs.get(id);},
      async get(id){return tabs.get(id);},async remove(id){tabs.delete(id);},
      async update(id,{url}){visits.push(url);Object.assign(tabs.get(id),{url});}
    },
    scripting:{async executeScript({func,args,world}){
      assert.equal(world,'MAIN');
      const id=args[0],pin=id==='pinterest';
      if(func.name==='chooseSearchFile'){
        uploads.push([id,args[1]]);return [{result:{submitted:true,before:[old],stage:'file_selected'}}];
      }
      assert.equal(func.name,'');
      const url=pin?'https://www.pinterest.com/lens-search/':'https://huaban.com/similar?bucket=example&key=test';
      const items=Array.from({length:8},(_,i)=>pin?
        {url:'https://www.pinterest.com/pin/65432'+i+'/',image:'https://i.pinimg.com/img'+i+'.jpg'}:
        {url:'https://huaban.com/pins/65432'+i,image:'https://gd-hbimg-edge.huaban.com/img'+i+'.jpg'});
      items.unshift({image:old,url:'https://www.pinterest.com/pin/1234567/'},{image:items[0].image,url});
      return [{result:{url,items}}];
    }}
  };
  t.after(()=>{delete globalThis.chrome;});
  await import('../chrome-extension/worker.js');
  const call=(command,payload={},from=sender)=>new Promise(resolve=>handle({command,payload},from,resolve));
  const start=await call('start',{image,providers:['pinterest','huaban'],query:'never use this'});
  const runId=start.result.id;
  let state;
  for(let i=0;i<40;i++){
    state=(await call('poll',{runId})).result;
    if(state.state==='settled')break;
    await delay(80);
  }
  assert.deepEqual(visits,['https://www.pinterest.com/','https://huaban.com/']);
  assert.deepEqual(uploads.sort(),[['huaban',image],['pinterest',image]]);
  for(const p of state.panes){
    assert.equal(p.state,'ready',p.message);assert.equal(p.items.length,8);assert.equal(p.imageSubmitted,true);
    assert.ok(p.items.every(x=>x.image!==old));
    assert.match((await call('action',{runId,provider:p.id,action:{type:'keyword'}})).error,/图片/);
  }
  assert.ok((await call('poll',{runId},{...sender,tab:{id:51}})).error);
  assert.equal(visits.length,2);
  await call('stop',{runId});assert.equal(tabs.size,0);
});
