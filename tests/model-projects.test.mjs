import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {modelProjectStore} from '../lib/model-projects.mjs';

test('model project saves editable components from an image edit task',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'material-model-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const store=modelProjectStore(root);
  const taskId='11111111-1111-4111-8111-111111111111';
  const project=await store.save({title:'商业走道 · 建模清单',sourceTaskId:taskId,resultImage:'/api/image-edits/'+taskId+'/result.jpg',components:[{name:'红色折板吊顶',type:'ceiling',dimensions:{width:620,length:1780,height:400},quantity:12,confirmed:true}]});
  assert.equal(project.components[0].name,'红色折板吊顶');
  assert.equal(project.components[0].dimensions.length,1780);
  assert.equal((await store.get(project.id)).components[0].confirmed,true);
  assert.equal((await store.list()).length,1);
});
