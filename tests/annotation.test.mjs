import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {editStore} from '../lib/image-edits.mjs';
import {createImageProvider,imageModels} from '../lib/image-provider.mjs';

test('a marked screenshot can direct a new round without replacing the clean target or prior result',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'edit-annotation-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const readImage=async data=>({buffer:Buffer.from(data)});
  const store=editStore(root,{readImage});
  const first=await store.create({target:'room',reference:'style',request:'换吊顶'});
  await store.importResult(first.id,'clean');
  const next=await store.create({target:(await store.asset(first.id,'result.jpg')).toString(),reference:'style',annotation:'notes',request:''});
  const loaded=await store.get(next.id);
  assert.match(loaded.assets.annotation,/annotation\.jpg$/);
  assert.match(loaded.prompt,/输入图3/);
  assert.match((await store.asset(next.id,'brief.html')).toString(),/图3：修改要求图/);
  await store.generate(next.id,{model:'hy-image-v3.5',overrideGenerator:async args=>{
    assert.deepEqual([args.target,args.reference,args.annotation].map(x=>x.toString()),['clean','style','notes']);
    assert.match(args.prompt,/输入图3/);
    return 'new';
  }});
  assert.equal((await store.asset(first.id,'result.jpg')).toString(),'clean');
  assert.equal((await store.asset(next.id,'result.jpg')).toString(),'new');
});
for(const model of Object.keys(imageModels))test(model+' includes the separate annotation as input 3',async()=>{
  let sent;
  const run=await createImageProvider({model,workspace:'test',readCredential:async()=>true,fetchImpl:async(_,options)=>{
    const body=options.body;
    if(body instanceof FormData)sent=await Promise.all(body.getAll('image[]').map(f=>f.text()));
    else {
      const parsed=JSON.parse(body);
      const images=parsed.image||parsed.messages[0].content.slice(1).map(i=>i.image_url.url);
      sent=images.map(v=>Buffer.from(v.split(',')[1],'base64').toString());
    }
    return new Response(null,{status:400});
  }});
  await assert.rejects(run({target:Buffer.from('clean'),reference:Buffer.from('style'),annotation:Buffer.from('notes'),prompt:'按标注调整门头'}),err=>err.statusCode===502);
  assert.deepEqual(sent,['clean','style','notes']);
  await assert.rejects(run({target:Buffer.from('current'),reference:Buffer.from('shop'),annotation:Buffer.from('arrow'),previous:Buffer.from('original'),prompt:'恢复天花'}));
  assert.deepEqual(sent,['current','shop','arrow','original']);
});

test('restoration saves the original separately and keeps its role after switching models',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'restore-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store=editStore(dir,{readImage:async data=>({buffer:Buffer.from(data)})});
  const task=await store.create({target:'current',reference:'shops',annotation:'notes',previous:'old',restoreMode:'restore'});
  assert.match(task.prompt,/输入图4 previous/);
  assert.match((await store.asset(task.id,'brief.html')).toString(),/图4：修改前对照/);
  await store.generate(task.id,{model:'hy-image-v3.5',overrideGenerator:async options=>{
    assert.match(options.prompt,/必须将指定部位.*图4/);
    assert.equal(options.previous.toString(),'old');
    return 'done';
  }});
  const unmarked=await store.create({target:'current',reference:'shops',previous:'old',request:'还原天花'});
  assert.match(unmarked.prompt,/输入图3 previous/);
  assert.doesNotMatch(unmarked.prompt,/图4/);
});

test('old task title is insufficient without matching image evidence',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'legacy-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store=editStore(dir,{readImage:async data=>({buffer:Buffer.from(data)})});
  const p=await store.create({target:'old',reference:'ref',request:'换店面'});
  await store.importResult(p.id,'current');
  for(const target of ['current','other']){
    const child=await store.create({target,reference:'ref',annotation:'note',title:'局部修改 · '+p.id.slice(0,8)});
    assert.ok(!(await store.get(child.id)).legacyPrevious);
    const info=JSON.parse(await fs.readFile(child.taskPath,'utf8'));
    delete info.lineageVersion;
    await fs.writeFile(child.taskPath,JSON.stringify(info));
    assert.equal((await store.get(child.id)).legacyPrevious,target==='current'?p.assets.target:undefined);
  }
});

test('legacy annotated task resolves the prior clean target during generation',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'legacy-generate-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const readImage=async data=>({buffer:Buffer.from(data)});
  const store=editStore(root,{readImage});
  const first=await store.create({target:'red-ceiling-original',reference:'first-reference',request:'先完成一轮改图'});
  await store.importResult(first.id,'white-ceiling-current');
  const next=await store.create({
    target:'white-ceiling-current',
    reference:'second-reference',
    annotation:'天花效果保留之前的',
    request:'按图中标注要求修改',
    title:'局部修改 · '+first.id.slice(0,8)
  });
  const legacy=JSON.parse(await fs.readFile(next.taskPath,'utf8'));
  delete legacy.lineageVersion;
  await fs.writeFile(next.taskPath,JSON.stringify(legacy));
  let received;
  await store.generate(next.id,{overrideGenerator:async options=>{received=options;return 'restored-result';}});
  assert.equal(received.previous.toString(),'red-ceiling-original');
  assert.equal((await store.asset(next.id,'previous.jpg')).toString(),'red-ceiling-original');
  const saved=JSON.parse(await fs.readFile(next.taskPath,'utf8'));
  assert.equal(saved.inputs.previous.file,'previous.jpg');
  assert.equal(saved.previousSourceTaskId,first.id);
  assert.equal(saved.lineageVersion,1);
  assert.match(saved.prompt,/输入图4 previous/);
  assert.match(saved.prompt,/保留之前的/);
  assert.match((await store.asset(next.id,'brief.html')).toString(),/图4：修改前对照/);
});
