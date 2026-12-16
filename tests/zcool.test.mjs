import test from 'node:test';
import assert from 'node:assert/strict';
import {providers,providerPage,imageResult,publicThumbnail,resultState} from '../chrome-extension/policy.mjs';
import {imageResultLocation} from '../lib/search-evidence.mjs';
import {normalizeSource} from '../lib/core.mjs';
import {safeDiagnostic} from '../lib/chrome-diagnostics.mjs';
import {chooseSearchFile} from '../chrome-extension/upload-page.mjs';
import vm from 'node:vm';

test('current providers include Pinterest; optional ZCOOL results still require a confirmed album',()=>{
  assert.deepEqual(providers.map(p=>p.id),['pinterest','huaban','baidu','google']);
  assert.match(providers[0].home,/^https:\/\/www\.pinterest\.com\//);
  for(const url of ['https://www.zcool.com.cn/','https://www.zcool.com.cn/search/content?word=stone','https://www.zcool.com.cn/search/image?word=stone','https://zcool.com.cn.evil.test/search/image?album=x']){
    assert.equal(imageResult('zcool',url),false);assert.equal(imageResultLocation('zcool',url),false);
  }
  const url='https://www.zcool.com.cn/search/image?album=example';
  assert.equal(imageResult('zcool',url),true);assert.equal(imageResultLocation('zcool',url),true);
  assert.equal(resultState({id:'zcool',submitted:true},{url,items:[]}).state,'unconfirmed');
  assert.equal(resultState({id:'zcool',submitted:true},{url,items:[{}]}).state,'unconfirmed');
  assert.equal(resultState({id:'zcool',submitted:true},{url,items:[{url:'https://www.zcool.com.cn/work/Zcase.html'}]}).state,'ready');
  assert.equal(providerPage('zcool','https://zcool.com.cn.evil.test/'),false);
  assert.equal(normalizeSource(url),url);
  for(const host of ['img.zcool.cn','imgoss.zcool.cn'])assert.equal(publicThumbnail('https://'+host+'/community/test.jpg'),true);
  assert.equal(publicThumbnail('https://img.zcool.cn.evil.test/test.jpg'),false);
  const diagnostic=safeDiagnostic({clientId:'d-example-test',panes:[{id:'zcool',state:'ready',resultCount:2}]});assert.equal(diagnostic.panes[0].id,'zcool');
});

test('ZCOOL upload selects only its observed search panel, leaving a publish input untouched',async()=>{
  let opened=false,publishTouched=false;
  const input={disabled:false,dispatchEvent(){},files:null};
  const publish={set files(v){publishTouched=true;}};
  const button={getBoundingClientRect:()=>({width:20,height:20}),click(){opened=true;}};
  const document={querySelector:selector=>selector==='.zcool-top-nav-search__upload-field input[type=file]'?(opened?input:null):publish,querySelectorAll:()=>[button]};
  class Transfer{constructor(){this.files=[];this.items={add:file=>this.files.push(file)};}}
  const context=vm.createContext({document,File,Event,DataTransfer:Transfer,Uint8Array,atob,setTimeout:fn=>{fn();return 0;}});
  const choose=vm.runInContext('('+chooseSearchFile.toString()+')',context);
  const result=await choose('zcool','data:image/jpeg;base64,AQID');
  assert.equal(result.submitted,true);assert.equal(result.entryClicked,true);assert.equal(input.files[0].name,'material-region.jpeg');assert.equal(publishTouched,false);
});
