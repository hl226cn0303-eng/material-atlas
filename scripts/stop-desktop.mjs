import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runtime=path.join(root,'data','runtime');
try{
  const state=JSON.parse(await fs.readFile(path.join(runtime,'desktop-state.json'),'utf8'));
  if(state.service!=='material-atlas-desktop'||!Number.isInteger(state.pid))throw new Error('材境后台状态无效。');
  await fs.writeFile(path.join(runtime,'desktop-stop.json'),JSON.stringify({pid:state.pid}));
  for(let i=0;i<50;i++){
    await new Promise(r=>setTimeout(r,100));
    try{process.kill(state.pid,0);}catch{console.log('材境后台已停止。');process.exit(0);}
  }
  throw new Error('停止请求已发送，后台尚未退出。');
}catch(error){console.error(error.code==='ENOENT'?'材境后台尚未启动。':error.message);process.exitCode=1;}
