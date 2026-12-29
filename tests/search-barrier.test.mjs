import test from 'node:test';
import assert from 'node:assert/strict';
import {searchBarrier,searchLoginPopup} from '../lib/search-barrier.mjs';
import {uploadImage,watchSearchNavigation,watchSearchPopups,readStatus} from '../lib/search-browser.mjs';
import {chooseSearchFile,confirmSearchFile} from '../chrome-extension/upload-page.mjs';

test('verification and access denials retain an actionable barrier instead of upload errors',()=>{
  for(const [provider,url,text,httpStatus] of [
    ['google','https://www.google.com/sorry/index','',200],
    ['huaban','https://huaban.com/','405：异常访问',405],
    ['huaban','https://huaban.com/','',403],
    ['huaban','https://huaban.com/','正在验证连接安全性，请勾选下方复选框。',200],
    ['google','https://www.google.com/search?udm=26','',429]
  ]){
    const b=searchBarrier({provider,url,text,httpStatus});
    assert.equal(b.state,'blocked');assert.match(b.message,/自己的浏览器/);
  }
  assert.equal(searchBarrier({provider:'pinterest',url:'https://www.pinterest.com/login/',text:''}).state,'login_required');
  assert.equal(searchBarrier({provider:'huaban',url:'https://huaban.com/',passwordVisible:true}).state,'login_required');
  assert.equal(searchBarrier({provider:'google',url:'https://www.google.com/search?udm=26',text:'登录 图片 关于 Google'}),null);
});

test('native image uploads perform only search confirmation after selecting the original image',async()=>{
  const buffer=Buffer.from('exact uploaded image');const order=[];
  const loc={evaluateAll:async()=>[]};
  const page={url:()=> 'https://huaban.com/',locator:()=>loc,waitForTimeout:async()=>{},evaluate:async(fn,arg)=>{
    if(fn===chooseSearchFile){assert.equal(arg.id,'huaban');assert.deepEqual(Buffer.from(arg.image.split(',')[1],'base64'),buffer);order.push('file');return {submitted:true,before:[]};}
    assert.equal(fn,confirmSearchFile);assert.equal(arg,'huaban');order.push('confirm');return {clicked:true};
  }};
  const p={id:'huaban',page};await uploadImage(p,buffer);
  assert.deepEqual(order,['file','confirm']);assert.equal(p.confirmClicked,true);assert.equal(p.imageSubmitted,true);
  assert.equal(p.resultConfirmed,false);assert.equal(p.state,'searching');
});

test('successful top-level verification replaces a stale HTTP access denial',async()=>{
  let listener;const mainFrame={};
  const p={id:'google',httpStatus:429,authorizing:true,page:{
    on:(event,fn)=>{assert.equal(event,'response');listener=fn;},mainFrame:()=>mainFrame,
    isClosed:()=>false,url:()=> 'https://www.google.com/imghp',
    locator:selector=>selector==='body'?{innerText:async()=> 'Google Images'}:{filter(){return this;},count:async()=>0}
  }};
  watchSearchNavigation(p);
  listener({request:()=>({isNavigationRequest:()=>false,frame:()=>mainFrame}),status:()=>200});
  assert.equal(p.httpStatus,429);
  listener({request:()=>({isNavigationRequest:()=>true,frame:()=>({})}),status:()=>200});
  assert.equal(p.httpStatus,429);
  listener({request:()=>({isNavigationRequest:()=>true,frame:()=>mainFrame}),status:()=>200});
  await readStatus(p);assert.equal(p.state,'needs_upload');assert.equal(p.httpStatus,200);
});

test('Huaban SSO popup is reported as login required instead of a stalled upload',async()=>{
  assert.equal(searchLoginPopup('huaban','https://auth.gaoding.com/login'),true);
  for(const url of ['http://auth.gaoding.com/login','https://auth.gaoding.com.evil.test/login','https://auth.gaoding.com/another','https://user:password@auth.gaoding.com/login'])assert.equal(searchLoginPopup('huaban',url),false);
  assert.equal(searchLoginPopup('pinterest','https://auth.gaoding.com/login'),false);
  for(const interactive of [false,true]){
    let onPopup,onClose,closed=false;
    const p={id:'huaban',page:{on:(event,fn)=>{assert.equal(event,'popup');onPopup=fn;}}};
    const popup={url:()=> 'https://auth.gaoding.com/login',close:async()=>{closed=true;},on:(event,fn)=>{assert.equal(event,'close');onClose=fn;}};
    watchSearchPopups(p,{interactive});await onPopup(popup);
    assert.equal(p.loginPopup,true);assert.equal(closed,!interactive);
    assert.equal(searchBarrier({provider:p.id,url:'https://huaban.com/',loginPopup:p.loginPopup}).state,'login_required');
    if(interactive){onClose();assert.equal(p.loginPopup,false);}
  }
});
