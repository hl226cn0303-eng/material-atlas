import {spawn} from 'node:child_process';
import {createShareServer} from '../lib/share-site.mjs';
const child=spawn(process.execPath,['server.mjs','--image-auth=manual'],{stdio:'inherit',windowsHide:true});
let server;
const stop=()=>{server?.close();child.kill();};
process.on('SIGTERM',stop);process.on('SIGINT',stop);
child.on('exit',code=>{server?.close();process.exit(code??1);});
try{
  let ready=false;
  for(let attempt=0;attempt<50;attempt++){
    try{ready=(await fetch('http://127.0.0.1:4177/api/status',{signal:AbortSignal.timeout(1000)})).ok;}catch{}
    if(ready)break;
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  if(!ready)throw new Error('材境主服务未能启动。');
  const basePath=process.argv.find(value=>value.startsWith('--base-path='))?.slice(12)||'';
  server=createShareServer({basePath});server.requestTimeout=330000;
  server.listen(4180,'0.0.0.0',()=>console.log('材境发布版已启动，端口 4180。请通过带登录保护的 HTTPS 网关访问。'));
}catch(error){console.error(error.message);child.kill();process.exitCode=1;}
