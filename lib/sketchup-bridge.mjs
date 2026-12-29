import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';

const clean = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function sketchupBridgeStore(root, options = {}) {
  // The SketchUp Ruby plugin runs on the user's machine and uses the system
  // temp directory. Keep the web service on that same IPC folder; using the
  // project data directory here makes the plugin appear permanently offline.
  const folder = options.folder || path.join(os.tmpdir(), 'material-atlas-sketchup-bridge');
  const init = fs.mkdir(folder, {recursive: true});
  const heartbeat = path.join(folder, 'heartbeat.json');
  const requestFile = id => path.join(folder, 'request-' + id + '.json');
  const resultFile = id => path.join(folder, 'result-' + id + '.json');
  return {
    async status() {
      await init;
      try {
        const data = JSON.parse(await fs.readFile(heartbeat, 'utf8'));
        const age = Date.now() - new Date(data.updatedAt).getTime();
        return {connected: Number.isFinite(age) && age >= 0 && age < 8000, ...data};
      } catch {
        return {connected: false, message: 'SketchUp 桥接插件未连接。'};
      }
    },
    async queue(project) {
      await init;
      const requestId = randomUUID();
      const request = {
        requestId,
        title: clean(project.title, 160) || '材境改图结果模型',
        components: Array.isArray(project.components) ? project.components : [],
        outputDir: clean(project.outputDir, 500),
        createdAt: new Date().toISOString()
      };
      const finalPath = requestFile(requestId);
      const tempPath = finalPath + '.tmp';
      await fs.writeFile(tempPath, JSON.stringify(request, null, 2), 'utf8');
      await fs.rename(tempPath, finalPath);
      return {requestId, queuedAt: request.createdAt};
    },
    async result(id) {
      await init;
      try { return JSON.parse(await fs.readFile(resultFile(id), 'utf8')); }
      catch { return {requestId: id, status: 'queued'}; }
    }
  };
}
