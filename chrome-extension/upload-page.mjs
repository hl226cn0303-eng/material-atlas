// Runs only in a task-owned provider tab. Never reads form values, cookies, or authentication data.

export function installNetworkSniffer(id){
  if(window.__materialSnifferInstalled===id)return;
  window.__materialSnifferInstalled=id;
  window.__materialSniffedItems=[];
  const seen=new Set();
  const safeHttps=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}};
  const add=(image,url,title)=>{
    const img=safeHttps(image),link=safeHttps(url)||img;
    if(!img||!link||seen.has(img))return;
    if(/logo|avatar|profile|favicon/i.test(img))return;
    if(id==='baidu'&&/^shitu-query/i.test(new URL(img).hostname))return;
    seen.add(img);
    window.__materialSniffedItems.push({image:img,url:link,title:String(title||'参考图片').replace(/<[^>]+>/g,'').trim().slice(0,160)||'参考图片'});
    if(window.__materialSniffedItems.length>32)window.__materialSniffedItems.length=32;
  };
  const ingest=(urlStr,json)=>{
    if(!json||typeof json!=='object')return;
    try{
      if(id==='baidu'){
        const list=json?.data?.list||json?.list;
        if(Array.isArray(list)){
          for(const x of list)add(x?.thumbUrl||x?.image_src||x?.objUrl,x?.fromUrl||x?.url,x?.title||x?.textHost||'百度识图');
        }
      }
    }catch{}
  };
  const origFetch=window.fetch;
  if(typeof origFetch==='function'){
    window.fetch=async function(...args){
      const res=await origFetch.apply(this,args);
      try{
        const reqUrl=typeof args[0]==='string'?args[0]:args[0]?.url||'';
        const ct=res.headers?.get?.('content-type')||'';
        if(ct.includes('json'))res.clone().json().then(j=>ingest(reqUrl,j)).catch(()=>{});
      }catch{}
      return res;
    };
  }
  const origOpen=XMLHttpRequest.prototype.open,origSend=XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open=function(method,url,...rest){this.__matUrl=String(url||'');return origOpen.call(this,method,url,...rest);};
  XMLHttpRequest.prototype.send=function(...args){
    this.addEventListener('load',function(){
      try{
        const ct=this.getResponseHeader('content-type')||'';
        if(ct.includes('json')&&this.responseText)ingest(this.__matUrl||'',JSON.parse(this.responseText));
      }catch{}
    });
    return origSend.apply(this,args);
  };
}

export async function chooseSearchFile(id,image){
  // Playwright passes one serialized argument; extension scripts pass two.
  if(id&&typeof id==='object')({id,image}=id);
  // ZCOOL's search input is separate from its publish/upload pages. Never use a generic input.
  if(id==='zcool'){
    const visible=n=>!!n&&n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0;
    let entryClicked=false;
    for(let attempt=0;attempt<10;attempt++){
      let input=document.querySelector('.zcool-top-nav-search__upload-field input[type=file]');
      if(!input){
        const button=[...document.querySelectorAll('button[aria-label="图片搜索"],button[aria-label="以图搜图"]')].find(visible);
        if(button){button.click();entryClicked=true;}
        await new Promise(r=>setTimeout(r,500));
        input=document.querySelector('.zcool-top-nav-search__upload-field input[type=file]');
      }
      if(input&&!input.disabled){
        const bytes=Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0));
        const mime=image.match(/^data:([^;]+)/)[1],transfer=new DataTransfer();
        transfer.items.add(new File([bytes],'material-region.'+mime.split('/')[1],{type:mime}));
        input.files=transfer.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
        return {submitted:true,stage:'file_selected',entryClicked,inputCount:1};
      }
      await new Promise(r=>setTimeout(r,500));
    }
    return {submitted:false,stage:entryClicked?'input_missing':'entry_missing',entryClicked,inputCount:0};
  }

  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const visible=n=>!!n&&n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0;
  const label=n=>(n.getAttribute('aria-label')||n.getAttribute('title')||n.textContent?.slice(0,100)||'').trim();
  const makeTransfer=()=>{
    const bytes=Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0));
    const mime=image.match(/^data:([^;]+)/)[1],transfer=new DataTransfer();
    transfer.items.add(new File([bytes],'material-region.'+mime.split('/')[1],{type:mime}));
    return transfer;
  };
  const assignFile=(input)=>{
    const transfer=makeTransfer();
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'files')?.set;
    if(setter)setter.call(input,transfer.files);else input.files=transfer.files;
    if(input.files?.length!==1||input.files[0].size!==transfer.files[0].size)return false;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    // Some sites clear the file input synchronously in their change handler.
    return true;
  };

  if(id==='pinterest'||id==='huaban'){
    const pin=id==='pinterest';
    const target=pin?'input[type=file]#lens-file-upload, [role=dialog][aria-label*="Lens"] input[type=file], [role=dialog][aria-label*="镜头"] input[type=file]':'[data-button-name="以图搜图弹窗"] input[type=file]';
    const entry=pin?'button[aria-label="Pinterest 镜头"],button[aria-label="Pinterest Lens"],button[aria-label="Search by image"],[data-test-id="lens-search-button"]':'button,[role=button],[data-button-name*="以图搜"]';
    let entryClicked=false;
    for(let i=0;i<20;i++){
      const input=[...document.querySelectorAll(target)].find(n=>!n.disabled&&!n.closest('[data-test-id*="pin-builder"],[data-test-id*="create-pin"],form[action*="/upload"]'));
      if(input){
        const before=[...document.images].map(n=>n.currentSrc||n.src).filter(src=>src.startsWith('https:')).slice(0,160);
        const submitted=assignFile(input);
        return {submitted,stage:submitted?'file_selected':'input_missing',entryClicked,inputCount:1,before};
      }
      if(!entryClicked){
        const candidates=[...document.querySelectorAll(entry)].filter(n=>visible(n)&&!n.disabled&&(pin||/^(以图搜索|以图搜图|搜相似图片)$/.test(label(n))||/^以图搜(索|图)(按钮)?$/.test(n.getAttribute('data-button-name'))));
        const opener=candidates.reverse().find(n=>{
          const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return hit&&(n===hit||n.contains(hit));
        })||candidates[0];
        if(opener){
          // React upload controls can be covered by a non-modal guide layer.
          // Dispatching the click on the control itself keeps the search flow
          // usable while avoiding any publish/create controls.
          opener.click();entryClicked=true;
        }
      }
      await wait(400);
    }
    return {submitted:false,entryClicked,stage:entryClicked?'input_missing':'entry_missing',inputCount:0};
  }

  const unsafe=n=>{
    const publishing=n.closest('[data-test-id*="pin-builder"],[data-test-id*="create-pin"],form[action*="/pin/"]');
    const uploadForm=n.closest('form[action*="/upload"]');
    const lensSearch=id==='google'&&n.name==='encoded_image'&&uploadForm?.action?.startsWith('https://lens.google.com/v3/upload');
    return !!publishing||!!uploadForm&&!lensSearch||/\/(?:pin-creation-tool|pin-builder|business\/create|upload)\b/.test(location.pathname);
  };
  const specific={
    google:['[aria-label="按图搜索"]','[aria-label="Search by image"]','[aria-label*="Google Lens"]','[aria-label*="Google 智能镜头"]','[data-tooltip*="Search by image"]'],
    baidu:['.graph-d20-search-wrapper-camera','.graph-d20-search-wrapper','.soutu-btn','[class*="soutu-btn"]','.st_camera_off','.st_camera_on','.ci-merge-upload-wrapper','[class*="camera"]','[aria-label*="以图搜图"]'],
  }[id]||[];

  const findInput=()=>{
    const all=[...document.querySelectorAll('input[type=file]')].filter(n=>!n.disabled&&!unsafe(n)&&(!n.accept||/image|\.jpe?g|\.png|\.webp/i.test(n.accept)));
    const score=n=>{
      const scope=n.closest('[role=dialog],.ant-modal,.ant-popover,form,[data-test-id*="search"],[data-test-id*="lens"],[data-button-name],[class*="search"],[class*="similar"]');
      const identity=[n.name,n.id,n.className,scope?.getAttribute('action'),scope?.getAttribute('aria-label'),scope?.getAttribute('data-test-id'),scope?.getAttribute('data-button-name'),scope?.className].filter(Boolean).join(' ');
      let value=/lens|search|soutu|encoded_image|以图搜图|以图搜索|image-search|visual|similar/i.test(identity)?30:0;
      if(n.accept&&/image/i.test(n.accept))value+=5;
      if(scope&&visible(scope))value+=10;
      if(id==='google'&&value<30)return -1;
      return value;
    };
    return all.map(n=>({n,s:score(n)})).filter(x=>x.s>=0).sort((a,b)=>b.s-a.s)[0]?.n;
  };

  let entryClicked=false;
  for(let attempt=0;attempt<7;attempt++){
    if(!entryClicked){
      let button=specific.flatMap(s=>[...document.querySelectorAll(s)]).find(n=>visible(n)&&!unsafe(n));
      if(!button)button=[...document.querySelectorAll('button,[role=button]')].find(n=>visible(n)&&!unsafe(n)&&/(?:Search by image|Lens|Pinterest Lens|Visual search|按图搜索|使用图片|图片搜索|以图搜图|以图搜索|百度识图|上传图片搜索|拍照搜索|视觉搜索|使用 Google 智能镜头搜索)/i.test(label(n).trim()));
      if(button){
        const target=button.closest('button,[role=button]')||button;
        entryClicked=true;
        target.click();await wait(700);
      }
    }
    const input=findInput();
    if(input){
      const submitted=assignFile(input);
      return {submitted,stage:'file_selected',entryClicked,inputCount:document.querySelectorAll('input[type=file]').length};
    }
    await wait(700);
  }
  return {submitted:false,stage:entryClicked?'input_missing':'entry_missing',entryClicked,inputCount:document.querySelectorAll('input[type=file]').length};
}

export function confirmSearchFile(id){
  const visible=n=>n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0;
  const label=n=>(n.getAttribute('aria-label')||n.getAttribute('title')||n.textContent||'').trim();
  const scopes=[...document.querySelectorAll('[role=dialog],.ant-modal,form,[data-test-id*="lens"],[data-test-id*="visual-search"],[data-test-id*="image-search"],[data-button-name="以图搜图弹窗"]')].filter(visible);
  for(const scope of scopes){
    if(scope.closest('[data-test-id*="pin-builder"],[data-test-id*="create-pin"]'))continue;
    if(scope.querySelector('input[type=password],input[type=email],input[type=tel],input[autocomplete=username],input[autocomplete=one-time-code]'))continue;
    if(!scope.querySelector('input[type=file]')&&!/lens|visual-search|image-search|以图搜图/i.test([scope.getAttribute('data-test-id'),scope.getAttribute('data-button-name'),scope.getAttribute('action')].filter(Boolean).join(' ')))continue;
    const buttons=[...scope.querySelectorAll('button,[role=button],input[type=submit]')].filter(n=>visible(n)&&!n.disabled);
    let button=buttons.find(n=>/^(?:搜索|搜图|以图搜图|查找|查找相似图片|查看结果|继续|下一步|Search|Find|Next|Continue|Submit)$/i.test(label(n)));
    if(!button&&id==='pinterest')button=buttons.find(n=>{
      const icon=n.querySelector('svg');
      return /chevron[-_ ]?right|arrow[-_ ]?forward|arrow[-_ ]?right|向右|下一步|继续/i.test([n.getAttribute('aria-label'),n.getAttribute('data-test-id'),icon?.getAttribute('aria-label'),icon?.getAttribute('data-test-id')].filter(Boolean).join(' '));
    });
    if(button&&!/保存|发布|创建|Save|Publish|Create/i.test(label(button))){button.click();return {clicked:true,stage:'search_requested'};}
  }
  return {clicked:false,stage:'waiting_results'};
}
