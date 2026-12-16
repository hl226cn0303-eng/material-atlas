import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runtime=path.join(root,'data','runtime');
await fs.mkdir(runtime,{recursive:true});
const lock=path.join(runtime,'desktop.lock');
const stateFile=path.join(runtime,'desktop-state.json');
const stopFile=path.join(runtime,'desktop-stop.json');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
try{await fs.mkdir(lock);}catch(error){
  if(error.code!=='EEXIST')throw error;
  const owner=Number(await fs.readFile(path.join(lock,'pid'),'utf8').catch(()=>0));
  if(owner&&alive(owner))process.exit(0);
  await fs.rm(lock,{recursive:true,force:true});await fs.mkdir(lock);
}
await fs.writeFile(path.join(lock,'pid'),String(process.pid));
let stopping=false;
const children=new Map(),attempts=new Map();
let snapshotQueue=Promise.resolve();
async function snapshot(){
  const value={service:'material-atlas-desktop',build:'20261214-team',pid:process.pid,updatedAt:new Date().toISOString(),children:[...children].map(([name,p])=>({name,pid:p.pid}))};
  snapshotQueue=snapshotQueue.catch(()=>{}).then(async()=>{await fs.writeFile(stateFile+'.tmp',JSON.stringify(value));await fs.rename(stateFile+'.tmp',stateFile);});
  await snapshotQueue.catch(()=>{});
}
async function launch(name,args){
  if(stopping)return;
  const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:'ignore'});
  const startedAt=Date.now();children.set(name,child);
  let handled=false;
  const recover=async()=>{
    if(handled)return;handled=true;
    if(children.get(name)===child)children.delete(name);
    await snapshot();if(stopping)return;
    const count=(Date.now()-startedAt>60000?0:(attempts.get(name)||0))+1;attempts.set(name,count);
    if(count<=5){await sleep(Math.min(1000*count,5000));await launch(name,args);}
  };
  child.once('error',recover);child.once('exit',recover);
  await snapshot();
}
async function health(){try{const r=await fetch('http://127.0.0.1:4277/api/health',{signal:AbortSignal.timeout(1500)});return r.ok&&(await r.json()).build==='20261214-team';}catch{return false;}}
// Manual authentication never reads saved credentials or environment keys.
await launch('web',['server.mjs','--image-auth=manual','--port=4277']);
for(let i=0;i<40&&!stopping;i++){if(await health())break;await sleep(500);}
if(await health())await launch('share',['scripts/share.mjs','--port=4280','--upstream=http://127.0.0.1:4277','--host=127.0.0.1','--base-path=']);
async function stop(){
  if(stopping)return;stopping=true;
  for(const child of children.values())child.kill();
  await fs.rm(lock,{recursive:true,force:true}).catch(()=>{});
  await snapshot();process.exit(0);
}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
// Only this supervisor consumes requests bearing its own PID. No unrelated
// process or browser is stopped, and the stop entry cannot trigger a restart.
let checkingStop=false;
setInterval(async()=>{
  if(checkingStop||stopping)return;checkingStop=true;
  try{const request=JSON.parse(await fs.readFile(stopFile,'utf8'));if(request.pid===process.pid){await fs.rm(stopFile,{force:true});await stop();}}catch{}finally{checkingStop=false;}
},1000);
// Keep monitoring without touching browser sessions or authentication material.
setInterval(()=>{if(!stopping)void snapshot();},15000);
