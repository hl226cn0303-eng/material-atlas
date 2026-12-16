(()=>{
  const button=document.getElementById('install-app');
  if(!button)return;
  const appRoot=new URL('./',document.currentScript.src);
  const standalone=matchMedia('(display-mode: standalone)');
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(navigator.userAgent);
  const embedded=/MicroMessenger|wxwork|DingTalk|Lark|; wv\)/i.test(navigator.userAgent);
  const macSafari=/Macintosh/.test(navigator.userAgent)&&/Safari/.test(navigator.userAgent)&&!/Chrom|Edg/.test(navigator.userAgent);
  let promptEvent=null;
  const hideInstalled=()=>{button.hidden=standalone.matches||navigator.standalone===true;};
  hideInstalled();
  standalone.addEventListener?.('change',hideInstalled);
  if('serviceWorker' in navigator&&isSecureContext){
    navigator.serviceWorker.register(new URL('sw.js',appRoot),{scope:appRoot.pathname,updateViaCache:'none'}).catch(()=>{button.title='安装服务暂未准备好，请稍后刷新';});
  }
  function instructions(){
    const dialog=document.createElement('dialog');
    dialog.className='install-dialog';
    dialog.innerHTML='<div class="dialog-heading"><h2>安装材境</h2><button class="close-dialog" aria-label="关闭">×</button></div><ol></ol><p>不安装也可以使用。下次使用前，先双击文件夹内的“启动材境.cmd”。</p>';
    const steps=!isSecureContext?['请打开团队提供的 HTTPS 地址。']:
      embedded?['点击右上角的菜单，选择在浏览器中打开。',ios?'在 Safari 中点击分享，选择“添加到主屏幕”。':'在 Chrome 或 Edge 中点击“安装应用”。']:
      ios?['在 Safari 打开当前地址，点击分享按钮。','选择“添加到主屏幕”。','如有“作为网页 App 打开”，请打开它，再点“添加”。']:
      android?['使用 Chrome 打开当前地址，点击右上角菜单。','选择“添加到主屏幕”或“安装应用”，再点“安装”。']:
      macSafari?['在 Safari 的“文件”菜单中选择“添加到程序坞”。','确认名称后点“添加”。']:
      ['用 Chrome 或 Edge 打开当前地址。','点击地址栏的安装图标，或在浏览器菜单中选择安装此网站。','完成安装后从应用列表打开材境。'];
    for(const text of steps){const li=document.createElement('li');li.textContent=text;dialog.querySelector('ol').append(li);}
    dialog.querySelector('button').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);dialog.showModal();
  }
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;hideInstalled();});
  button.onclick=async()=>{
    if(!promptEvent)return instructions();
    const current=promptEvent;promptEvent=null;
    try{await current.prompt();await current.userChoice;}catch{instructions();}
  };
  window.addEventListener('appinstalled',()=>{button.hidden=true;promptEvent=null;});
})();