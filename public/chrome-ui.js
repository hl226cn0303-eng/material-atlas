(()=>{
  const siteFetch=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):window.fetch(...args);
  const banner=document.createElement('section');banner.className='chrome-connection';banner.innerHTML='<div><strong id="chrome-state">正在检测 Chrome 连接…</strong><p id="chrome-description">搜图原站以当前 Chrome 窗口中的标签页打开，沿用当前浏览器的登录。</p></div><select id="browser-mode" aria-label="搜图浏览器"><option value="auto">智能混合 · 当前 Chrome 标签页 + 百度后台搜图</option><option value="chrome">仅我的 Chrome · 沿用已有登录</option><option value="service">仅后台搜图 · 不打开窗口</option></select><button id="chrome-setup" class="button outline">连接 Chrome</button>';
  document.querySelector('#provider-grid').before(banner);
  const team=window.MaterialShare?.base==='';
  if(team){
    banner.querySelector('#browser-mode').value='auto';
    banner.querySelector('#browser-mode').hidden=true;
    banner.querySelector('#chrome-state').textContent='正在检测本机搜图连接…';
    banner.querySelector('#chrome-description').textContent='Pinterest 镜头和花瓣以图搜索使用同一张选区图片。';
  }
  const build=document.createElement('small');build.className='frontend-build';build.textContent='搜图版本 12.26 · 当前窗口标签页';banner.append(build);
  const settings=document.createElement('button');settings.className='quiet';settings.textContent='连接设置';settings.id='chrome-settings';banner.append(settings);
  const dialog=document.createElement('dialog');dialog.id='chrome-dialog';dialog.className='chrome-dialog';dialog.innerHTML='<div class="dialog-heading"><h2>连接当前 Chrome 标签页</h2><button class="close-dialog" aria-label="关闭">×</button></div><p>四站搜图在当前 Chrome 窗口中新建标签页，不再另开浏览器或专用登录窗口。请在当前浏览器加载连接器。</p><div class="dialog-actions"><button id="chrome-open" class="button primary">检查当前浏览器连接</button><button id="chrome-recheck" class="button outline">重新检测本页</button></div><p id="chrome-open-result" role="status">请在正在使用的 Chrome 中连接；网站不会为搜图另行启动浏览器。</p><p id="chrome-check-result" role="status"></p><details><summary>首次安装 / 升级到 2.2.3 搜图连接器</summary><ol><li>使用平时已登录 Pinterest、花瓣的 Chrome 配置打开魔镜网站。</li><li>进入 <strong>chrome://extensions</strong>，开启开发者模式，加载下方目录（或下载 ZIP 解压后加载）。请选择“加载已解压的扩展程序”，选中包含 manifest.json 的目录。</li><li>若从旧版升级，先用新文件覆盖原目录，再重新加载扩展并刷新魔镜。</li></ol><label>本机连接器文件夹<input id="chrome-folder" readonly value="正在获取当前服务器目录…"></label><div class="dialog-actions"><a class="button outline" href="/chrome-extension.zip" download>下载连接器 2.2.3 ZIP ↓</a><button id="chrome-copy-folder" class="button outline">选中文件夹路径</button></div><p>同事可下载 ZIP 并在自己的 Chrome 首次加载。登录或验证由本人在原网页完成。</p></details>';
  document.body.append(dialog);
  if(team){
    dialog.querySelector('#chrome-open').hidden=true;
    dialog.querySelector('details').open=true;
    dialog.querySelector('#chrome-open-result').textContent='请在电脑 Chrome 中登录 Pinterest 和花瓣，并在当前浏览器安装连接器。手机可保存选区到原站上传。';
    build.hidden=true;settings.hidden=false;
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
      const [major,minor,patch]=result.version.split('.').map(Number);
      const outdated=major<2||major===2&&(minor<2||minor===2&&patch<3);
      window.chromeRequirementMessage=outdated?'已连接旧版 '+result.version+'。请在 Chrome 扩展页重新加载魔镜连接器 2.2.3，再刷新本网站。':'';
      document.querySelector('#chrome-state').textContent=outdated?'Chrome 连接器需要更新':(result.bridge==='relay'?'已连接本机 Chrome · ':'已连接当前 Chrome · ')+result.version;
      document.querySelector('#chrome-description').textContent=outdated?window.chromeRequirementMessage:'百度在后台搜图，Pinterest/花瓣/Google 在当前 Chrome 窗口的标签页搜图。';
      document.querySelector('#chrome-check-result').textContent=outdated?window.chromeRequirementMessage:'连接器已就绪。各站是否出图取决于原站登录、验证及实际返回结果。';document.querySelector('#chrome-setup').textContent=outdated?'更新连接器':'重新检测';
      banner.dataset.connected='true';banner.dataset.attention=String(outdated);banner.dataset.outdated=String(outdated);return !outdated;
    }catch(e){
      const backendUnavailable=/后台未就绪|扩展页重新加载/.test(e.message||'');
      const disconnected=/已断开|刷新魔镜页面/.test(e.message||'');
      window.chromeRequirementMessage=disconnected?'当前 Chrome 连接已失效。请重新连接本页；登录和验证在当前窗口的原站标签页完成。':'后台搜图可继续使用。若原站要求登录或验证，请连接当前 Chrome，以标签页方式继续。';
      if(team){
        window.chromeRequirementMessage='百度可直接后台搜图。Pinterest、花瓣和 Google 可能要求本人登录或验证；Chrome 可安装连接器后使用自己的会话。';
      }
      if(backendUnavailable)window.chromeRequirementMessage='连接器后台未响应。请在 chrome://extensions 重新加载魔镜连接器，再刷新当前魔镜页面。';
      document.querySelector('#chrome-state').textContent=backendUnavailable?'Chrome 连接器需要重新加载':team?'原图搜图':'当前 Chrome 标签页未连接';
      document.querySelector('#chrome-description').textContent=window.chromeRequirementMessage;
      document.querySelector('#chrome-check-result').textContent=window.chromeRequirementMessage;
      document.querySelector('#chrome-setup').textContent=team?'连接浏览器':'检查当前浏览器连接';banner.dataset.connected='false';banner.dataset.outdated='false';return false;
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
    // A connection prompt must never launch another browser/profile.
    dialog.showModal();
    if(await window.checkChrome(true))dialog.close();
  };
  document.querySelector('#chrome-open').onclick=openChrome;
  window.showChromeSettings=()=>dialog.showModal();
  document.querySelector('#chrome-setup').onclick=()=>{if(banner.dataset.outdated==='true')dialog.showModal();else if(banner.dataset.connected==='true')void window.checkChrome(true);else void openChrome();};
  settings.onclick=()=>dialog.showModal();
  document.querySelector('#chrome-copy-folder').onclick=()=>{const input=document.querySelector('#chrome-folder');input.focus();input.select();};
  document.querySelector('#chrome-recheck').onclick=async()=>{if(await window.checkChrome(true))dialog.close();};
  document.querySelector('#browser-mode').onchange=e=>{document.querySelector('#chrome-description').textContent=e.target.value==='auto'?'自动模式优先在当前 Chrome 窗口以标签页搜图，未连接时只尝试后台搜图。':e.target.value==='service'?'主机模式使用后台搜图，可在各分区查看进度。':'四站全部使用当前 Chrome 配置中的已有登录。';};
  void window.checkChrome();
})();

