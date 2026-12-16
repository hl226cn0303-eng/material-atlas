import {spawn,spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const node=spawnSync(process.execPath,['scripts/start-desktop.mjs','--no-browser'],{cwd:root,windowsHide:true,stdio:'ignore'});
if(node.status!==0)process.exit(1);
if(process.platform==='win32'){
  const connector=process.argv[2]||'uumit-connector.exe';
  const child=spawn(connector,['run','--headless','--json'],{cwd:root,windowsHide:true,detached:true,stdio:'ignore'});
  child.on('error',()=>{process.exitCode=2;});
  child.unref();
}