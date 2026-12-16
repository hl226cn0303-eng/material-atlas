import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const noBrowser=process.argv.includes('--no-browser');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function health(){try{const r=await fetch('http://127.0.0.1:4280/api/health',{signal:AbortSignal.timeout(1500)});const s=await r.json();return r.ok&&s.shared===true&&s.service==='material-atlas'&&s.build==='20261214-team';}catch{return false;}}
try{
  if(!await health()){
    const child=spawn(process.execPath,[path.join(root,'scripts','desktop-service.mjs')],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve);});child.unref();
    for(let i=0;i<40;i++){if(await health())break;await sleep(500);}
    if(!await health())throw new Error('材境后台尚未就绪。请检查 4280 端口是否被旧版本占用，或检查程序依赖。');
  }
  if(!noBrowser){
    const candidates=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',path.join(os.homedir(),'AppData','Local','Google','Chrome','Application','chrome.exe')];
    let executable;for(const candidate of candidates){try{await fs.access(candidate);executable=candidate;break;}catch{}}
    const child=executable?spawn(executable,['http://localhost:4280/'],{detached:true,stdio:'ignore',windowsHide:false}):spawn('explorer.exe',['http://localhost:4280/'],{detached:true,stdio:'ignore',windowsHide:true});
    child.once('error',()=>{});child.unref();
  }
  console.log('材境已就绪：http://localhost:4280/ （后台运行，关闭启动窗口不影响使用）');
}catch(error){console.error(error.message);process.exitCode=1;}
