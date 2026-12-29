import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {sketchupBridgeStore} from '../lib/sketchup-bridge.mjs';

test('SketchUp bridge queues a project and reads completion results', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'material-sketchup-bridge-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const folder = path.join(root, 'sketchup-bridge');
  const bridge = sketchupBridgeStore(root, {folder});
  const queued = await bridge.queue({title:'商业走道模型', components:[{name:'折板吊顶', quantity:1, dimensions:{width:620, length:1780, height:400}}]});
  assert.match(queued.requestId, /^[a-f0-9-]{36}$/);
  const requestPath = path.join(folder, 'request-' + queued.requestId + '.json');
  const request = JSON.parse(await fs.readFile(requestPath, 'utf8'));
  assert.equal(request.title, '商业走道模型');
  assert.equal(request.components[0].dimensions.width, 620);
  await fs.writeFile(path.join(folder, 'result-' + queued.requestId + '.json'), JSON.stringify({requestId:queued.requestId,status:'complete',modelPath:'C:/Users/asus/Desktop/商业走道模型.skp'}));
  const result = await bridge.result(queued.requestId);
  assert.equal(result.status, 'complete');
  assert.match(result.modelPath, /商业走道模型\.skp$/);
});
