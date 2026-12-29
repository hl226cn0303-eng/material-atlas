import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ui=fs.readFileSync(new URL('../public/chrome-ui.js',import.meta.url),'utf8');
const studio=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
const lifecycle=studio.slice(studio.indexOf('async function closeSearchSession'),studio.indexOf('async function connectAccount'));
const polling=studio.slice(studio.indexOf('async function pollRun'),studio.indexOf("$('#search-all').onclick"));
const providers=['pinterest','huaban','baidu','google'].map(id=>({id}));
const tick=()=>new Promise(resolve=>setImmediate(resolve));

async function harness({version=null,remote=false}={}){
  const nodes=new Map(),created=[],calls=[];
  let opens=0,scrolls=0,currentVersion=version;
  const node=key=>{
    if(!nodes.has(key))nodes.set(key,{value:key==='#browser-mode'?'auto':'materials',dataset:{},textContent:'',hidden:false,attrs:{},before(){},append(){},querySelector:node,closest:()=>node('label'),showModal(){this.open=true;},close(){this.open=false;},setAttribute(k,v){this.attrs[k]=v;},classList:{toggle(){}},scrollIntoView(){scrolls++;}});
    return nodes.get(key);
  };
  const document={querySelector:node,createElement(){const n=node('created-'+created.length);created.push(n);return n;},body:{append(){}}};
  const S={searchSerial:0,run:null,regions:[{id:'wall',name:'selected wall',box:{x:.1,y:.2,w:.3,h:.4}}],activeId:'wall',panes:[]};
  const window={fetch:async()=>({ok:false}),openBoardInChrome:async()=>{opens++;},MaterialChrome:{call:async(command,payload)=>{
    calls.push({command,payload});
    if(command==='ping'){if(!currentVersion)throw new Error('not connected');return {connected:true,version:currentVersion};}
    if(command==='start')return {id:'chrome-run',panes:[]};
    return {state:'settled',panes:[]};
  }}};
  const context=vm.createContext({S,providers,window,document,Date,location:new URL(remote?'http://192.168.1.10:4177/':'http://localhost:4177/'),$:node,clearTimeout(){},setTimeout(){return 1;},pollTimer:null,searchImage:()=> 'exact-selected-image',active:()=>S.regions[0],query:()=> 'materials',showResult(){},resetPanes(){S.panes=['pinterest','huaban','baidu','google'].map(id=>({id}));},updatePane(){},renderPanes(){},searchSummary:()=> 'summary',toast(){},api:async(url,body)=>{calls.push({url,body});return url==='/api/search/direct/baidu'?{pane:{id:'baidu'},directId:'direct-run'}:{id:'service-run',state:'settled',panes:[]};}});
  vm.runInContext(ui,context);await tick();
  vm.runInContext(lifecycle+polling,context);
  return {context,S,calls,node,dialog:created[3],banner:created[0],get opens(){return opens;},get scrolls(){return scrolls;},version(value){currentVersion=value;},start:()=>context.startSearch(),stop:()=>context.stopRun()};
}

for(const version of [null,'2.0.9','2.1.0','2.1.1','2.1.2','2.2.0','2.2.2','2.2.3','2.2.4','2.3.0','3.0.0']){
  test(`search remains in the board with connector ${version||'disconnected'}`,async()=>{
    const h=await harness({version});await h.start();await h.start();
    assert.equal(h.opens,0);assert.equal(h.scrolls,0);
    const searches=h.calls.filter(c=>c.command==='start');
    assert.equal(searches.length,['2.2.3','2.2.4','2.3.0','3.0.0'].includes(version)?2:0);
    for(const call of searches)assert.equal(call.payload.image,'exact-selected-image');
    const service=h.calls.filter(c=>c.url==='/api/search/runs');
    assert.equal(service.length,2-searches.length);
    for(const call of service){assert.equal(call.body.image,'exact-selected-image');assert.equal(call.body.providers.length,4);}
    assert.equal(h.calls.filter(c=>c.url==='/api/search/direct/baidu').length,searches.length);
    assert.equal(h.node('#search-all').attrs['aria-busy'],'false');
  });
}

test('old connectors with text fallbacks are rejected before starting a search',async()=>{
  const h=await harness({version:'2.1.0'});
  assert.equal(await h.context.window.checkChrome(),false);
  assert.equal(h.banner.dataset.connected,'true');assert.equal(h.banner.dataset.outdated,'true');
  assert.match(h.node('#chrome-description').textContent,/旧版/);
});

test('disconnect clears obsolete upgrade state and reconnect can search immediately',async()=>{
  const h=await harness({version:'2.0.9'});
  assert.equal(h.banner.dataset.outdated,'true');h.version(null);
  await h.start();assert.equal(h.banner.dataset.connected,'false');assert.equal(h.banner.dataset.outdated,'false');
  h.version('2.2.3');await h.start();assert.equal(h.S.run,'chrome-run');assert.equal(h.opens,0);
});

test('remote clients stay in automatic mode with a truthful disconnected status',async()=>{
  const h=await harness({remote:true});
  assert.equal(h.node('#browser-mode').value,'auto');assert.equal(h.banner.dataset.connected,'false');
  await h.start();assert.equal(h.opens,0);assert.equal(h.calls.filter(c=>c.url==='/api/search/runs').length,1);
});

test('connection settings never launch a separate Chrome window, including the former open button',async()=>{
  const h=await harness();await h.start();assert.equal(h.opens,0);
  await h.node('#chrome-open').onclick();assert.equal(h.opens,0);assert.equal(h.dialog.open,true);
});

test('stopping an in-flight connection check never opens Chrome or submits a late search',async()=>{
  const h=await harness();let release;
  h.context.window.checkChrome=()=>new Promise(resolve=>{release=resolve;});
  const pending=h.start();await h.stop();release(true);await pending;
  assert.equal(h.opens,0);assert.equal(h.calls.filter(c=>c.command==='start').length,0);assert.equal(h.S.run,null);
});
