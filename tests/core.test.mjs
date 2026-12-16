import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePin,normalizeSource,pinImageUrl,parsePin,rankCase,cosine,validDataImage,pinterestUrl} from '../lib/core.mjs';
import {validBox} from '../lib/segmentation.mjs';
test('Pin links normalize; arbitrary hosts, redirects and credentials are rejected',()=>{
  assert.equal(normalizePin('https://au.pinterest.com/pin/123456789012/?x=1'),'https://www.pinterest.com/pin/123456789012/');
  for(const u of ['http://www.pinterest.com/pin/1234567/','https://pinterest.com.evil.example/pin/1234567/','https://127.0.0.1/pin/1234567/','https://www.pinterest.com/search/pins/?q=test','https://secret@www.pinterest.com/pin/1234567/','https://pin.it/abc'])assert.throws(()=>normalizePin(u));
});
test('image URL whitelist prevents arbitrary fetch and HTML metadata injection',()=>{
  assert.equal(pinImageUrl('https://example.com/test.jpg'),null);
  assert.equal(pinImageUrl('https://i.pinimg.com.evil.example/test.jpg'),null);
  assert.equal(pinImageUrl('https://secret@i.pinimg.com/test.jpg'),null);
  assert.ok(pinImageUrl('https://i.pinimg.com/736x/ab/cd/ef/test.jpg'));
  const item=parsePin('<meta content="Wood &amp; Stone" property="og:title"><meta property="og:image" content="https://i.pinimg.com/test.jpg">','https://www.pinterest.com/pin/1234567/');assert.equal(item.title,'Wood & Stone');
  assert.throws(()=>parsePin('<meta property="og:title" content="Room"><meta property="og:image" content="http://localhost/a.jpg">','x'));
});
test('ranking retains missing evidence and cannot invent image similarity',()=>{
  const item={title:'Oak wood',description:'Warm room',materials:['wood'],color:[100,120,130]};
  const result=rankCase(item,{materialId:'wood',color:[100,120,130],query:'wood'});assert.equal(result.dimensions[0].value,null);assert.equal(result.score,100);
  assert.equal(rankCase(item,{}).score,null);assert.equal(cosine([1,0],[1,0]),1);assert.equal(cosine([1,0],[]),null);
  const worse=rankCase({...item,materials:['tile'],color:[255,255,255]},{materialId:'wood',color:[100,120,130],query:'wood'});assert.ok(worse.score<result.score);
});
test('image validation refuses SVG and search query is encoded',()=>{
  assert.equal(validDataImage('data:image/svg+xml;base64,AAAA'),false);assert.equal(validDataImage('data:image/jpeg;base64,AAAA'),true);assert.equal(validDataImage('https://example.com/img.jpg'),false);assert.ok(pinterestUrl('wood & stone').endsWith('wood%20%26%20stone'));
});
test('four-provider sources preserve real origins and reject credentialed or lookalike links',()=>{
  for(const u of ['https://www.pinterest.com/pin/1234567/','https://huaban.com/pins/12345','https://graph.baidu.com/s?x=1','https://www.google.com/search?q=stone'])assert.equal(normalizeSource(u),u);
  for(const u of ['http://huaban.com/pins/1','https://huaban.com.evil.example/pins/1','https://secret@www.google.com/','https://localhost/','javascript:alert(1)'])assert.throws(()=>normalizeSource(u));
});
test('region coordinates cannot extend beyond the reference image or contain invalid values',()=>{
  assert.ok(validBox({x:.1,y:.2,w:.3,h:.4}));
  for(const b of [{x:1,y:0,w:.5,h:1},{x:0,y:0,w:0,h:.4},{x:NaN,y:.2,w:.3,h:.4},{x:-.1,y:0,w:.3,h:.4}])assert.ok(!validBox(b));
});
