import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/pinterest-fallback.js';
const {pinURL,references,panesWithReferences,itemSource}=globalThis.MaterialPinterest;
const pin='https://www.pinterest.com/pin/123456789012/';
const google=items=>({id:'google',state:'ready',resultConfirmed:true,imageSubmitted:true,mode:'image',items});
const missing={id:'pinterest',state:'needs_upload',message:'无入口。',items:[],diagnostic:{stage:'entry_missing'}};
test('Pinterest sources accept canonical Pins and Google wrappers, exclude unsafe or unrelated links',()=>{
  assert.equal(pinURL(pin+'?x=1'),pin);
  assert.equal(pinURL('https://www.google.com/imgres?imgrefurl='+encodeURIComponent(pin)),pin);
  for(const url of ['https://pinterest.com.evil.test/pin/123456789/','https://user:pass@pinterest.com/pin/123456789/','http://pinterest.com/pin/123456789/','https://www.pinterest.com/','https://evil.test/?q='+pin,'https://www.google.com/search?q=wood'])assert.equal(pinURL(url),null);
});
test('Only confirmed visual matches become references, with original Google indices and deduplication',()=>{
  const g=google([{url:'https://example.com/'},{url:pin},{url:'https://www.google.com/url?url='+encodeURIComponent(pin)}]);
  const panes=[missing,g];const result=panesWithReferences(panes),p=result[0];
  assert.equal(p.state,'reference_ready');assert.equal(p.route,'pinterest_lens');assert.equal(p.items.length,1);assert.equal(p.imageSubmitted,false);assert.equal(p.hasFrame,false);
  assert.deepEqual(itemSource(p,0),{provider:'google',index:1});
  assert.equal(missing.state,'needs_upload');assert.equal(result[1],g);
  for(const override of [{state:'keyword'},{state:'searching'},{resultConfirmed:false},{imageSubmitted:false},{mode:'keyword'}])assert.deepEqual(references([{...g,...override}]),[]);
});
test('Native results and authentication take priority; absent references stay explicitly empty',()=>{
  for(const state of ['ready','login_required','blocked','keyword','searching']){
    const panes=[{...missing,state},google([{url:pin}])];assert.equal(panesWithReferences(panes),panes);
  }
  const p=panesWithReferences([missing,google([{url:'https://example.com/'}])])[0];
  assert.equal(p.state,'needs_upload');assert.equal(p.items.length,0);assert.match(p.message,/暂未发现/);
  assert.equal(panesWithReferences([missing,google([])])[0].message,p.message);
  assert.deepEqual(itemSource({id:'huaban',items:[{}]},0),{provider:'huaban',index:0});
});
