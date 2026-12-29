import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
const connect=source.slice(source.indexOf('async function connectAccount'),source.indexOf('async function pollRun'));
function harness(check=async()=>false){
  const calls=[],mode={value:'auto'};
  const S={run:'current-run',runImage:'selected-image',transport:'service',searchSerial:7};
  const context=vm.createContext({S,$:()=>mode,window:{checkChrome:check,showChromeRequired:()=>calls.push('required'),showChromeSettings:()=>calls.push('settings')},
    searchImage:()=> 'selected-image',toast:()=>{},
    startSearch:async()=>{calls.push(['start',mode.value]);S.transport='chrome';S.run='chrome-run';},
    paneAction:async(id,action)=>calls.push([id,action.type]),
    api:()=>{throw Error('must never open a server-owned browser');}
  });
  vm.runInContext(connect,context);return {S,calls,mode,context};
}
test('missing local connector shows settings and preserves the existing search without opening a browser',async()=>{
  const h=harness();await h.context.connectAccount('huaban');
  assert.deepEqual(h.calls,['required','settings']);assert.equal(h.S.run,'current-run');
});
test('service login hands the same selection to the current browser connector and focuses its tab',async()=>{
  const h=harness(async()=>true);await h.context.connectAccount('huaban');
  assert.deepEqual(h.calls,[['start','chrome'],['huaban','focus']]);assert.equal(h.mode.value,'auto');
});
test('an existing browser search focuses its provider tab without a new handshake or run',async()=>{
  const h=harness(()=>{throw Error('must reuse existing run');});h.S.transport='chrome';
  await h.context.connectAccount('pinterest');assert.deepEqual(h.calls,[['pinterest','focus']]);
});
test('an old connection check cannot steal focus after the user selects a new image',async()=>{
  let release;const h=harness(()=>new Promise(resolve=>{release=resolve;}));
  const pending=h.context.connectAccount('pinterest');h.S.searchSerial++;release(true);await pending;
  assert.deepEqual(h.calls,[]);
});
