import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {chooseSearchFile} from '../chrome-extension/upload-page.mjs';
import {providers,resultState} from '../chrome-extension/policy.mjs';
import {providerUrl} from '../lib/search-browser.mjs';

const region=Uint8Array.from([255,216,0,68,175,122,11,255,217]);
class Transfer{constructor(){this.files=[];this.items={add:file=>this.files.push(file)};}}
class Input extends EventTarget{closest(){return null;}}
for(const id of ['pinterest','huaban']){
  test(id+' sends exact image bytes only to the search input, even when change resets its files',async()=>{
    const pin=id==='pinterest',fileSelector=pin?'#lens-file-upload':'[data-button-name="以图搜图弹窗"]';
    const label=pin?'Pinterest 镜头':'以图搜索';
    const input=new Input(),publish=new Input(),uploaded=[];
    input.addEventListener('change',()=>{uploaded.push(input.files[0]);input.files=[];});
    let opened=false;
    const opener={getAttribute:k=>k==='aria-label'?label:null,getBoundingClientRect:()=>({left:8,top:40,width:20,height:20}),click:()=>{opened=true;}};
    const document={
      images:[{src:'https://example.com/old.jpg'}],elementFromPoint:()=>opener,
      querySelectorAll(selector){
        if(selector.includes(fileSelector))return opened?[input]:[];
        if(selector.includes('input'))return [publish];
        return [opener];
      }
    };
    const context=vm.createContext({document,File,Event,DataTransfer:Transfer,HTMLInputElement:Input,atob,setTimeout:fn=>fn()});
    const choose=vm.runInContext('('+chooseSearchFile.toString()+')',context);
    const out=await choose(id,'data:image/jpeg;base64,'+Buffer.from(region).toString('base64'));
    assert.equal(out.submitted,true);assert.equal(out.before[0],document.images[0].src);
    assert.equal(uploaded.length,1);assert.equal(publish.files,undefined);
    assert.deepEqual(new Uint8Array(await uploaded[0].arrayBuffer()),region);
    assert.equal(uploaded[0].type,'image/jpeg');
    assert.equal(providerUrl(id,'text'),undefined);
    assert.equal(new URL(providers.find(p=>p.id===id).home).search,'');
    assert.notEqual(resultState({id,mode:'keyword',submitted:true},{items:[{}]}).state,'ready');
  });
}
