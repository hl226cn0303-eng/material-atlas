import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../public/studio.js',import.meta.url),'utf8');
import '../chrome-extension/native.js';
const context=vm.createContext({URL,MaterialNative:globalThis.MaterialNative});
vm.runInContext(source.slice(source.indexOf('function verifiedPane'),source.indexOf('function renderPanes')),context);

test('ZCOOL header ads and loading pages cannot produce a successful native image result',()=>{
  const p={id:'zcool',state:'ready',mode:'image',resultConfirmed:true,imageSubmitted:true,hasFrame:true,items:[{url:'https://www.zcool.com.cn/search/image?album=uploaded',image:'https://img.zcool.cn/community/banner.jpg'},{url:'https://www.zcool.com.cn/special/advert',image:'https://img.zcool.cn/community/promo.jpg'}]};
  const next=context.verifiedPane(p);assert.equal(next.state,'unconfirmed');assert.equal(next.resultConfirmed,false);assert.equal(next.hasFrame,false);assert.equal(next.uploadAttempted,true);assert.equal(next.items.length,0);
  assert.equal(p.state,'ready');
});

test('actual ZCOOL case links survive while lookalikes and banner links are discarded',()=>{
  const good={url:'https://www.zcool.com.cn/work/Z123.html',image:'https://img.zcool.cn/community/case.jpg'};
  const p={id:'zcool',state:'ready',items:[good,{...good,url:'https://www.zcool.com.cn.evil.test/work/Z123.html'},{...good,url:'https://www.zcool.com.cn/'}]};
  const next=context.verifiedPane(p);assert.equal(next.state,'ready');assert.equal(next.items.length,1);assert.equal(next.items[0].url,good.url);assert.equal(next.items[0].searchIndex,0);
});

test('explicit platform errors, authentication and other providers retain their actual state',()=>{
  for(const p of [{id:'zcool',state:'blocked'},{id:'zcool',state:'keyword',mode:'keyword'},{id:'google',state:'blocked'},{id:'baidu',state:'ready',items:[{}]}])assert.equal(context.verifiedPane(p),p);
});

test('removing ads preserves the original image index for collection and editing',async()=>{
  const p=context.verifiedPane({id:'zcool',state:'ready',items:[{url:'https://www.zcool.com.cn/special/ad'},{url:'https://www.zcool.com.cn/'},{url:'https://www.zcool.com.cn/work/Zcase.html',searchIndex:99}]});
  assert.equal(p.items.length,1);assert.equal(context.providerItemSource(p,0).index,2);
  const calls=[];
  const edit=vm.createContext({S:{run:'current-run',transport:'chrome',panes:[p]},providerItemSource:context.providerItemSource,window:{MaterialChrome:{call:async(command,payload)=>{calls.push({command,payload});return {image:'actual-case-image'};}}},toast:message=>{throw new Error(message);},useEditReference:item=>calls.push({item})});
  vm.runInContext(source.slice(source.indexOf('async function useProviderForEdit'),source.indexOf('function card')),edit);
  await edit.useProviderForEdit('zcool',0,{disabled:false});
  assert.equal(calls[0].payload.index,2);assert.equal(calls[1].item.image,'actual-case-image');assert.equal(calls[1].item.url,p.items[0].url);
});

for(const [id,url,link,image] of [
 ['pinterest','https://www.pinterest.com/lens-search/','https://www.pinterest.com/pin/123456789/','https://i.pinimg.com/a.jpg'],
 ['huaban','https://huaban.com/similar?bucket=public-image&key=example','https://huaban.com/pins/123456789','https://gd-hbimg-edge.huaban.com/b.jpg']
]){
 test(id+' accepts only uploaded image search cards and keeps the true original index',()=>{
   const p={id,state:'ready',mode:'image',imageSubmitted:true,resultConfirmed:true,url,items:[{image,url},{image,url:link},{image:'https://evil.example/a',url:link}]};
   const result=context.verifiedPane(p);
   assert.equal(result.items.length,1);assert.equal(context.providerItemSource(result,0).index,1);
   for(const override of [{url:new URL('/search?q=light',url).href},{state:'login_required'},{state:'blocked'},{mode:'keyword'},{mode:'pending'},{imageSubmitted:false},{resultConfirmed:false},{url:url+(url.includes('?')?'&':'?')+'q=light'},{url:new URL('/lens-search/text',url).href},{items:[]}]){
     const rejected=context.verifiedPane({...p,...override});
     assert.equal(rejected.resultConfirmed,false);assert.equal(rejected.items.length,0);
   }
 });
}
