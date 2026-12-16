import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import '../public/cost-engine.js';
import {materialCatalog} from '../lib/material-catalog.mjs';
const C=globalThis.MaterialCost;
const quote=(more={})=>C.safeProduct({name:'测试报价（非市场价格）',materialId:'wood',unit:'m2',priceLow:100,priceHigh:120,quoteDate:'2026-11-18',sourceType:'supplier',sourceNote:'测试数据',...more});
const costs=(more={})=>C.safeCost({area:10,lossPercent:10,laborLow:20,laborHigh:30,auxLow:5,auxHigh:10,otherLow:0,otherHigh:0,...more});
test('material loss and packaging differ from net-area installation costs',()=>{
  const r=C.estimate(quote({packSize:3}),costs(),'2026-11-18');
  assert.equal(r.quantity,12);assert.equal(r.packages,4);
  assert.deepEqual(r.material,{low:1200,high:1440});
  assert.deepEqual(r.total,{low:1450,high:1840});assert.equal(r.complete,true);
});
test('blank is unknown, zero explicit, and known subtotal is not total',()=>{
  const c=costs({laborLow:' ',laborHigh:'',lossPercent:null});const r=C.estimate(quote(),c);
  assert.equal(c.laborLow,null);assert.equal(r.quantity,null);assert.equal(r.total,null);assert.deepEqual(r.subtotal,{low:50,high:100});
  const noQuote=C.estimate(null,costs());assert.equal(noQuote.total,null);assert.deepEqual(noQuote.subtotal,{low:250,high:400});
  assert.equal(C.price(quote({priceLow:null,priceHigh:null})),'待询价');
});
test('square feet, linear meters and pieces use explicit appropriate quantities',()=>{
  assert.equal(C.estimate(quote({unit:'ft2'}),costs({lossPercent:0})).quantity,107.639104);
  assert.equal(C.estimate(quote({unit:'lm',packSize:2}),costs({quantity:3})).quantity,4);
  assert.equal(C.estimate(quote({unit:'piece',packSize:4}),costs({quantity:9})).quantity,12);
  assert.equal(C.estimate(quote({unit:'piece'}),costs({quantity:3.1,lossPercent:0})).quantity,4);
  assert.equal(C.estimate(quote({unit:'lm'}),costs()).quantity,null);
  assert.equal(C.estimate(quote({unit:'m2',packSize:.1}),costs({area:.3,lossPercent:0})).quantity,.3);
});
test('invalid ranges, currencies, dates, provenance and packaging are rejected',()=>{
  for(const invalid of [{priceHigh:50},{priceHigh:null},{quoteDate:''},{sourceNote:''},{currency:'USD'},{quoteDate:'2026-02-30'},{validUntil:'2026-01-01'},{packSize:0},{unit:'piece',packSize:1.5},{sourceUrl:'javascript:alert(1)'},{sourceUrl:'https://user:pass@example.com/'}])assert.throws(()=>quote(invalid));
  assert.throws(()=>costs({lossPercent:101}));assert.throws(()=>costs({laborLow:9,laborHigh:8}));
  const r=C.estimate(quote({city:'北京',validUntil:'2026-11-19',sourceType:'estimate'}),costs({city:'上海'}),'2026-11-20');
  assert.ok(r.warnings.some(w=>w.includes('有效期')));assert.ok(r.warnings.some(w=>w.includes('地区')));assert.ok(r.warnings.some(w=>w.includes('人工估算')));
});
test('CSV handles BOM, quotes, CRLF and multiline; broken rows fail',()=>{
  assert.deepEqual(C.parseCSV('\uFEFFname,notes\r\n"A, B","line 1\nline ""2"""\r\n'),[{name:'A, B',notes:'line 1\nline "2"'}]);
  for(const csv of ['name,name\na,b','name,unit\na','name\n"a'])assert.throws(()=>C.parseCSV(csv));
});
test('catalog validates entire import and serializes concurrent writes; snapshots remain stable',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-cost-'));
  try{
    const db=await materialCatalog(dir);const p=await db.upsert(quote());const c=costs({selected:p});
    await assert.rejects(db.import([quote(),quote({name:'valid'}),{name:'invalid'}]));assert.equal(db.list().length,1);
    await Promise.all([db.upsert({...p,priceLow:200,priceHigh:200}),db.import([quote({name:'Other'})])]);
    assert.equal(db.list().length,2);assert.equal(c.selected.priceLow,100);
    const reopened=await materialCatalog(dir);assert.equal(reopened.list().find(x=>x.id===p.id).priceLow,200);assert.equal(reopened.list().length,2);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
