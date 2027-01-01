import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const freePort=()=>new Promise((resolve,reject)=>{
  const server=net.createServer();
  server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(error=>error?reject(error):resolve(port));});
});

const jsonFetch=(base,p,init)=>fetch(base+p,init).then(async r=>({status:r.status,body:await r.json().catch(()=>null)}));

test('openapi manifest, board optimistic locking and cost estimate work for native clients',async t=>{
  const data=await mkdtemp(path.join(os.tmpdir(),'material-atlas-team-api-'));
  const port=await freePort();
  const child=spawn(process.execPath,['server.mjs','--port='+port,'--data='+data,'--image-auth=manual'],{cwd:path.resolve('.'),stdio:'ignore'});
  t.after(async()=>{child.kill();await rm(data,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+port;
  for(let i=0;i<50;i++){
    try{if((await fetch(base+'/api/health')).ok)break;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
    if(i===49)assert.fail('isolated material-atlas server did not start');
  }

  // 1. OpenAPI 清单：iOS 建模依据
  const spec=await jsonFetch(base,'/api/openapi');
  assert.equal(spec.status,200);
  for(const route of ['/api/search/runs','/api/boards','/api/image-edits/{id}/generate','/api/cost/estimate'])assert.ok(spec.body.paths[route],route+' 应出现在 openapi 清单');

  // 2. 看板乐观锁：旧版本冲突 409，新版本正常保存
  const payload={title:'乐观锁测试',brief:'',scene:'living',style:'warm',regions:[{id:'wall',name:'墙面',materialId:'stone',confirmed:false,note:''}],savedIds:[],caseLinks:{wall:[]},theme:'paper'};
  const first=await jsonFetch(base,'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal(first.status,201);
  const conflict=await jsonFetch(base,'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,id:first.body.id,updatedAt:'2020-01-01T00:00:00.000Z'})});
  assert.equal(conflict.status,409);
  assert.equal(conflict.body.conflict.updatedAt,first.body.updatedAt);
  const latest=await jsonFetch(base,'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,id:first.body.id,updatedAt:first.body.updatedAt})});
  assert.equal(latest.status,201);
  const legacy=await jsonFetch(base,'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,id:first.body.id})});
  assert.equal(legacy.status,201,'不带基线版本时保持原有覆盖保存行为');

  // 3. 算价接口：材料 11㎡(含10%损耗)×100–200 + 人工 50–80/㎡
  const estimate=await jsonFetch(base,'/api/cost/estimate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    product:{name:'测试石材',materialId:'travertine',unit:'m2',priceLow:100,priceHigh:200,sourceType:'estimate',sourceNote:'人工估算依据',quoteDate:'2026-12-01'},
    cost:{area:10,lossPercent:10,laborLow:50,laborHigh:80,auxLow:0,auxHigh:0}
  })});
  assert.equal(estimate.status,200);
  assert.equal(estimate.body.estimate.subtotal.low,1600);
  assert.equal(estimate.body.estimate.subtotal.high,3000);
  assert.ok(estimate.body.estimate.warnings.some(x=>x.includes('其他费')),'未填的其他费应产生提醒');
});
