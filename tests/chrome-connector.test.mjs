import test from 'node:test';
import assert from 'node:assert/strict';
import {providers,studioURL,providerPage,publicThumbnail,resultState} from '../chrome-extension/policy.mjs';
import {normalizeReference} from '../lib/core.mjs';
test('original case links can be attributed without making a server request',()=>{
  assert.equal(normalizeReference('https://www.archdaily.com/123/example'),'https://www.archdaily.com/123/example');
  for(const value of ['javascript:alert(1)','https://127.0.0.1/','https://user:password@example.com/','https://a.local/'])assert.throws(()=>normalizeReference(value));
});
test('connector only accepts designated office website and provider hosts',()=>{
  assert.equal(studioURL('http://192.168.3.249:4177/?board=a'),true);
  assert.equal(studioURL('http://127.0.0.1:4180/s/material-atlas/?board=a'),true);
  for(const value of ['https://evil.example','http://localhost:8080','http://192.168.3.249.evil.example:4177/','http://localhost:4180/','http://localhost:4180/s/material-atlas-evil/','http://localhost:4180/other/','http://user:password@localhost:4177/'])assert.equal(studioURL(value),false);
  assert.equal(providerPage('baidu','https://graph.baidu.com/s'),true);
  assert.equal(providerPage('pinterest','https://www.pinterest.es/visual-search/'),true);
  assert.equal(providerPage('pinterest','https://www.pinterest.co.kr/'),true);
  assert.equal(providers.find(p=>p.id==='baidu').home,'https://graph.baidu.com/pcpage/index?tpl=pc');
  assert.equal(providerPage('baidu','https://baidu.com.evil.example/s'),false);
  assert.equal(publicThumbnail('https://img.zcool.cn/community/abc.jpg'),true);
  assert.equal(publicThumbnail('https://hbimg.huabanimg.com/abc.jpg'),true);
  assert.equal(publicThumbnail('https://gd-hbimg-edge.huaban.com/a.jpg'),true);
  assert.equal(publicThumbnail('https://gd-hbimg-edge.huaban.com.fake.test/a.jpg'),false);
  assert.equal(publicThumbnail('https://gimg2.baidu.com/img.jpg'),true);
  for(const value of ['https://127.0.0.1/a.jpg','http://i.pinimg.com/a.jpg','https://i.pinimg.com.evil.example/a.jpg'])assert.equal(publicThumbnail(value),false);
});
test('uploaded file or homepage images alone never prove successful image search',()=>{
  const p={id:'huaban',submitted:true},card={image:'https://gd-hbimg.huaban.com/img',url:'https://huaban.com/pins/32566890'};
  assert.equal(resultState(p,{url:'https://huaban.com/',items:[{}]}).state,'unconfirmed');
  assert.equal(resultState(p,{url:'https://huaban.com/search/image',items:[]}).state,'unconfirmed');
  assert.equal(resultState(p,{url:'https://huaban.com/search/image',items:[card]}).state,'ready');
  assert.equal(resultState(p,{url:'https://huaban.com/similar?bucket=public-image&key=example',items:[card]}).state,'ready');
  assert.equal(resultState(p,{login:true,items:[{}]}).state,'login_required');
  assert.equal(resultState(p,{blocked:true,items:[{}]}).state,'blocked');
  assert.equal(resultState({id:'google',submitted:true},{url:'https://www.google.com/search?q=stone',items:[{}]}).state,'unconfirmed');
  assert.equal(resultState({id:'google',submitted:true},{url:'https://www.google.com/search?udm=2&q=stone',items:[{}]}).state,'unconfirmed');
  assert.equal(resultState({id:'google',submitted:true},{url:'https://www.google.com/search?vsrid=example',items:[card]}).state,'ready');
});

test('only the exact HTTPS team dashboard is authorized',()=>{
 const origin='https://material-team--hl226-desktop-r4450nf.uua2a.ai';
 assert.equal(studioURL(origin+'/?board=example'),true);
 assert.equal(studioURL('https://106-55-7-68.sslip.io/?board=example'),true);
 assert.equal(studioURL('http://106-55-7-68.sslip.io/'),false);
 assert.equal(studioURL('https://106-55-7-68.sslip.io.evil.example/'),false);
 for(const url of [origin+'/another',origin+'.evil.example/',origin.replace('https:','http:'),'https://other.uua2a.ai/'])assert.equal(studioURL(url),false);
});

test('a lens button, the old feed, or keyword decorations do not confirm an upload',()=>{
 const p={id:'pinterest',submitted:true},items=[{url:'https://www.pinterest.com/pin/123456789/',image:'https://i.pinimg.com/123.jpg'}];
 for(const path of ['/','/search/pins/?q=interior&rs=visual','/login/','/search/pins/?visual_search=1','/lens-search/?q=light']){
  assert.equal(resultState(p,{url:'https://www.pinterest.com'+path,visualModal:true,items}).state,'unconfirmed');
 }
 const url='https://www.pinterest.com/lens-search/';
 assert.equal(resultState(p,{url,items:[{url,image:items[0].image}]}).state,'unconfirmed');
 assert.equal(resultState(p,{url,items}).state,'ready');
});
