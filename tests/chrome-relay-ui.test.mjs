import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chromeRelay} from '../lib/chrome-relay.mjs';

const source=fs.readFileSync(new URL('../public/chrome.js',import.meta.url),'utf8');
const image='data:image/jpeg;base64,c2FtZS1jcm9w';
function dashboard(relay,{extension=false,team=false,href='http://localhost:4177/'}={}){
  const location=new URL(href);
  const listeners=new Map(),commands=[],events=[];
  const result={id:'fixture-run-123',state:'settled',panes:[{id:'huaban',state:'ready',imageSubmitted:true,resultConfirmed:true,url:'https://huaban.com/similar?bucket=fixture&key=crop',items:[{image:'https://hbimg.huaban.com/fixture.jpg',url:'https://huaban.com/pins/123'}]}]};
  const window={
    addEventListener(type,listener){listeners.set(type,[...(listeners.get(type)||[]),listener]);},
    dispatchEvent(event){events.push(event);for(const listener of listeners.get(event.type)||[])listener(event);},
    async fetch(url,options={}){
      if(url==='/api/chrome/diagnostics')return {ok:true,json:async()=>({received:true})};
      const operation=url.split('/').at(-1),body=options.body?JSON.parse(options.body):undefined;
      try{const value=await relay[operation](body);return {ok:true,json:async()=>value};}catch(e){return {ok:false,json:async()=>({error:e.message})};}
    },
    postMessage(message){
      if(!extension)return;
      commands.push(message);
      const value=message.command==='ping'?{connected:true,version:'1.4.1'}:message.command==='action'?result.panes[0]:message.command==='stop'?{closed:true}:result;
      queueMicrotask(()=>{for(const listener of listeners.get('message')||[])listener({source:window,origin:location.origin,data:{channel:'material-atlas-reply',requestId:message.requestId,result:value}});});
    }
  };
  if(team)window.MaterialShare={base:'',fetch:()=>{throw Error('unexpected relay use');}};
  vm.runInNewContext(source,{window,location,Date,Math,setTimeout,clearTimeout,AbortSignal,CustomEvent:class {constructor(type,{detail}){this.type=type;this.detail=detail;}}});
  return {window,commands,events,result,close(){window.dispatchEvent({type:'pagehide'});}};
}

test('preview delegates one unchanged crop to real bridge protocol and receives the same result links',async()=>{
  const relay=chromeRelay({waitMs:25}),chrome=dashboard(relay,{extension:true}),preview=dashboard(relay);
  try{
    assert.equal((await chrome.window.MaterialChrome.call('ping',{},10)).connected,true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal((await preview.window.MaterialChrome.call('ping',{},10)).bridge,'relay');
    const run=await preview.window.MaterialChrome.call('start',{image,query:'ceiling'});
    assert.deepEqual(run,chrome.result);
    const starts=chrome.commands.filter(x=>x.command==='start');assert.equal(starts.length,1);assert.equal(starts[0].payload.image,image);
    assert.equal((await preview.window.MaterialChrome.call('poll',{runId:run.id})).panes[0].url,run.panes[0].url);
    const focused=await preview.window.MaterialChrome.call('action',{runId:run.id,provider:'huaban',action:{type:'focus'}});
    assert.equal(focused.url,run.panes[0].url);
    await preview.window.MaterialChrome.call('stop',{runId:run.id});
    assert.ok(chrome.events.some(e=>e.type==='material-chrome-relay'&&e.detail.command==='start'));
    assert.ok(chrome.events.some(e=>e.type==='material-chrome-relay'&&e.detail.command==='poll'));
  }finally{preview.close();chrome.close();relay.close();}
});

test('preview cannot claim Chrome is connected when no Chrome page acknowledges the bridge',async()=>{
  const relay=chromeRelay({waitMs:25}),preview=dashboard(relay);
  try{await assert.rejects(preview.window.MaterialChrome.call('ping',{},5),/没有收到/);assert.equal(relay.status().available,false);}
  finally{preview.close();relay.close();}
});

test('LAN users can use the connector in their own Chrome without a host relay',async()=>{
  const relay=chromeRelay({waitMs:25}),lan=dashboard(relay,{extension:true,href:'http://192.168.1.10:4180/s/material-atlas/'});
  try{
    assert.equal((await lan.window.MaterialChrome.call('ping',{},10)).connected,true);
    assert.equal(relay.status().available,false);
    await lan.window.MaterialChrome.call('start',{image});
    assert.equal(lan.commands.find(x=>x.command==='start').payload.image,image);
  }finally{lan.close();relay.close();}
});

test('a team tab talks directly to its own extension and never borrows the server login',async()=>{
 const href='https://material-team--hl226-desktop-r4450nf.uua2a.ai/';
 const local=dashboard(null,{extension:true,team:true,href}),remote=dashboard(null,{team:true,href});
 try{
  assert.equal((await local.window.MaterialChrome.call('ping',{},50)).connected,true);
  await local.window.MaterialChrome.call('start',{image},50);
  assert.deepEqual(local.commands.map(x=>x.command),['ping','start']);
  await assert.rejects(remote.window.MaterialChrome.call('ping',{},10),/扩展响应/);
 }finally{local.close();remote.close();}
});
