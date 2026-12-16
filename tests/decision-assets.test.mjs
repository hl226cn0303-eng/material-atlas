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

test('material decisions persist as reusable judgment records and legacy boards remain compatible',async t=>{
  const data=await mkdtemp(path.join(os.tmpdir(),'material-atlas-decisions-'));
  const port=await freePort();
  const child=spawn(process.execPath,['server.mjs','--port='+port,'--data='+data,'--image-auth=manual'],{cwd:path.resolve('.'),stdio:'ignore'});
  t.after(async()=>{child.kill();await rm(data,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+port;
  for(let i=0;i<50;i++){
    try{if((await fetch(base+'/api/health')).ok)break;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
    if(i===49)assert.fail('isolated material-atlas server did not start');
  }
  const payload={title:'判断资产测试',brief:'验证选择依据可复用',scene:'living',style:'warm',regions:[{id:'wall',name:'大堂墙面',materialId:'stone',confirmed:true,confirmedAt:'2026-12-12T08:00:00.000Z',note:'暖色石材方向',decisionReason:'纹理尺度适合大堂，预算在目标范围内。',tradeoffs:'需核实批次色差和交期。',confirmedBy:'项目设计负责人',outcome:'样板确认后质感符合预期。'}],savedIds:[],caseLinks:{wall:[]},theme:'paper'};
  const saved=await fetch(base+'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).then(r=>r.json());
  assert.match(saved.id,/^[a-f0-9-]{36}$/);
  const board=await fetch(base+'/api/boards/'+saved.id).then(r=>r.json());
  assert.deepEqual(Object.fromEntries(['decisionReason','tradeoffs','confirmedBy','confirmedAt','outcome'].map(key=>[key,board.regions[0][key]])),Object.fromEntries(['decisionReason','tradeoffs','confirmedBy','confirmedAt','outcome'].map(key=>[key,payload.regions[0][key]])));
  const legacy={...payload,title:'旧看板兼容',regions:[{id:'floor',name:'地面',materialId:'tile',confirmed:false,note:'旧数据'}],caseLinks:{floor:[]}};
  const legacySaved=await fetch(base+'/api/boards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(legacy)}).then(r=>r.json());
  const legacyBoard=await fetch(base+'/api/boards/'+legacySaved.id).then(r=>r.json());
  assert.deepEqual(Object.fromEntries(['decisionReason','tradeoffs','confirmedBy','confirmedAt','outcome'].map(key=>[key,legacyBoard.regions[0][key]])),{decisionReason:'',tradeoffs:'',confirmedBy:'',confirmedAt:'',outcome:''});
});
