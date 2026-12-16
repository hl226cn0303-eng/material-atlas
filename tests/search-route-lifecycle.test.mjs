import test from 'node:test';
import assert from 'node:assert/strict';
import {routeSearchRequest} from '../lib/search-browser.mjs';

function fixture({closed=false,url='https://graph.baidu.com/image.jpg',navigation=false,failContinue=false,failAbort=false}={}){
  const calls=[],frame={};
  const pane={id:'baidu',page:{isClosed:()=>false,mainFrame:()=>frame}};
  const route={request:()=>({url:()=>url,isNavigationRequest:()=>navigation,frame:()=>frame}),continue:async()=>{calls.push('continue');if(failContinue)throw new Error('Target page, context or browser has been closed');},abort:async()=>{calls.push('abort');if(failAbort)throw new Error('Target closed');}};
  return {calls,pane,run:{closed},route};
}

test('closing a search during request routing never leaves a rejected callback',async()=>{
  const h=fixture({failContinue:true,failAbort:true});
  await assert.doesNotReject(routeSearchRequest(h.route,h.pane,h.run));
  assert.deepEqual(h.calls,['continue','abort']);
});

test('a cancelled search aborts remaining requests without resuming them',async()=>{
  const h=fixture({closed:true,failAbort:true});
  await assert.doesNotReject(routeSearchRequest(h.route,h.pane,h.run));
  assert.equal(h.calls.includes('continue'),false);
});

test('request cancellation handling retains local-network and external-navigation restrictions',async()=>{
  const local=fixture({url:'http://127.0.0.1:4177/api/status'});
  await routeSearchRequest(local.route,local.pane,local.run);assert.deepEqual(local.calls,['abort']);
  const failedAbort=fixture({url:'http://127.0.0.1:4177/api/status',failAbort:true});
  await routeSearchRequest(failedAbort.route,failedAbort.pane,failedAbort.run);assert.equal(failedAbort.calls.includes('continue'),false);
  const external=fixture({url:'https://example.com/case',navigation:true});
  await routeSearchRequest(external.route,external.pane,external.run);assert.deepEqual(external.calls,['abort']);
  const image=fixture();await routeSearchRequest(image.route,image.pane,image.run);assert.deepEqual(image.calls,['continue']);
});
