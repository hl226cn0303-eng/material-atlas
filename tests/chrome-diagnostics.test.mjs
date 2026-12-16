import test from 'node:test';
import assert from 'node:assert/strict';
import {safeDiagnostic,diagnosticStore} from '../lib/chrome-diagnostics.mjs';
test('diagnostics discard page data and retain only enumerated search progress',()=>{
  const body={clientId:'d-test-12345678',connected:true,version:'1.2.0',command:'poll',unexpected:'discard-me',panes:[{id:'baidu',state:'needs_upload',url:'https://example.com/private',frame:'data:image/jpeg;base64,discard',message:'discard-page-text',items:[{title:'discard-page-text'}],diagnostic:{stage:'input_missing',inputCount:2,entryClicked:true,arbitrary:'discard-page-text'}}]};
  const result=safeDiagnostic(body),serialized=JSON.stringify(result);
  assert.equal(result.panes[0].stage,'input_missing');assert.equal(result.panes[0].resultCount,1);
  assert.equal(safeDiagnostic({...body,build:'20261118c'}).build,'20261118c');
  assert.equal(safeDiagnostic({...body,build:'arbitrary page data'}).build,null);
  for(const marker of ['discard','private','https:','data:image'])assert.equal(serialized.includes(marker),false);
  assert.equal(safeDiagnostic({...body,panes:[{id:'baidu',state:'arbitrary page text',diagnostic:{stage:'arbitrary page text'}}]}).panes[0].stage,null);
});
test('diagnostics expire, bound client count, and replace previous client reports',()=>{
  let time=0;const store=diagnosticStore({limit:2,ttl:100,now:()=>time});
  for(const n of [1,2,3])store.record({clientId:'d-test-1234567'+n});
  assert.deepEqual(store.list().map(x=>x.clientId),['d-test-12345673','d-test-12345672']);
  store.record({clientId:'d-test-12345672',version:'1.2.0'});assert.equal(store.list().length,2);assert.equal(store.list()[0].version,'1.2.0');
  time=101;assert.deepEqual(store.list(),[]);
});
