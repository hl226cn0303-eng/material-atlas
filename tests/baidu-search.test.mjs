import test from 'node:test';
import assert from 'node:assert/strict';
import {searchBaiduWithFallback} from '../lib/baidu-search.mjs';

const buffer=Buffer.from('exact test crop');
const ready={id:'baidu',state:'ready',resultConfirmed:true,imageSubmitted:true,items:[{image:'https://mms0.baidu.com/it/test',url:'https://example.com/design'}]};
const rejected=async()=>{throw new Error('百度识图直连未返回有效的识图标识。');};

test('accepted direct results never start a fallback browser',async()=>{
  const result=await searchBaiduWithFallback(buffer,{direct:async bytes=>{assert.equal(bytes,buffer);return ready;},create:()=>assert.fail('unexpected browser')});
  assert.equal(result,ready);
});

test('rejected direct upload uses the exact crop in a single-provider background browser and closes it',async()=>{
  const closed=[],requests=[];let polls=0;
  const result=await searchBaiduWithFallback(buffer,{direct:rejected,create:async(...args)=>{requests.push(args);return {id:'fallback-run'};},refresh:async()=>({panes:[polls++?ready:{id:'baidu',state:'searching'}]}),wait:async()=>{},close:async id=>closed.push(id)});
  assert.deepEqual(requests,[[buffer,'',['baidu'],{forceBrowser:true}]]);
  assert.deepEqual(closed,['fallback-run']);assert.equal(result.resultConfirmed,true);assert.equal(result.diagnostic.channel,'backend_browser');assert.equal(result.hasFrame,false);
});

for(const state of ['blocked','login_required','error'])test(`background ${state} never becomes a successful image result`,async()=>{
  const closed=[];
  await assert.rejects(searchBaiduWithFallback(buffer,{direct:rejected,create:async()=>({id:'failed-run'}),refresh:async()=>({panes:[{...ready,state,message:'本人验证后重试'}]}),close:async id=>closed.push(id)}),/本人验证后重试/);
  assert.deepEqual(closed,['failed-run']);
});

test('unconfirmed or empty results time out and release the background run',async()=>{
  let time=0;const closed=[];
  await assert.rejects(searchBaiduWithFallback(buffer,{direct:rejected,create:async()=>({id:'empty-run'}),refresh:async()=>({panes:[{...ready,resultConfirmed:false,items:[]}]}),now:()=>time,timeoutMs:1000,wait:async()=>{time+=800;},close:async id=>closed.push(id)}),/等待超时/);
  assert.deepEqual(closed,['empty-run']);
});

test('a failed browser start never creates a false successful result',async()=>{
  await assert.rejects(searchBaiduWithFallback(buffer,{direct:rejected,create:async()=>{throw new Error('后台浏览器暂不可用');}}),/后台浏览器暂不可用/);
});
