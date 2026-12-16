import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/chrome-ui.js',import.meta.url),'utf8');

test('share page detects Chrome and keeps automatic mode, including after opening setup',async()=>{
  const nodes=new Map(),created=[],commands=[];
  const node=key=>{if(!nodes.has(key))nodes.set(key,{value:key==='#browser-mode'?'auto':'',dataset:{},textContent:'',hidden:false,before(){},append(){},querySelector:node,closest:()=>node('label'),showModal(){this.open=true;},close(){this.open=false;}});return nodes.get(key);};
  const document={querySelector:node,createElement:tag=>{const n={...node('created-'+created.length),tag};created.push(n);return n;},body:{append(){}}};
  const window={MaterialShare:{url:p=>'/s/material-atlas'+p},MaterialChrome:{call:async command=>{commands.push(command);return {connected:true,version:'2.2.0'};}}};
  vm.runInNewContext(source,{document,window,Date});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(commands,['ping']);assert.equal(node('#browser-mode').value,'auto');
  assert.equal(await window.checkChrome(),true);assert.equal(created[0].dataset.connected,'true');
  await node('#chrome-open').onclick();assert.equal(node('#browser-mode').value,'auto');
  assert.equal(node('a[download]').href,'/s/material-atlas/chrome-extension.zip');
});

test('bridge rejects other share routes while allowing only the designated local share page',()=>{
  const source=fs.readFileSync(new URL('../chrome-extension/bridge.js',import.meta.url),'utf8');
  for(const [href,expected] of [['http://127.0.0.1:4180/s/material-atlas/',true],['http://localhost:4177/',true],['http://localhost:4180/unrelated',false],['http://evil.example:4180/s/material-atlas/',false]]){
    let listeners=0;const location=new URL(href);
    vm.runInNewContext(source,{location,window:{addEventListener(){listeners++;}}});
    assert.equal(listeners,expected?1:0,href);
  }
});
