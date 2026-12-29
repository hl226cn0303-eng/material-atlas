import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const runtime=fs.readFileSync(new URL('../public/share-runtime.js',import.meta.url),'utf8');

test('shared progress recovers after gateway rate limiting without replaying writes',async()=>{
 let calls=0;const delays=[];const window={};
 const fetch=async()=>{calls++;return calls<3?new Response('',{status:429}):Response.json({state:'settled'});};
 vm.runInNewContext(runtime,{window,document:{querySelector:()=>null},fetch,AbortSignal,TextEncoder,Response,crypto,setTimeout:fn=>{delays.push(true);fn();}});
 const r=await window.MaterialShare.fetch('/api/search/runs/task',{cache:'no-store'});
 assert.equal(r.status,200);assert.equal(calls,3);assert.equal(delays.length,2);
 calls=0;await window.MaterialShare.fetch('/api/boards',{method:'POST',body:'{}'});assert.equal(calls,1);
});

test('thumbnail loading preserves at most two in-flight requests and drops obsolete search work',()=>{
 const studio=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
 const code=studio.slice(studio.indexOf('const thumbnailQueue='),studio.indexOf('function createPane'));
 const micro=[],timers=[];const S={searchSerial:7};
 const ctx=vm.createContext({S,queueMicrotask:fn=>micro.push(fn),setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout(){}});
 vm.runInContext(code+'\nglobalThis.load=loadSearchThumbnail;',ctx);
 const image=()=>({isConnected:true,listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},removeEventListener(){}});
 const pics=Array.from({length:4},image);for(const [i,img] of pics.entries())ctx.load(img,'image-'+i);
 micro.forEach(fn=>fn());assert.deepEqual(pics.map(p=>!!p.src),[true,true,false,false]);
 pics[0].listeners.load();timers.find(t=>t.ms===350).fn();assert.deepEqual(pics.map(p=>!!p.src),[true,true,true,false]);
 S.searchSerial=8;pics[1].listeners.load();timers.filter(t=>t.ms===350).at(-1).fn();assert.equal(pics[3].src,undefined);
});
