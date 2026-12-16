import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
const opener=source.slice(source.indexOf('async function openProviderURL'),source.indexOf('function crop('));
function harness({transport='service',mode=transport==='service'?'service':'auto',image='current-image',runImage=image,run='current-run',connected=false,startError=false}={}){
  const calls=[],tabs=[],S={transport,runImage,run},nodes={'#browser-mode':{value:mode}};
  const window={checkChrome:async()=>connected,showChromeRequired:()=>calls.push({connectionRequired:true}),showChromeSettings:()=>calls.push({settings:true}),open:url=>{const tab={initial:url,opener:'original',closed:false,location:{replace:value=>{tab.final=value;}},close(){tab.closed=true;}};tabs.push(tab);return tab;},MaterialChrome:{call:async(command,payload)=>calls.push({command,payload})}};
  const context=vm.createContext({S,window,$:s=>nodes[s],searchImage:()=>image,siteUrl:p=>'/s/material-atlas'+p,encodeURIComponent,toast:message=>calls.push({toast:message}),startSearch:async()=>{calls.push({start:true});if(startError)throw new Error('start failed');S.run='new-run';S.runImage=image;}});
  vm.runInContext(opener,context);
  return {S,calls,tabs,open:()=>context.openProviderURL({id:'huaban',url:'https://huaban.com/search?q=old-keyword'})};
}
test('opening a service provider follows the current image run instead of a homepage or keyword URL',async()=>{
  const h=harness();await h.open();assert.equal(h.tabs.length,1);assert.equal(h.tabs[0].opener,null);assert.equal(h.tabs[0].final,'/s/material-atlas/search-launch.html?provider=huaban&run=current-run');assert.equal(h.calls.length,0);
});
test('opening after a changed image starts a new image search before opening results',async()=>{
  const h=harness({runImage:'previous-image'});await h.open();assert.equal(h.calls[0].start,true);assert.match(h.tabs[0].final,/run=new-run$/);
});
test('Chrome opens the exact uploading provider tab without creating a fresh homepage',async()=>{
  const h=harness({transport:'chrome',connected:true});await h.open();assert.equal(h.tabs.length,0);assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])),{command:'action',payload:{runId:'current-run',provider:'huaban',action:{type:'focus'}}});
});

test('an unconnected single-provider search stays in the board instead of opening an empty waiting page',async()=>{
  for(const mode of ['auto','chrome']){
    const h=harness({transport:'chrome',mode,connected:false});await h.open();
    assert.equal(h.tabs.length,0);assert.deepEqual(h.calls,[{connectionRequired:true}]);
  }
});
test('opening without an image or after a failed upload does not fall back to keyword search',async()=>{
  const empty=harness({image:null});await empty.open();assert.equal(empty.tabs.length,0);assert.ok(empty.calls[0].toast);
  const failed=harness({run:null,startError:true});await failed.open();assert.match(failed.tabs[0].final,/failed=1$/);assert.equal(failed.calls.at(-1).toast,'start failed');
});
