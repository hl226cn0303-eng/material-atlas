// Only the designated team and local studio pages can invoke the fixed set of commands.
const PRIVATE_LAN_HOST=/^(?:localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
if((['https://material-team--hl226-desktop-r4450nf.uua2a.ai','https://106-55-7-68.sslip.io'].includes(location.origin)&&location.pathname==='/')||location.protocol==='http:'&&PRIVATE_LAN_HOST.test(location.hostname)&&(location.port==='4177'||['4277','4278','4280'].includes(location.port)&&['localhost','127.0.0.1'].includes(location.hostname)&&location.pathname==='/'||location.port==='4180'&&location.pathname.startsWith('/s/material-atlas/'))){
  window.addEventListener('message',async event=>{
    if(event.source!==window||event.origin!==location.origin)return;
    const m=event.data;if(m?.channel!=='material-atlas-request'||typeof m.requestId!=='string'||!['ping','start','poll','action','stop','image'].includes(m.command))return;
    try{const result=await chrome.runtime.sendMessage({command:m.command,payload:m.payload});window.postMessage({channel:'material-atlas-reply',requestId:m.requestId,...result},location.origin);}
    catch{window.postMessage({channel:'material-atlas-reply',requestId:m.requestId,error:'Chrome 连接器已断开，请刷新材境页面。'},location.origin);}
  });
}
