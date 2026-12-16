import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {editBrief,editBox,editStore,editService} from '../lib/image-edits.mjs';

test('edit briefs keep target and reference roles separate, with explicit user constraints',()=>{
  const b=editBrief({request:'只修改电视背景墙',borrow:'参考图的暖灰洞石',preserve:'保留电视与柜体',targetBox:{x:.2,y:.1,w:.4,h:.5},referenceBox:{x:0,y:0,w:.3,h:1},sourceUrl:'https://www.zcool.com.cn/work/example.html'});
  assert.match(b.prompt,/输入图1 target.jpg：待修改原图/);assert.match(b.prompt,/输入图2 reference.jpg：设计参考/);
  assert.match(b.prompt,/暖灰洞石/);assert.match(b.prompt,/保留电视与柜体/);assert.match(b.prompt,/20%, 10%/);
  assert.equal(b.model,'gpt-image-2');assert.equal(editService.available,false);
  assert.throws(()=>editBrief({request:' '}));
});

test('edit selection and attribution reject invalid coordinates, credentials and lookalike local URLs',()=>{
  assert.equal(editBox(null),null);
  for(const box of [{x:-.1,y:0,w:.2,h:.2},{x:0,y:0,w:1.2,h:.2},{x:0,y:0,w:0,h:.2},{x:NaN,y:0,w:.2,h:.2}])assert.throws(()=>editBox(box));
  for(const sourceUrl of ['javascript:alert(1)','https://user:password@example.com/','https://localhost/'])assert.throws(()=>editBrief({request:'测试',sourceUrl}));
});

test('edit tasks persist exact separate inputs, escape exports and label imported results honestly',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-edit-test-'));
  try{
    const calls=[];const store=editStore(dir,{readImage:async image=>{calls.push(image);return {buffer:Buffer.from(image)};}});
    const task=await store.create({target:'target-bytes',reference:'reference-bytes',targetMarked:'marked-target',request:'<script>test</script>',title:'测试改图'});
    assert.equal(task.status,'prepared');assert.deepEqual(calls,['target-bytes','reference-bytes','marked-target']);
    assert.equal((await store.asset(task.id,'target.jpg')).toString(),'target-bytes');
    assert.equal((await store.asset(task.id,'reference.jpg')).toString(),'reference-bytes');
    const html=(await store.asset(task.id,'brief.html')).toString();assert.match(html,/&lt;script&gt;test&lt;\/script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/尚未自动生成/);
    assert.equal((await store.list()).length,1);
    const imported=await store.importResult(task.id,'result-bytes');assert.equal(imported.status,'result_imported');assert.equal(imported.result.origin,'manual_import');assert.match(imported.resultUrl,/result.jpg$/);
    assert.equal((await store.get(task.id)).id,task.id);
    await assert.rejects(store.asset(task.id,'../task.json'));await assert.rejects(store.asset('../escape','target.jpg'));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('generation refuses an unconnected service without creating a fake result',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-edit-unavailable-'));
  try{
    const store=editStore(dir,{readImage:async image=>({buffer:Buffer.from(image)})});
    const task=await store.create({target:'original',reference:'reference',request:'只修改墙面'});
    assert.equal(store.service().available,false);
    await assert.rejects(store.generate(task.id),error=>error.statusCode===503&&error.code==='IMAGE_SERVICE_UNAVAILABLE');
    assert.equal((await store.get(task.id)).result,null);assert.equal((await store.get(task.id)).status,'prepared');
    await assert.rejects(store.asset(task.id,'result.jpg'));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('moved task stores save generated and imported results only in their current folder',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-edit-moved-'));
  try{
    const oldRoot=path.join(dir,'old'),newRoot=path.join(dir,'new');
    const options={readImage:async image=>({buffer:Buffer.from(image)}),generateImage:async()=>'generated-after-move'};
    const original=editStore(oldRoot,options);
    const task=await original.create({target:'original',reference:'reference',targetMarked:'marked',request:'修改吊顶'});
    await fs.rename(oldRoot,newRoot);
    const moved=editStore(newRoot,options),currentFolder=path.join(newRoot,task.id);
    const loaded=await moved.get(task.id);
    assert.equal(loaded.taskPath,path.join(currentFolder,'task.json'));
    assert.equal(loaded.inputs.target.path,path.join(currentFolder,'target.jpg'));
    assert.equal(loaded.inputs.targetMarked.path,path.join(currentFolder,'target-marked.jpg'));
    const generated=await moved.generate(task.id);
    assert.equal(generated.status,'generated');assert.equal(generated.result.origin,'ai_generated');
    assert.equal((await moved.asset(task.id,'result.jpg')).toString(),'generated-after-move');
    const imported=await moved.importResult(task.id,'imported-after-move');
    assert.equal(imported.status,'result_imported');
    const saved=JSON.parse((await moved.asset(task.id,'task.json')).toString());
    assert.equal(saved.taskPath,path.join(currentFolder,'task.json'));
    assert.equal(saved.inputs.reference.path,path.join(currentFolder,'reference.jpg'));
    await assert.rejects(fs.access(oldRoot));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('generation adapter receives separate inputs, prevents duplicate runs and preserves previous result on failure',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-edit-generation-'));
  try{
    let release,fail=false,received;
    const store=editStore(dir,{readImage:async image=>({buffer:Buffer.from(image)}),generateImage:async input=>{received=input;if(fail)throw new Error('provider failed');await new Promise(resolve=>{release=resolve;});return 'generated-result';}});
    const task=await store.create({target:'original',reference:'material-reference',request:'只修改墙面',targetBox:{x:.1,y:.1,w:.3,h:.3}});
    assert.equal(store.service().available,true);
    const running=store.generate(task.id);while(!release)await new Promise(resolve=>setTimeout(resolve,1));
    await assert.rejects(store.generate(task.id),error=>error.statusCode===409);release();
    const result=await running;assert.equal(received.model,'gpt-image-2');assert.equal(received.target.toString(),'original');assert.equal(received.reference.toString(),'material-reference');assert.deepEqual(received.targetBox,task.targetBox);
    assert.equal(result.result.origin,'ai_generated');assert.equal(result.status,'generated');assert.equal((await store.asset(task.id,'result.jpg')).toString(),'generated-result');
    fail=true;await assert.rejects(store.generate(task.id));assert.equal((await store.asset(task.id,'result.jpg')).toString(),'generated-result');assert.equal((await store.get(task.id)).status,'generated');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('a disconnected client can follow one background edit, including errors and restarts',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'material-follow-'));
  try{
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const store=editStore(dir,{readImage:async image=>({buffer:Buffer.from(image)}),generateImage:async()=>{await gate;return 'edited';}});
    const {id}=await store.create({target:'original',reference:'reference',request:'调整广场氛围'});
    assert.equal((await store.generate(id,{background:true})).attempt.state,'running');
    await assert.rejects(store.generate(id,{background:true}),err=>err.statusCode===409);
    assert.equal((await editStore(dir).get(id)).attempt.state,'failed');
    assert.equal((await store.get(id)).attempt.state,'running');
    release();
    async function done(){
      for(let i=0;i<200;i++){
        const task=await store.get(id);
        if(task.attempt.state!=='running')return task;
        await new Promise(r=>setTimeout(r,10));
      }
      assert.fail('job never finished');
    }
    assert.equal((await done()).attempt.state,'complete');
    await store.generate(id,{background:true,overrideGenerator:async()=>{throw new Error('internal details');}});
    const failed=await done();
    assert.equal(failed.attempt.state,'failed');
    assert.doesNotMatch(failed.attempt.message,/internal details/);
    assert.equal((await store.asset(id,'result.jpg')).toString(),'edited');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
