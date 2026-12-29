import {spawn} from 'node:child_process';
import {access} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
export async function findChromeExecutable({platform=process.platform,home=homedir(),exists=access}={}){
  const candidates=platform==='win32'
    ? ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',path.join(home,'AppData','Local','Google','Chrome','Application','chrome.exe')]
    : ['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  for(const executable of candidates){try{await exists(executable);return executable;}catch{}}
  throw new Error('未找到 Chrome。请安装 Google Chrome 后重试。');
}
export function chromeLaunchURL(req,body,port=4177){
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress))throw new Error('此按钮只供主机使用。同事请在自己已登录的 Chrome 中打开看板链接。');
  const origin=req.headers?.origin;
  if(!origin||!['http://localhost:'+port,'http://127.0.0.1:'+port].includes(origin)||new URL(origin).host!==req.headers.host)throw new Error('请从本机材境页面打开 Chrome。');
  if(body.board!==undefined&&body.board!==null&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.board))throw new Error('看板标识无效。');
  return 'http://localhost:'+port+'/'+(body.board?'?board='+body.board:'');
}
export async function launchChrome(url){
  // Open a tab in the existing Chrome session; never request a new window.
  const executable=await findChromeExecutable();
  // This is the user's interactive browser window, so it must be visible.
  await new Promise((resolve,reject)=>{const child=spawn(executable,['--new-tab',url],{detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
  return {opened:true};
}
