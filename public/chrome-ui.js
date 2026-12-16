(()=>{
  const siteFetch=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):window.fetch(...args);
  const banner=document.createElement('section');banner.className='chrome-connection';banner.innerHTML='<div><strong id="chrome-state">正在检测 Chrome 连接…</strong><p id="chrome-description">百度识图支持后台搜图；连接 Chrome 后可并发搜索Pinterest、花瓣与 Google。</p></div><select id="browser-mode" aria-label="搜图浏览器"><option value="auto">智能混合 · 百度后台搜图 + 已登录 Chrome</option><option value="chrome">仅我的 Chrome · 沿用已有登录</option><option value="service">主机独立浏览器 · 备用</option></select><button id="chrome-setup" class="button outline">连接 Chrome</button>';
  document.querySelector('#provider-grid').before(banner);
  const team=window.MaterialShare?.base==='';
  if(team){
    banner.querySelector('#browser-mode').value='auto';
    banner.querySelector('#browser-mode').hidden=true;
    banner.querySelector('#chrome-state').textContent='正在检测本机搜图连接…';
    banner.querySelector('#chrome-description').textContent='Pinterest 镜头和花瓣以图搜索使用同一张选区图片。';
  }
  const build=document.createElement('small');build.className='frontend-build';build.textContent='页面版本 12.14';banner.append(build);
  const settings=document.createElement('button');settings.className='quiet';settings.textContent='连接设置';settings.id='chrome-settings';banner.append(settings);
  const dialog=document.createElement('dialog');dialog.id='chrome-dialog';dialog.className='chrome-dialog';dialog.innerHTML='<div class="dialog-heading"><h2>在已登录的 Chrome 中继续</h2><button class="close-dialog" aria-label="关闭">×</button></div><p>默认在当前看板发起四站搜图。使用已安装连接器的 Chrome，可以沿用已有的登录会话。</p><div class="dialog-actions"><button id="chrome-open" class="button primary">在 Chrome 打开当前看板 ↗</button><button id="chrome-recheck" class="button outline">重新检测本页</button></div><p id="chrome-open-result" role="status">本机按钮会保存当前参考图与选区，并打开同一看板。同事请直接在自己的 Chrome 中打开看板地址。</p><p id="chrome-check-result" role="status"></p><details><summary>首次安装 / 升级到 2.2.0 免调试条连接器</summary><ol><li>使用平时已登录Pinterest、花瓣的 Chrome 配置打开材境网站。</li><li>进入 <strong>chrome://extensions</strong>，开启开发者模式，加载下方目录（或下载 ZIP 解压后加载）。请选择“加载已解压的扩展程序”，选中包含 manifest.json 的目录。</li><li>若从旧版升级，先用新文件覆盖原目录，再重新加载扩展并刷新材境。</li></ol><label>本机连接器文件夹<input id="chrome-folder" readonly value="正在获取当前服务器目录…"></label><div class="dialog-actions"><a class="button outline" href="/chrome-extension.zip" download>下载连接器 2.2.0 ZIP ↓</a><button id="chrome-copy-folder" class="button outline">选中文件夹路径</button></div><p>同事可下载 ZIP 并在自己的 Chrome 首次加载。登录或验证由本人在原网页完成。</p></details>';
  document.body.append(dialog);
  if(team){
    dialog.querySelector('#chrome-open').hidden=true;
    dialog.querySelector('details').open=true;
    dialog.querySelector('#chrome-open-result').textContent='请在电脑 Chrome 中登录 Pinterest 和花瓣。手机或未安装连接器时，可保存选区到原站上传。';
    build.hidden=true;settings.hidden=true;
  }
  if(window.MaterialShare){dialog.querySelector('a[download]').href=window.MaterialShare.url('/chrome-extension.zip');dialog.querySelector('#chrome-copy-folder').hidden=true;dialog.querySelector('#chrome-folder').closest('label').hidden=true;}
  else{
    void siteFetch('/api/status').then(r=>r.ok?r.json():null).then(meta=>{
      if(meta?.extensionPath)dialog.querySelector('#chrome-folder').value=meta.extensionPath;
    }).catch(()=>{});
  }
  let checking=null,lastCheck=0,lastResult=false;
  const performCheck=async()=>{
    try{
      const result=await window.MaterialChrome.call('ping',{},2500);if(result?.connected!==true||!/^\d+\.\d+\.\d+$/.test(result.version))throw new Error('当前页未连接');
      const [major,minor]=result.version.split('.').map(Number);
      const outdated=major<2||major===2&&minor<2;
      window.chromeRequirementMessage=outdated?'已连接旧版 '+result.version+'。请在 Chrome 扩展页重新加载材境连接器 2.2.0，再刷新本网站。':'';
      document.querySelector('#chrome-state').textContent=outdated?'Chrome 连接器需要更新':(result.bridge==='relay'?'已连接本机 Chrome · ':'已连接当前 Chrome · ')+result.version;
      document.querySelector('#chrome-description').textContent=outdated?window.chromeRequirementMessage:((result.bridge==='relay'?'百度在后台搜图，Pinterest/花瓣/Google 通过本机 Chrome 搜图。请保持 Chrome 看板标签页打开。':'百度在后台搜图，Pinterest/花瓣/Google 沿用当前 Chrome 会话搜图。'));
      document.querySelector('#chrome-check-result').textContent=outdated?window.chromeRequirementMessage:'连接成功，可以框选图片四站并发搜图。';document.querySelector('#chrome-setup').textContent=outdated?'更新连接器':'重新检测';
      banner.dataset.connected='true';banner.dataset.attention=String(outdated);banner.dataset.outdated=String(outdated);return !outdated;
    }catch(e){
      const disconnected=/已断开|刷新材境页面/.test(e.message||'');
      window.chromeRequirementMessage=disconnected?'Chrome 连接已失效。自动模式会通过主机尝试四站。可重新连接 Chrome 以沿用已有登录。':'自动模式会通过主机尝试四站。部分平台可能需要登录或验证。';
      if(team){
        window.chromeRequirementMessage='登录受限时，可保存选区到原站上传。电脑安装连接器后可用自己的登录状态自动搜图。';
      }
      document.querySelector('#chrome-state').textContent=team?'原图搜图':'Chrome 未连接 · 可用主机搜图';
      document.querySelector('#chrome-description').textContent=window.chromeRequirementMessage;
      document.querySelector('#chrome-check-result').textContent=window.chromeRequirementMessage;
      document.querySelector('#chrome-setup').textContent=team?'连接电脑 Chrome':'在 Chrome 打开当前看板 ↗';banner.dataset.connected='false';banner.dataset.outdated='false';return false;
    }
  };
  window.checkChrome=(force=false)=>{
    if(checking)return checking;
    if(!force&&Date.now()-lastCheck<5000)return Promise.resolve(lastResult);
    checking=performCheck().then(result=>{lastCheck=Date.now();lastResult=result;return result;}).finally(()=>{checking=null;});return checking;
  };
  window.showChromeRequired=()=>{
    banner.dataset.attention='true';
    document.querySelector('#search-status').textContent=window.chromeRequirementMessage||'要沿用已有的登录，请在 Chrome 打开当前看板。';
  };
  const openChrome=async()=>{
    if(team){dialog.showModal();return;}
    if(window.MaterialShare){document.querySelector('#chrome-open-result').textContent='请在已安装连接器的 Chrome 中打开当前分享地址；百度识图已默认直连。';dialog.showModal();return;}
    const buttons=[document.querySelector('#chrome-open'),document.querySelector('#chrome-setup')],status=document.querySelector('#chrome-open-result');
    buttons.forEach(b=>b.disabled=true);status.textContent='正在保存当前看板并打开 Chrome…';document.querySelector('#chrome-description').textContent=status.textContent;
    try{await window.openBoardInChrome();status.textContent='已向 Chrome 发送打开请求。请切换到新打开的材境标签页；连接成功后即可发起四站搜图。';document.querySelector('#chrome-description').textContent=status.textContent;}catch(e){status.textContent=e.message;document.querySelector('#chrome-description').textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}
  };
  document.querySelector('#chrome-open').onclick=openChrome;
  window.showChromeSettings=()=>dialog.showModal();
  document.querySelector('#chrome-setup').onclick=()=>{if(banner.dataset.outdated==='true')dialog.showModal();else if(banner.dataset.connected==='true')void window.checkChrome(true);else void openChrome();};
  settings.onclick=()=>dialog.showModal();
  document.querySelector('#chrome-copy-folder').onclick=()=>{const input=document.querySelector('#chrome-folder');input.focus();input.select();};
  document.querySelector('#chrome-recheck').onclick=async()=>{if(await window.checkChrome(true))dialog.close();};
  document.querySelector('#browser-mode').onchange=e=>{document.querySelector('#chrome-description').textContent=e.target.value==='auto'?'自动模式优先使用已连接的 Chrome，连接失败时通过主机尝试四站。':e.target.value==='service'?'主机模式使用后台搜图，可在各分区查看进度。':'四站全部使用当前 Chrome 配置中的已有登录。';};
  void window.checkChrome();
})();
