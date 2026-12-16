import {spawn} from 'node:child_process';
import {access} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
export function chromeLaunchURL(req,body,port=4177){
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress))throw new Error('此按钮只供主机使用。同事请在自己已登录的 Chrome 中打开看板链接。');
  const origin=req.headers?.origin;
  if(!origin||!['http://localhost:'+port,'http://127.0.0.1:'+port].includes(origin)||new URL(origin).host!==req.headers.host)throw new Error('请从本机材境页面打开 Chrome。');
  if(body.board!==undefined&&body.board!==null&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.board))throw new Error('看板标识无效。');
  return 'http://localhost:'+port+'/'+(body.board?'?board='+body.board:'');
}
export async function launchChrome(url){
  // Keep the board in its own window, using Chrome's normal signed-in profile.
  for(const executable of ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',path.join(homedir(),'AppData','Local','Google','Chrome','Application','chrome.exe')]){
    try{await access(executable);}catch{continue;}
    // This is the user's interactive browser window, so it must be visible.
    await new Promise((resolve,reject)=>{const child=spawn(executable,['--new-window',url],{detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
    return {opened:true};
  }
  throw new Error('未找到 Chrome。请复制当前看板地址，在已登录的 Chrome 中打开。');
}
