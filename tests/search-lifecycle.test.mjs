import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
const lifecycle=source.slice(source.indexOf('async function closeSearchSession'),source.indexOf('async function connectAccount'));
const polling=source.slice(source.indexOf('async function pollRun'),source.indexOf("$('#search-all').onclick"));
const clearing=source.slice(source.indexOf("$('#rect-tool').onclick"),source.indexOf("$('#dropzone').onclick"));
const providers=['pinterest','huaban','baidu','google'].map(id=>({id}));
const expectedProviders=providers.map(p=>p.id);
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function harness({mode='auto',check=async()=>false,request}={}){
 const nodes=new Map();const $=key=>{if(!nodes.has(key))nodes.set(key,{value:key==='#browser-mode'?mode:'query',textContent:'',hidden:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},classList:{toggle(){},remove(){}}});return nodes.get(key);};
 const calls=[],renders=[],scheduled=[];let image='image-A';
 const S={searchSerial:0,run:null,transport:null,activeId:'a',regions:[{id:'a',name:'A',box:{}}],caseLinks:{},panes:[]};
 const context=vm.createContext({S,$,providers,window:{checkChrome:check,showChromeRequired(){$('#search-status').textContent='connect';},MaterialChrome:{call:async(command,payload)=>{calls.push({command,payload});return {id:'chrome-run',panes:[]};}}},clearTimeout(){},setTimeout(fn){scheduled.push(fn);return scheduled.length;},pollTimer:null,pointer:null,searchImage:()=>image,active:()=>S.regions.find(r=>r.id===S.activeId),query:()=> 'query',showResult(){},resetPanes(){S.panes=[];},updatePane(){},renderPanes(p){renders.push(p);},searchSummary:()=> 'summary',toast(text){$('#toast').textContent=text;},api:async(url,body,method)=>{calls.push({url,body,method});if(request)return request(url,body,method);return {id:'service-run',state:'settled',panes:[]};},renderSurfaces(){},scheduleDraft(){},draw(){},setTool(){}});
 vm.runInContext(lifecycle+polling+clearing,context);
 return {context,S,$,calls,renders,scheduled,image(value){image=value;},start:()=>context.startSearch(),stop:()=>context.stopRun(),poll:serial=>context.pollRun(serial),clear:()=>$('#clear-region').onclick()};
}
test('automatic mode submits the same selected image to all four providers without Chrome',async()=>{
 const h=harness();await h.start();
 assert.equal(h.S.run,'service-run');assert.equal(h.S.runRegionId,'a');assert.equal(h.S.transport,'service');
 const starts=h.calls.filter(x=>x.url==='/api/search/runs');
 assert.equal(starts.length,1);assert.equal(starts[0].body.image,'image-A');assert.equal(JSON.stringify(starts[0].body.providers),JSON.stringify(expectedProviders));
 assert.equal(h.calls.filter(x=>x.command==='start'||x.url==='/api/search/direct/baidu').length,0);
});

test('repeating a disconnected search replaces the old service run without opening Chrome',async()=>{
 const h=harness();let handoffs=0;
 h.context.window.openBoardInChrome=async()=>{handoffs++;};
 await h.start();await h.start();assert.equal(handoffs,0);
 assert.equal(h.calls.filter(x=>x.url==='/api/search/runs').length,2);
 assert.ok(h.calls.some(x=>x.url==='/api/search/runs/service-run'&&x.method==='DELETE'));
});

test('a Chrome startup failure switches to one service run with the same selection',async()=>{
 const h=harness({check:async()=>true});
 h.context.window.MaterialChrome.call=async()=>{throw new Error('bridge disconnected');};
 await h.start();assert.equal(h.S.transport,'service');assert.equal(h.S.run,'service-run');
 const requests=h.calls.filter(x=>x.url==='/api/search/runs');
 assert.equal(requests.length,1);assert.equal(requests[0].body.image,'image-A');
 assert.equal(JSON.stringify(requests[0].body.providers),JSON.stringify(expectedProviders));
});

test('each search refreshes the connection check instead of reusing a stale negative result',async()=>{
 const checks=[],h=harness({check:async force=>{checks.push(force);return checks.length>1;}});
 await h.start();await h.start();assert.deepEqual(checks,[true,true]);assert.equal(h.S.run,'chrome-run');assert.equal(h.calls.filter(x=>x.command==='start').length,1);
});

test('automatic mode uses the available Chrome connection and submits the selection image',async()=>{
 const h=harness({check:async()=>true});await h.start();assert.equal(h.S.transport,'chrome');assert.equal(h.S.run,'chrome-run');assert.equal(h.calls.find(x=>x.command==='start').payload.image,'image-A');assert.equal(h.calls.some(x=>x.url==='/api/search/runs'),false);
});
test('explicit Chrome mode remains explicit and never submits to another transport',async()=>{
 const h=harness({mode:'chrome'});await h.start();assert.equal(h.calls.length,0);assert.equal(h.$('#search-status').textContent,'connect');assert.equal(h.$('#search-all').attrs['aria-busy'],'false');
});
test('stop during handshake prevents a late connection from starting a search',async()=>{
 const check=deferred(),h=harness({check:()=>check.promise});const started=h.start();await h.stop();check.resolve(true);await started;assert.equal(h.calls.filter(x=>x.command==='start'||x.url==='/api/search/runs').length,0);assert.equal(h.calls.length,0);assert.equal(h.S.run,null);assert.equal(h.$('#search-all').attrs['aria-busy'],'false');
});
test('a newer selection starts while old handshake is pending and the older result is ignored',async()=>{
 const first=deferred(),second=deferred();let n=0;const h=harness({check:()=>n++?second.promise:first.promise});const a=h.start();h.image('image-B');const b=h.start();second.resolve(true);await b;first.resolve(true);await a;assert.equal(h.calls.filter(x=>x.command==='start').length,1);assert.equal(h.calls.find(x=>x.command==='start').payload.image,'image-B');
});
test('a stopped in-flight start disposes its late run without installing it',async()=>{
 const created=deferred();const h=harness({mode:'service',request:(url,body)=>body?created.promise:{}});const a=h.start();await h.stop();created.resolve({id:'late-run',panes:[]});await a;assert.equal(h.S.run,null);assert.ok(h.calls.some(x=>x.url.endsWith('/late-run')&&x.method==='DELETE'));
});
test('an error from a stale poll cannot overwrite a newer search status',async()=>{
 const response=deferred();const h=harness({mode:'service',request:()=>response.promise});h.S.run='old';h.S.transport='service';const a=h.poll(0);h.S.searchSerial=1;h.S.run='new';h.$('#search-status').textContent='new search';response.reject(new Error('old failure'));await a;assert.equal(h.$('#search-status').textContent,'new search');
});
test('clear removes the visible box even when an unlocated candidate is active',()=>{
 const h=harness();h.S.regions=[{id:'candidate',name:'candidate'},{id:'box',name:'wall',box:{x:0,y:0,w:1,h:1}}];h.S.activeId='candidate';h.S.caseLinks.box=['case'];h.clear();assert.equal(h.S.regions.length,1);assert.equal(h.S.regions[0].id,'candidate');assert.equal(h.S.activeId,null);assert.equal(h.S.caseLinks.box,undefined);
});
test('clear updates local selection immediately even when old task stop never replies',()=>{
 const h=harness({request:()=>new Promise(()=>{})});h.S.run='old';h.S.transport='service';h.clear();assert.equal(h.S.regions.length,0);assert.equal(h.S.run,null);assert.match(h.$('#toast').textContent,/已清除/);
});
test('whole image search starts explicitly even if automatic selection search is disabled',async()=>{
 const h=harness({mode:'service'});h.$('#auto-search').checked=false;h.$('#whole-tool').onclick();await Promise.resolve();assert.equal(h.S.activeId,null);assert.equal(h.calls.filter(x=>x.body?.image).length,1);
});

test('overlapping Chrome starts wait for the superseded run to close before creating a new one',async()=>{
 const created=deferred(),h=harness({check:async()=>true});let starts=0;const order=[];
 h.context.window.MaterialChrome.call=async(command,payload)=>{order.push(command);if(command==='start'){starts++;return starts===1?created.promise:{id:'second',panes:[]};}return {};};
 const first=h.start();await new Promise(resolve=>setImmediate(resolve));
 h.image('image-B');const second=h.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(starts,1);
 created.resolve({id:'first',panes:[]});await Promise.all([first,second]);assert.equal(starts,2);assert.equal(h.S.run,'second');assert.ok(order.indexOf('stop')<order.lastIndexOf('start'));
});

test('native searches submit only the current selection and provider ids, never descriptions',async()=>{
 for(const connected of [false,true]){
  const h=harness({check:async()=>connected});
  h.$('#search-query').value='not a valid substitute';
  await h.start();
  const start=h.calls.find(x=>x.command==='start'||x.url==='/api/search/runs');
  assert.deepEqual(JSON.parse(JSON.stringify(start.payload||start.body)),{image:'image-A',providers:expectedProviders});
 }
});

test('a late native result cannot overwrite a newer selection',async()=>{
 const h=harness(),response=deferred();h.S.run='old-run-123';h.S.transport='chrome';
 h.context.window.MaterialChrome.call=async()=>response.promise;
 const pending=h.poll(0);
 h.S.searchSerial=1;h.S.run='new-run-123';response.resolve({state:'settled',panes:[{id:'pinterest',state:'ready'}]});await pending;
 assert.equal(h.renders.length,0);
});

test('auto mode preserves direct Baidu searching/ready state when Chrome handshake completes',async()=>{
 const calls=[],panes=[{id:'pinterest',state:'idle'},{id:'huaban',state:'idle'},{id:'baidu',state:'idle'},{id:'google',state:'idle'}];
 const nodes=new Map();const $=key=>{if(!nodes.has(key))nodes.set(key,{value:key==='#browser-mode'?'auto':'query',textContent:'',hidden:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},classList:{toggle(){},remove(){}}});return nodes.get(key);};
 const S={searchSerial:0,run:null,transport:null,activeId:'a',regions:[{id:'a',name:'A',box:{}}],caseLinks:{},panes:[]};
 const context=vm.createContext({S,$,providers,window:{checkChrome:async()=>true,showChromeRequired(){},MaterialChrome:{call:async(command,payload)=>{calls.push({command,payload});return {id:'chrome-run',panes:[]};}}},clearTimeout(){},setTimeout(){return 1;},pollTimer:null,pointer:null,searchImage:()=> 'image-A',active:()=>S.regions[0],query:()=> 'query',showResult(){},resetPanes(){S.panes=panes.map(p=>({...p}));},updatePane(){},renderPanes(p){for(const item of p){const at=S.panes.findIndex(x=>x.id===item.id);if(at>=0)S.panes[at]=item;}},searchSummary:()=> 'summary',toast(){},api:async()=>({directId:'d1',pane:{id:'baidu',state:'ready',transport:'direct',items:[{image:'https://gimg2.baidu.com/a.jpg',url:'https://example.com'}]}}),renderSurfaces(){},scheduleDraft(){},draw(){},setTool(){}});
 vm.runInContext(lifecycle+polling,context);
 await context.startSearch();
 const baidu=S.panes.find(p=>p.id==='baidu');
 assert.equal(baidu.state,'ready');
 assert.equal(baidu.transport,'direct');
});

test('a failed progress read retries the same run and restores the recovered results',async()=>{
 let reads=0;
 const h=harness({mode:'service',request:async()=>{
  if(++reads===1)throw new Error('temporary interruption');
  return {state:'settled',panes:[{id:'huaban',state:'ready',resultConfirmed:true}]};
 }});
 h.S.run='service-run';h.S.transport='service';h.S.panes=[{id:'huaban',name:'花瓣',state:'opening'}];
 await h.poll(0);assert.equal(h.S.panes[0].state,'opening');assert.equal(h.scheduled.length,1);
 await h.scheduled.shift()();
 assert.equal(h.calls.filter(c=>c.url==='/api/search/runs/service-run').length,2);
 assert.equal(h.renders.at(-1)[0].state,'ready');assert.equal(h.scheduled.length,0);
});

test('persistent progress failure marks only waiting providers and stops retrying',async()=>{
 const h=harness({mode:'service',request:async()=>{throw new Error('connection lost');}});
 h.S.run='service-run';h.S.transport='service';
 h.S.panes=[{id:'huaban',name:'花瓣',state:'opening'},{id:'baidu',name:'百度',state:'ready'}];
 await h.poll(0);await h.scheduled.shift()();await h.scheduled.shift()();
 assert.deepEqual(h.S.panes.map(p=>p.state),['error','ready']);
 assert.equal(h.scheduled.length,0);assert.equal(h.$('#stop-search').hidden,true);
});
