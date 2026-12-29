import test from 'node:test';
import assert from 'node:assert/strict';
import {createSearchTab,focusSearchTab} from '../chrome-extension/tab-navigation.mjs';
test('search creates tabs only in the dashboard window and rejects a missing owner window',async()=>{
  const created=[],browser={tabs:{create:async options=>{created.push(options);return {id:10,...options};}},windows:{create(){throw Error('must not open windows');}}};
  const sender={tab:{windowId:27}};
  await createSearchTab(browser,sender,'https://huaban.com/');
  await focusSearchTab({...browser,tabs:{...browser.tabs,get:async()=>{throw Error('closed');}}},sender,9,'https://www.pinterest.com/');
  assert.deepEqual(created,[{url:'https://huaban.com/',active:false,windowId:27},{url:'https://www.pinterest.com/',active:true,windowId:27}]);
  assert.throws(()=>createSearchTab(browser,{tab:{}},'https://huaban.com/'),/窗口不可用/);
});
test('opening an existing result returns its tab to the dashboard window before focusing',async()=>{
  const calls=[],sender={tab:{windowId:27}};
  const browser={tabs:{get:async()=>({id:10,windowId:8}),move:async(id,options)=>calls.push(['move',id,options]),update:async(id,options)=>{calls.push(['update',id,options]);return {id,windowId:27};}},windows:{update:async(id,options)=>calls.push(['focus',id,options]),create(){throw Error('must not open windows');}}};
  await focusSearchTab(browser,sender,10,'https://huaban.com/');
  assert.deepEqual(calls,[['move',10,{windowId:27,index:-1}],['update',10,{active:true}],['focus',27,{focused:true}]]);
});
