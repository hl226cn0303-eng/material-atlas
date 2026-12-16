import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const runtime=path.join(root,'data','runtime');
const identity=createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0,24);
const port=4278, base='http://127.0.0.1:'+port;
const stateFile=path.join(runtime,'portable-state.json');
const stopFile=path.join(runtime,'portable-stop.json');
const lock=path.join(runtime,'portable.lock');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function health(){
  try{const r=await fetch(base+'/api/health',{signal:AbortSignal.timeout(1200),cache:'no-store'});const value=await r.json();return r.ok&&value.service==='material-atlas'&&value.portableId===identity?value:null;}catch{return null;}
}
async function loadState(){try{return JSON.parse(await fs.readFile(stateFile,'utf8'));}catch{return null;}}
async function available(){return new Promise(resolve=>{const s=net.createServer();s.once('error',()=>resolve(false));s.listen(port,'127.0.0.1',()=>s.close(()=>resolve(true)));});}
async function openBrowser(){
  const names=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',path.join(os.homedir(),'AppData/Local/Google/Chrome/Application/chrome.exe'),'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe'];
  let exe;for(const name of names){try{await fs.access(name);exe=name;break;}catch{}}
  const p=exe?spawn(exe,[base+'/'],{detached:true,stdio:'ignore',windowsHide:false}):spawn('explorer.exe',[base+'/'],{detached:true,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{p.once('error',reject);p.once('spawn',resolve);});p.unref();
}
async function stop(){
  const current=await health();
  if(!current){console.log('本文件夹的材境尚未运行。');return;}
  const state=await loadState();
  if(state?.identity!==identity||state.webPid!==current.pid)throw new Error('后台身份不一致，未停止任何进程。');
  await fs.writeFile(stopFile,JSON.stringify({identity,pid:state.pid}));
  for(let i=0;i<100;i++){if(!await health()&&!await loadState()){console.log('材境已停止，保存的数据仍在 app/data 中。');return;}await sleep(100);}
  throw new Error('停止请求已发送，但后台尚未退出。请稍后重试。');
}
async function start(){
  await fs.mkdir(runtime,{recursive:true});
  if(!await health()){
    if(!await available())throw new Error('4278 端口正在被另一个程序或另一份材境使用。请先停止另一份材境，然后再启动此文件夹。');
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'serve'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve);});child.unref();
    for(let i=0;i<90;i++){if(await health())break;await sleep(300);}
    if(!await health())throw new Error('材境未能启动。请检查文件是否已完整解压，或双击“检查运行环境.cmd”查看原因。');
  }
  if(!process.argv.includes('--no-browser'))await openBrowser();
  console.log('材境便携版已就绪：'+base+'/');
  console.log('关闭浏览器不会停止后台；使用完毕请双击“停止材境.cmd”。');
}
async function serve(){
  await fs.mkdir(runtime,{recursive:true});
  try{await fs.mkdir(lock);}catch(error){
    if(error.code!=='EEXIST')throw error;
    const owner=Number(await fs.readFile(path.join(lock,'pid'),'utf8').catch(()=>0));
    if(owner){try{process.kill(owner,0);return;}catch{}}
    await fs.rm(lock,{recursive:true,force:true});await fs.mkdir(lock);
  }
  await fs.writeFile(path.join(lock,'pid'),String(process.pid));
  const child=spawn(process.execPath,['server.mjs','--image-auth=manual','--host=127.0.0.1','--port='+port,'--portable-id='+identity],{cwd:root,windowsHide:true,stdio:'ignore'});
  let stopping=false;
  async function cleanup(){
    if(stopping)return;stopping=true;
    if(child.pid&&child.exitCode===null&&child.signalCode===null){
      await new Promise(resolve=>{
        const p=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
        p.once('error',resolve);p.once('exit',resolve);
      });
    }
    for(const f of [stateFile,stopFile])await fs.rm(f,{force:true}).catch(()=>{});
    await fs.rm(lock,{recursive:true,force:true}).catch(()=>{});
    process.exit(0);
  }
  child.once('error',cleanup);child.once('exit',cleanup);
  await fs.writeFile(stateFile,JSON.stringify({identity,pid:process.pid,webPid:child.pid,port,build:'20261216-portable'}));
  process.on('SIGINT',cleanup);process.on('SIGTERM',cleanup);
  let checking=false;
  setInterval(async()=>{
    if(checking||stopping)return;checking=true;
    try{const req=JSON.parse(await fs.readFile(stopFile,'utf8'));if(req.identity===identity&&req.pid===process.pid)await cleanup();}catch{}finally{checking=false;}
  },400);
}
async function doctor(){
  console.log('材境运行环境检查');
  console.log('内置 Node.js：'+process.version+' / '+process.arch);
  if(process.platform!=='win32'||process.arch!=='x64')throw new Error('此版本适用于 Windows 10/11 64 位电脑。');
  const sharp=(await import('sharp')).default;
  await sharp({create:{width:8,height:8,channels:3,background:'#e0d8c8'}}).jpeg().toBuffer();
  console.log('图片处理组件：正常');
  const ort=await import('onnxruntime-node');
  if(typeof ort.InferenceSession!=='function')throw new Error('本地模型运行组件不完整。');
  console.log('本地模型运行组件：正常');
  const state=await health();console.log(state?'后台：已启动':await available()?'后台：未启动，可以启动':'4278 端口已占用，请先停止另一份材境。');
  console.log('联网搜图受站点访问、登录和验证状态影响。改图请在页面中自行连接服务。');
}
try{
  const cmd=process.argv[2]||'start';
  if(cmd==='start')await start();else if(cmd==='serve')await serve();else if(cmd==='stop')await stop();else if(cmd==='doctor')await doctor();else throw new Error('未知操作。');
}catch(error){console.error(error.message);process.exitCode=1;}
