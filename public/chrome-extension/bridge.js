// Only the designated team, share and local studio pages can invoke the fixed set of commands.
const PRIVATE_LAN_HOST=/^(?:localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
const TEAM_HOST=/^(?:material-team--hl226-desktop-r4450nf\.uua2a\.ai|106-55-7-68\.sslip\.io)$/i;
const shareAllowed=location.protocol==='https:'&&TEAM_HOST.test(location.hostname)&&location.pathname==='/';
const localAllowed=location.protocol==='http:'&&PRIVATE_LAN_HOST.test(location.hostname)&&(location.port==='4177'||location.port==='4191'||(['4277','4280'].includes(location.port)&&['localhost','127.0.0.1'].includes(location.hostname))||(location.port==='4180'&&location.pathname.startsWith('/s/material-atlas/')));
if(shareAllowed||localAllowed){
  window.addEventListener('message',async event=>{
    if(event.source!==window||event.origin!==location.origin)return;
    const m=event.data;if(m?.channel!=='material-atlas-request'||typeof m.requestId!=='string'||!['ping','start','poll','action','stop','image'].includes(m.command))return;
    try{
      // Ask the actual worker, including for ping: an injected bridge alone
      // cannot prove the extension backend is running or report its version.
      const result=await chrome.runtime.sendMessage({command:m.command,payload:m.payload});
      if(!result||typeof result!=='object'||(!result.result&&!result.error))throw new Error('Missing worker response');
      window.postMessage({channel:'material-atlas-reply',requestId:m.requestId,...result},location.origin);
    }
    catch{window.postMessage({channel:'material-atlas-reply',requestId:m.requestId,error:'Chrome 连接器后台未就绪，请在扩展页重新加载后刷新魔镜。'},location.origin);}
  });
}
