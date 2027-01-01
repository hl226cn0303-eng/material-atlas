(()=>{
  const siteUrl=value=>window.MaterialShare?.url(value)||value;
  const siteFetch=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):window.fetch(...args);
  const $=s=>document.querySelector(s);
  const E={reference:null,target:null,annotation:null,previous:null,referenceBox:null,targetBox:null,photos:{},task:null,serial:0,busy:false,modelProject:null,modelComponents:[]};
  const MODELS={
    'gpt-image-2':{label:'GPT Image 2',provider:'PPKey',portal:'https://api.ppkey.cc/'},
    'hy-image-v3.5':{label:'HY Image 3.5',provider:'腾讯云 TokenHub',portal:'https://console.cloud.tencent.com/tokenhub/apikey',guide:'https://cloud.tencent.com/document/product/1823/135745',endpoint:'https://tokenhub.tencentmaas.com/v1/wand/hunyuan-image/generation'},
    'qwen-image-3.0-pro':{label:'Qwen-Image 3.0 Pro',provider:'阿里云百炼（北京）',portal:'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key'}
  };
  const defaultModel='gpt-image-2';
  const qwenModel='qwen-image-3.0-pro';
  const hyModel='hy-image-v3.5';
  const selectedModel=()=>$('#edit-model').value;
  const GUEST_KEY_STORE='material-atlas-guest-credentials';
  const loadGuestCredentials=()=>{try{const raw=JSON.parse(localStorage.getItem(GUEST_KEY_STORE)||'{}');return new Map(Object.entries(raw).map(([model,value])=>[model,value&&typeof value.key==='string'?value:null]).filter(([_,v])=>v));}catch{return new Map();}};
  const saveGuestCredentials=map=>{try{localStorage.setItem(GUEST_KEY_STORE,JSON.stringify(Object.fromEntries(map)));}catch{/* 隐私模式等场景下无法持久化，静默降级为仅本次生效 */}};
  const guestCredentials=loadGuestCredentials();
  const guestCredential=model=>guestCredentials.get(model);
  const servicePath=model=>'/api/image-edits/status?model='+encodeURIComponent(model);
  const request=async(url,body,timeout=60000,extraHeaders={})=>{
    const headers=body===undefined?{...extraHeaders}:{'Content-Type':'application/json',...extraHeaders};
    const response=await siteFetch(url,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw Object.assign(new Error(data?.error||'网络响应异常（HTTP '+response.status+'），请重新打开已保存任务查看进度。'),{http:response.status});
    return data;
  };
  const status=text=>$('#edit-status').textContent=text;
  let previewUrl=null;
  function clearPreview(){
    $('#edit-result-image').removeAttribute('src');
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    previewUrl=null;
  }
  function resultState(state,message){
    const card=$('#edit-result');card.dataset.state=state;card.setAttribute('aria-busy',String(['checking','generating','preview'].includes(state)));
    const saved=!!E.task?.resultUrl&&['complete','error','unavailable','preview','offline'].includes(state);
    const visible=saved&&!!previewUrl;
    $('#edit-result-empty strong').textContent=({idle:'等待修改成图',checking:'正在检查出图服务',generating:'正在修改成图',unavailable:'出图服务尚未连接',error:'本次修改未完成',preview:'正在载入成图',offline:'成图已保存'})[state]||'修改完成';
    $('#edit-result-empty>span:last-child').textContent=state==='unavailable'?'尚未生成图片。可先保存改图任务。':state==='generating'?'完成后将在这里显示修改后的图片。':['error','preview','offline'].includes(state)?message:'填写下方要求后，点击“开始修改成图”';
    $('#edit-result-state').textContent=message;$('#edit-result-empty').hidden=visible;$('#edit-result-image').hidden=!visible;
    $('#edit-result-download').hidden=!saved;$('#edit-continue').hidden=!visible;$('#edit-model-build').hidden=!visible;
    $('#edit-retry-preview').hidden=!saved||visible||state==='preview';
    if(state==='idle'){clearPreview();$('#edit-result-download').removeAttribute('href');}
  }
  const dirty=()=>{E.serial++;E.task=null;$('#edit-task-actions').hidden=true;resultState('idle','等待修改成图');$('#edit-task-number').textContent='未保存';$('#edit-prompt').textContent='选好两张图，填写要求或上传标注图后，保存任务会生成完整修改说明。';};
  function busy(value){E.busy=value;for(const c of document.querySelectorAll('#edit-view button,#edit-view input,#edit-view textarea,#edit-view select'))c.disabled=value;$('#edit-generate').textContent=value?'正在处理…':'开始修改成图 →';}
  async function loadImage(role,image){
    const photo=new Image();photo.src=siteUrl(image);await photo.decode();
    if(role==='target'){
      if(E.target&&E.target!==image)showAnnotation(null);
      setPrevious(null);
      $('#edit-target-note').textContent='上传你的空间照片或方案效果图';
    }
    E[role]=image;E.photos[role]=photo;E[role+'Box']=null;
    $('#edit-'+role+'-empty').hidden=true;$('#edit-'+role+'-canvas').hidden=false;draw(role);dirty();
  }
  async function readFile(file){
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPG、PNG 或 WebP 图片。');
    if(file.size>8*1024*1024)throw new Error('图片超过 8 MB，请压缩后再上传。');
    const url=URL.createObjectURL(file);
    try{
      const photo=new Image();photo.src=url;await photo.decode();
      if(photo.naturalWidth*photo.naturalHeight>25_000_000)throw new Error('图片超过 2500 万像素，请先缩小。');
      const scale=Math.min(1,1600/Math.max(photo.naturalWidth,photo.naturalHeight)),c=document.createElement('canvas');
      c.width=Math.round(photo.naturalWidth*scale);c.height=Math.round(photo.naturalHeight*scale);c.getContext('2d').drawImage(photo,0,0,c.width,c.height);
      return c.toDataURL('image/jpeg',.92);
    }finally{URL.revokeObjectURL(url);}
  }
  function draw(role){
    const photo=E.photos[role];if(!photo)return;
    const c=$('#edit-'+role+'-canvas');c.width=photo.naturalWidth;c.height=photo.naturalHeight;
    const g=c.getContext('2d');g.drawImage(photo,0,0);const b=E[role+'Box'];
    if(b){
      const width=Math.max(3,c.width/250);g.fillStyle='rgba(224,167,34,.16)';g.fillRect(b.x*c.width,b.y*c.height,b.w*c.width,b.h*c.height);
      g.strokeStyle='#f2b61f';g.lineWidth=width;g.strokeRect(b.x*c.width,b.y*c.height,b.w*c.width,b.h*c.height);
      g.fillStyle='#161616';g.font=Math.max(14,c.width/55)+'px sans-serif';g.fillText(role==='target'?'修改位置':'借鉴位置',b.x*c.width+width*2,Math.max(c.width/35,b.y*c.height-width*2));
    }
    $('#edit-'+role+'-region').textContent=b?'已框选：宽 '+Math.round(b.w*100)+'% × 高 '+Math.round(b.h*100)+'%':'可在图上拖动框选位置，也可以用文字描述';
  }
  function bindCanvas(role){
    const c=$('#edit-'+role+'-canvas');let pointer=null;
    const point=e=>{const r=c.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};};
    c.onpointerdown=e=>{if(E.busy||e.button!==0||!E.photos[role])return;e.preventDefault();pointer={...point(e),id:e.pointerId};c.setPointerCapture(e.pointerId);};
    c.onpointermove=e=>{if(!pointer||e.pointerId!==pointer.id)return;const p=point(e);E[role+'Box']={x:Math.min(pointer.x,p.x),y:Math.min(pointer.y,p.y),w:Math.abs(p.x-pointer.x),h:Math.abs(p.y-pointer.y)};draw(role);};
    c.onpointerup=e=>{if(!pointer||e.pointerId!==pointer.id)return;const p=point(e);E[role+'Box']={x:Math.min(pointer.x,p.x),y:Math.min(pointer.y,p.y),w:Math.abs(p.x-pointer.x),h:Math.abs(p.y-pointer.y)};pointer=null;if(E[role+'Box'].w<.01||E[role+'Box'].h<.01)E[role+'Box']=null;draw(role);dirty();};
    c.onpointercancel=()=>{pointer=null;E[role+'Box']=null;draw(role);};
    $('#edit-'+role+'-clear').onclick=()=>{pointer=null;E[role+'Box']=null;draw(role);dirty();};
    $('#edit-'+role+'-upload').onclick=()=>$('#edit-'+role+'-file').click();
    $('#edit-'+role+'-file').onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      try{const data=await readFile(file);await loadImage(role,data);if(role==='reference'){$('#edit-reference-name').textContent=file.name;$('#edit-reference-source').value='';}status(role==='reference'?'参考图已就绪。':'待修改原图已就绪，请填写下方要求。');}
      catch(error){status(error.message);}finally{e.target.value='';}
    };
  }
  function showAnnotation(image,info=''){
    E.annotation=image;
    const preview=$('#edit-annotation-preview');
    preview.hidden=!image;
    if(image)preview.src=siteUrl(image);else preview.removeAttribute('src');
    $('#edit-annotation-remove').hidden=!image;
    $('#edit-annotation-upload').textContent=image?'更换标注图':'上传修改要求图 ＋';
    $('#edit-annotation-info').textContent=info;
    $('#edit-request').required=!image;
    $('#edit-request-label').textContent=image?'补充修改要求（选填）':'修改要求';
  }
  function setPrevious(image,mode='auto'){
    E.previous=image||null;
    const preview=$('#edit-previous-preview');
    if(image)preview.src=siteUrl(image);else preview.removeAttribute('src');
    preview.hidden=!image;
    $('#edit-previous-options').hidden=!image;
    $('#edit-previous-upload').textContent=image?'更换对照图':'添加修改前的原图';
    $('#edit-restore').checked=mode==='restore';
  }
  async function continueEdit(){
    const previous=E.task;
    if(!previous?.resultUrl)return;
    const clean=await imageData(previous.resultUrl);
    await loadImage('target',clean);
    setPrevious(previous.assets.previous||previous.legacyPrevious||previous.assets.target);
    E.referenceBox=null;
    draw('reference');
    showAnnotation(null);
    $('#edit-borrow').value='';
    $('#edit-request').value='';
    $('#edit-preserve').value=$('#edit-preserve').defaultValue;
    $('#edit-title').value='局部修改 · '+previous.id.slice(0,8);
    $('#edit-target-note').textContent='沿用上一版成图 · '+previous.id.slice(0,8);
    $('#edit-history').value='';
    $('#edit-annotation-info').textContent='已使用上一版成图。上传带圈线、箭头或文字的截图，原任务保留在历史中。';
    status('已沿用成图和设计参考，可更换参考图后再提交。');
  }
  function bindAnnotation(){
    const panel=$('#edit-annotation'),file=$('#edit-annotation-file'),info=$('#edit-annotation-info');
    const reveal=()=>panel.scrollIntoView({block:'center'});
    $('#edit-continue').onclick=async()=>{
      if(E.busy)return;
      busy(true);
      try{await continueEdit();reveal();}
      catch{status('上一版成图未能载入，请重试。');$('#edit-result-state').textContent='成图载入失败，请重试。';}
      finally{busy(false);}
    };
    const upload=async input=>{
      if(!input||E.busy)return;
      busy(true);
      try{
        const data=await readFile(input);
        if(E.task?.resultUrl)await continueEdit();
        showAnnotation(data,'已添加修改要求图 · '+input.name);
        dirty();
        status('已添加标注图。需要恢复以前的效果时，请核对下方的对照图。');
      }catch(error){info.textContent=error.message||'图片读取失败，请重新选择。';}
      finally{file.value='';busy(false);reveal();}
    };
    $('#edit-previous-upload').onclick=()=>$('#edit-previous-file').click();
    $('#edit-previous-file').onchange=async e=>{
      const input=e.target.files[0];if(!input||E.busy)return;
      busy(true);
      try{setPrevious(await readFile(input),'restore');dirty();info.textContent='已换成指定的对照图。';}
      catch(error){info.textContent=error.message;}
      finally{busy(false);e.target.value='';}
    };
    $('#edit-previous-clear').onclick=()=>{setPrevious(null);dirty();};
    $('#edit-restore').onchange=dirty;
    $('#edit-annotation-upload').onclick=()=>file.click();
    file.onchange=()=>void upload(file.files[0]);
    $('#edit-annotation-remove').onclick=()=>{
      showAnnotation(null,'已移除标注图，请填写文字要求或重新上传。');
      dirty();status('标注图已移除。');
    };
    panel.ondragover=e=>{e.preventDefault();panel.classList.add('dragging');};
    panel.ondragleave=()=>panel.classList.remove('dragging');
    panel.ondrop=e=>{
      e.preventDefault();panel.classList.remove('dragging');
      void upload(e.dataTransfer.files[0]);
    };
    document.addEventListener('paste',e=>{
      if($('#edit-view').hidden||E.busy)return;
      const item=Array.from(e.clipboardData?.files||[]).find(x=>x.type.startsWith('image/'));
      if(item){e.preventDefault();void upload(item);}
    });
  }
  function marked(role){return E[role+'Box']?$('#edit-'+role+'-canvas').toDataURL('image/jpeg',.9):null;}
  async function imageData(value){
    if(value?.startsWith('data:image/'))return value;
    if(!/^\/api\/image-edits\/[a-f0-9-]{36}\/(target|reference|result|annotation|previous)\.jpg$/.test(value||'')&&!/^\/media\/[a-f0-9-]{36}\.jpg$/.test(value||''))throw new Error('参考图片暂未能载入，请先收集案例或上传本地参考图。');
    const response=await siteFetch(value);if(!response.ok)throw new Error('参考图片读取失败。');
    const blob=await response.blob();return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('参考图片读取失败。'));reader.readAsDataURL(blob);});
  }
  async function copy(text){
    try{await navigator.clipboard.writeText(text);}catch{const n=document.createElement('textarea');n.value=text;document.body.append(n);n.select();const ok=document.execCommand('copy');n.remove();if(!ok)throw new Error('未能复制，请在修改说明中选择文字复制。');}
  }
  // Read only the saved result. A failed preview must never resubmit the paid edit.
  const resultLabel=task=>task.result.origin==='ai_generated'?(task.result.subtle?'与底图整体变化较小，请对照标注复核 · ':'已出图 · ')+(MODELS[task.result.model]?.label||task.result.model||'GPT Image 2'):'人工导入的修改结果';
  async function previewResult(task){
    clearPreview();
    const link=$('#edit-result-download');
    link.href=siteUrl(task.resultUrl)+'?download=1';
    link.download='魔镜-'+task.id.slice(0,8)+'.jpg';
    const applyImage=(img,url)=>{
      if(E.task!==task)return false;
      img.id='edit-result-image';img.alt='修改后图片';
      $('#edit-result-image').replaceWith(img);
      previewUrl=url;
      link.href=siteUrl(task.resultUrl)+'?download=1';
      resultState('complete',resultLabel(task));
      return true;
    };
    for(let attempt=0;attempt<2;attempt++){
      if(E.task!==task)return false;
      resultState('preview',attempt?'正在重新读取已保存的原图…':'正在读取已保存的图片…');
      let localUrl;
      try{
        const response=await siteFetch(task.resultUrl+(attempt?'?download=1':'?preview=1'),{cache:'no-store',signal:AbortSignal.timeout(attempt?90000:60000)});
        if(!response.ok)throw new Error();
        const blob=await response.blob();
        if(!blob.size||!blob.type.startsWith('image/'))throw new Error();
        localUrl=URL.createObjectURL(blob);
        const img=new Image();
        await new Promise((resolve,reject)=>{
          img.onload=()=>img.naturalWidth&&img.naturalHeight?resolve():reject();
          img.onerror=reject;
          img.src=localUrl;
        });
        if(applyImage(img,localUrl))return true;
        return false;
      }catch{
        if(E.task!==task)return false;
      }finally{
        if(localUrl&&localUrl!==previewUrl)URL.revokeObjectURL(localUrl);
      }
    }
    // 慢网络兜底：交给浏览器渐进加载压缩预览，不套用 fetch 超时。
    if(E.task===task){
      resultState('preview','网络较慢，正在直接载入已保存的图片…');
      const direct=siteUrl(task.resultUrl+'?preview=1');
      const img=new Image();
      try{
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(new Error('timeout')),180000);
          img.onload=()=>{clearTimeout(timer);img.naturalWidth&&img.naturalHeight?resolve():reject(new Error('empty'));};
          img.onerror=()=>{clearTimeout(timer);reject(new Error('load'));};
          img.src=direct;
        });
        if(applyImage(img,direct)){status('已载入保存的成图。');return true;}
        return false;
      }catch{if(E.task!==task)return false;}
    }
    const message='预览暂时无法加载。请点“重新加载预览”，无需重新生成。';
    resultState('offline',message);status(message);
    return false;
  }
  function displayTask(task){
    E.task=task;$('#edit-task-number').textContent='任务 '+task.id.slice(0,8);$('#edit-prompt').textContent=task.prompt;
    $('#edit-task-actions').hidden=false;$('#edit-download').href=siteUrl('/api/image-edits/'+task.id+'/brief.html');
    if(!task.resultUrl)resultState('idle','等待修改成图');
  }
  function modelComponent(){const box=E.targetBox||{x:.25,y:.25,w:.5,h:.35};return {name:'待确认构件',type:'other',materialId:'',dimensions:{width:0,length:0,height:0},quantity:1,sourceTaskId:E.task?.id,sourceResultUrl:E.task?.resultUrl,sourceRegion:box,note:'由以图改图结果生成，尺寸和材料需人工确认。',confirmed:false};}
  function renderModelComponents(){const host=$('#model-components');if(!host)return;host.replaceChildren();E.modelComponents.forEach((c,i)=>{const row=document.createElement('article');row.className='model-component';const head=document.createElement('div');head.className='model-component-head';const title=document.createElement('strong');title.textContent='构件 '+(i+1);const remove=document.createElement('button');remove.type='button';remove.className='quiet';remove.textContent='删除';remove.onclick=()=>{E.modelComponents.splice(i,1);renderModelComponents();};head.append(title,remove);row.append(head);[['name','名称','text'],['materialId','材料编号','text'],['quantity','数量','number'],['width','宽度 mm','number'],['length','长度 mm','number'],['height','高度 mm','number'],['note','备注','text']].forEach(([key,label,type])=>{const l=document.createElement('label');l.textContent=label;const input=key==='note'?document.createElement('textarea'):document.createElement('input');input.type=type;input.value=key==='note'?(c.note||''):(['width','length','height'].includes(key)?(c.dimensions[key]||''):(c[key]??''));input.oninput=()=>{if(['width','length','height'].includes(key))c.dimensions[key]=Number(input.value)||0;else c[key]=input.value;};l.append(input);row.append(l);});const confirm=document.createElement('label');const check=document.createElement('input');check.type='checkbox';check.checked=!!c.confirmed;check.onchange=()=>c.confirmed=check.checked;confirm.append(check,document.createTextNode(' 已人工确认，可进入算量'));row.append(confirm);host.append(row);});$('#model-empty').hidden=E.modelComponents.length>0;$('#model-save').disabled=!E.modelComponents.length;}
  function openModelBuilder(){if(!E.task?.resultUrl){status('请先完成一次改图，才能生成可编辑构件。');return;}if(!E.modelComponents.length)E.modelComponents=[modelComponent()];$('#model-title').value=E.modelProject?.title||($('#edit-title').value.trim()+' · 建模清单');$('#model-source').textContent='来源：改图任务 '+E.task.id.slice(0,8)+'；先确认构件、尺寸和材料。';renderModelComponents();$('#model-panel').hidden=false;$('#model-panel').scrollIntoView({behavior:'smooth',block:'center'});}
  async function waitForSketchupBridge(statusUrl){
    for(let i=0;i<40;i++){
      await new Promise(resolve=>setTimeout(resolve,500));
      const result=await request(statusUrl);
      if(result.status==='complete'||result.status==='error')return result;
    }
    return {status:'timeout',message:'SketchUp 桥接未在规定时间内消费请求。'};
  }
  async function saveModelProject(){
    const b=$('#model-save'), state=$('#model-status');
    if(!E.task?.resultUrl){if(state)state.textContent='请先打开一个已有改图结果，再生成 SketchUp 模型。';return;}
    if(!E.modelComponents.length){E.modelComponents=[modelComponent()];renderModelComponents();}
    b.disabled=true;state.textContent='正在生成 SketchUp 模型脚本…';
    try{
      E.modelProject=await request('/api/model-projects',{id:E.modelProject?.id,title:$('#model-title').value,sourceTaskId:E.task.id,sourceResultUrl:E.task.resultUrl,targetImage:E.task.assets?.target,referenceImage:E.task.assets?.reference,resultImage:E.task.resultUrl,components:E.modelComponents});
      const bridge=await request('/api/model-projects/'+E.modelProject.id+'/sketchup/bridge',{});
      if(bridge.connected){
        state.textContent='已发送到 SketchUp，正在直接生成模型…';
        const result=await waitForSketchupBridge(bridge.statusUrl);
        if(result.status==='complete'){state.textContent='SketchUp 模型已直接生成：'+result.modelPath;return;}
        if(result.status==='timeout'){
          const generated=await request('/api/model-projects/'+E.modelProject.id+'/sketchup',{});
          const link=document.createElement('a');link.href=siteUrl(generated.scriptUrl);link.download='魔镜-改图结果模型.rb';link.textContent='下载 SketchUp 建模脚本 ↓';link.className='button outline';
          const actions=$('#model-actions');const old=actions.querySelector('a');if(old)old.remove();actions.append(link);state.textContent='桥接等待超时，已生成脚本并开始下载；在 SketchUp Ruby Console 执行即可建模。';link.click();return;
        }
        throw new Error(result.message||'SketchUp 模型生成失败。');
      }
      const generated=await request('/api/model-projects/'+E.modelProject.id+'/sketchup',{});
      const link=document.createElement('a');link.href=siteUrl(generated.scriptUrl);link.download='魔镜-改图结果模型.rb';link.textContent='下载 SketchUp 建模脚本 ↓';link.className='button outline';
      const actions=$('#model-actions');const old=actions.querySelector('a');if(old)old.remove();actions.append(link);state.textContent='未连接 SketchUp，已生成脚本并开始下载。安装桥接插件后可直接生成模型。';link.click();
    }catch(error){state.textContent='生成失败：'+(error.message||'请重试。');}
    finally{b.disabled=false;}
  }
  function payload(){return {model:selectedModel(),restoreMode:$('#edit-restore').checked?'restore':'auto',title:$('#edit-title').value,sourceUrl:$('#edit-reference-source').value,reference:E.reference,target:E.target,referenceBox:E.referenceBox,targetBox:E.targetBox,referenceMarked:marked('reference'),targetMarked:marked('target'),borrow:$('#edit-borrow').value,request:$('#edit-request').value,preserve:$('#edit-preserve').value};}
  function ready(){if(!E.reference||!E.target){status('请先选好参考图，并上传待修改原图。');return false;}return $('#edit-form').reportValidity();}
  async function saveTask(){const task=await request('/api/image-edits',{...payload(),target:await imageData(E.target),reference:await imageData(E.reference),annotation:E.annotation?await imageData(E.annotation):null,previous:E.previous?await imageData(E.previous):null});
    if(E.previous&&!task.assets?.previous)throw new Error('修改前对照图未能保存，已停止出图。请刷新后重试。');
    if(E.annotation&&!task.assets?.annotation)throw new Error('服务器未保存标注图，已停止出图。请刷新后重试。');displayTask(task);void refreshTasks(task.id).catch(()=>{});return task;}
  async function follow(task){
    let failures=0;
    let checks=0;
    while(task.attempt?.state==='running'){
      if(++checks>310)throw new Error('仍在等待结果，请稍后从已保存任务查看，勿重复提交。');
      const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(task.attempt.startedAt))/1000));
      resultState('generating',failures?'网络暂时中断，正在重新连接…':'后台生成中 · '+seconds+' 秒，可重新打开任务查看进度');
      await new Promise(resolve=>setTimeout(resolve,failures?4000:2000));
      try{task=await request('/api/image-edits/'+task.id,undefined,12000);failures=0;}
      catch{if(++failures>=6)throw new Error('暂时无法查询进度，请联网后重新打开已保存任务，勿重复提交。');}
    }
    displayTask(task);
    if(task.resultUrl&&!await previewResult(task))return;
    if(task.attempt?.state==='failed')throw new Error(task.attempt.message+(task.resultUrl?' 当前显示的是上次结果。':''));
    if(!task.resultUrl)throw new Error('未收到本次生成结果，请检查任务状态。');
    status(task.result?.subtle?'成图与底图整体变化较小。若要恢复旧效果，请核对对照图并勾选“按对照图恢复指定部位”。':'已显示结果，请核对修改部位。');
    void refreshTasks(task.id).catch(()=>{});
  }
  async function generate(){
    if(E.busy||!ready())return;
    const model=selectedModel(),label=MODELS[model].label;
    busy(true);resultState('checking','正在检查 '+label+' 出图服务…');status('正在检查出图服务。');
    try{
      const service=await request(servicePath(model));
      const guest=service.personalKeyRequired?guestCredential(model):null;
      if(service.personalKeyRequired?!guest?.key:!service.available){
        resultState('unavailable','请先配置 '+label+' 的 API Key');
        status('请先配置 '+label+' 的 API Key 再开始改图。');
        $('#edit-connect').hidden=false;$('#edit-connect').open=true;
        return;
      }
      const task=E.task&&(!E.task.resultUrl&&!E.task.legacyPrevious||E.task.attempt?.state==='running')?E.task:await saveTask();
      if(task.attempt?.state==='running'){await follow(task);return;}
      resultState('generating','正在根据参考图和修改要求生成，请稍候…');status(label+' 正在修改成图。');
      const extra=guest?.key?{'X-Personal-Image-Key':guest.key}:{};
      let updated;
      try{updated=await request('/api/image-edits/'+task.id+'/generate',{model,workspace:guest?.workspace,background:true},25000,extra);}
      catch(error){
        const latest=await request('/api/image-edits/'+task.id).catch(()=>null);
        if(!latest?.attempt||(latest.attempt.startedAt===task.attempt?.startedAt&&latest.attempt.state!=='running'))throw error;
        updated=latest;
      }
      await follow(updated);
    }catch(error){
      const message=error.name==='TimeoutError'||error.name==='TypeError'?'网络中断，请重新打开已保存任务确认进度，勿重复提交。':error.message;
      resultState('error',message);status(message);
    }
    finally{busy(false);}
  }
  async function refreshTasks(selected){
    const data=await request('/api/image-edits'),select=$('#edit-history');select.replaceChildren(new Option('选择已保存的改图任务',''));
    for(const item of data.items)select.add(new Option(item.title+' · '+item.id.slice(0,8),item.id));
    if(selected)select.value=selected;
  }
  function init(){
    $('#edit-view').innerHTML=`<div class="section-head"><div><span class="eyebrow">REFERENCE TO DESIGN</span><h1>魔镜帮你实现</h1><p class="edit-intro">选择参考图和原图，填写要求或上传标注截图。成图后可继续局部修改。</p></div><span class="edit-task-number" id="edit-task-number">未保存</span></div>
    <div class="edit-images">
      <article class="edit-image-card"><div class="edit-image-heading"><div><span class="eyebrow">01 / REFERENCE</span><h2>设计参考图</h2></div><button id="edit-reference-upload" class="button outline" type="button">上传 / 更换参考</button></div><p id="edit-reference-name">可在搜图结果或案例库点击“用作改图参考”</p><div class="edit-canvas-wrap"><div id="edit-reference-empty" class="edit-empty">选择一张你想借鉴的参考图</div><canvas id="edit-reference-canvas" aria-label="参考图：拖动框选想借鉴的区域" hidden></canvas></div><div class="edit-region-note"><span id="edit-reference-region">框选参考图中想借鉴的部位</span><button id="edit-reference-clear" class="quiet" type="button">清除参考框</button></div><label>参考来源<input id="edit-reference-source" type="url" placeholder="案例来源网址（可选）"></label></article>
      <article class="edit-image-card"><div class="edit-image-heading"><div><span class="eyebrow">02 / EDIT TARGET</span><h2>待修改原图</h2></div><button id="edit-target-upload" class="button primary" type="button">上传待修改图片 ＋</button></div><p id="edit-target-note">上传你的空间照片或方案效果图</p><div class="edit-canvas-wrap"><div id="edit-target-empty" class="edit-empty">在这张图上进行修改</div><canvas id="edit-target-canvas" aria-label="待修改原图：拖动框选需要修改的位置" hidden></canvas></div><div class="edit-region-note"><span id="edit-target-region">框选原图中需要修改的位置</span><button id="edit-target-clear" class="quiet" type="button">清除修改框</button></div><label>借鉴参考图中的什么？<textarea id="edit-borrow" rows="2" maxlength="1200" placeholder="例如：参考图左侧墙面的暖灰洞石、竖向分缝和洗墙灯效果"></textarea></label></article>
      <article id="edit-result" class="edit-image-card edit-output" data-state="idle" aria-label="修改后图片" aria-busy="false"><div class="edit-image-heading"><div><span class="eyebrow">03 / RESULT</span><h2>修改后图片</h2></div><div class="edit-buttons"><button type="button" class="button primary" id="edit-continue" hidden>继续局部修改 →</button><a id="edit-result-download" class="button outline" download="修改结果.jpg" hidden>下载图片 ↓</a></div></div><p>成图后可继续局部修改，上一版会保存在历史任务中。</p><div class="edit-canvas-wrap edit-result-wrap"><div id="edit-result-empty" class="edit-empty"><span class="edit-result-symbol" aria-hidden="true">✧</span><strong>等待修改成图</strong><span>填写下方要求后，点击“开始修改成图”</span></div><img id="edit-result-image" alt="修改后图片" hidden></div><p id="edit-result-state" role="status">等待修改成图</p></article>
    </div>
    <form id="edit-form" class="edit-brief"><div class="edit-brief-heading"><h2>告诉我，你想怎么改。</h2><span>04 / EDIT BRIEF</span></div><label>任务名称<input id="edit-title" maxlength="160" value="空间材料参考修改"></label><section id="edit-annotation" aria-label="局部修改" class="edit-annotation">
      <div><h3>局部修改</h3>
        <p>在截图上圈出要改的位置，用箭头和文字说明改法。上传标注图后，可直接按图修改。</p>
        <div class="edit-buttons"><button id="edit-annotation-upload" class="button outline" type="button">上传修改要求图 ＋</button>
        <button id="edit-annotation-remove" class="quiet" type="button" hidden>移除标注图</button></div>
        <p>支持拖入或粘贴截图 · JPG / PNG / WebP，最大 8 MB</p>
        <p id="edit-annotation-info" role="status"></p>
      </div>
      <img id="edit-annotation-preview" alt="修改要求图预览" hidden>
    </section>
    <section class="edit-previous">
      <img id="edit-previous-preview" alt="修改前的对照图" hidden>
      <div>
        <h3>修改前对照</h3>
        <p>写“保留之前的效果”时，按这张图恢复指定部位，其余区域沿用当前底图。</p>
        <div id="edit-previous-options" hidden>
          <label><input type="checkbox" id="edit-restore"> 按对照图恢复指定部位</label>
          <button type="button" class="quiet" id="edit-previous-clear">移除对照图</button>
        </div>
        <button type="button" class="button outline" id="edit-previous-upload">添加修改前的原图</button>
        <input type="file" accept="image/jpeg,image/png,image/webp" id="edit-previous-file" hidden>
      </div>
    </section>
    <label><span id="edit-request-label">修改要求</span><textarea id="edit-request" rows="4" maxlength="3000" required placeholder="例如：把原图电视背景墙改成参考图的洞石质感，参考其分缝比例；保留电视、柜体和原来的布局。"></textarea></label><label>需要保留的部分<textarea id="edit-preserve" rows="2" maxlength="1600">保留原图视角、空间结构、透视关系，以及未被要求修改的其他部分。</textarea></label><label>出图模型<select id="edit-model">${Object.entries(MODELS).map(([id,entry])=>`<option value="${id}">${entry.label}</option>`).join('')}</select></label><div class="edit-service"><p id="edit-service-state">正在检查改图服务…</p></div><details id="edit-connect" class="edit-connect" hidden><summary>连接出图服务（仅本机）</summary><p id="edit-connect-help"></p><label id="edit-endpoint-label" hidden>GPT Image 2 API 地址<input id="edit-endpoint" type="url" autocomplete="url" spellcheck="false" placeholder="https://api.ppkey.cc/v1"><button id="edit-endpoint-save" type="button" class="button outline">保存 API 地址</button></label><p><a id="edit-provider-portal" target="_blank" rel="noopener noreferrer"></a> <a id="edit-provider-guide" target="_blank" rel="noopener noreferrer" hidden>调用指南 ↗</a></p><p id="edit-model-endpoint" class="muted" hidden></p><label id="edit-workspace-label" hidden>业务空间 ID（北京地域）<input id="edit-workspace" autocomplete="off" spellcheck="false" maxlength="63" placeholder="例如 llm-…"></label><label>出图服务密钥<input id="edit-service-credential" type="password" autocomplete="off" spellcheck="false" maxlength="4096" placeholder="只在此处输入，不要发送到聊天"></label><label class="check"><input id="edit-remember-credential" type="checkbox" checked> 记住我的 API Key（重启服务后自动连接，不用每次重填）</label><div class="edit-buttons"><button id="edit-connect-submit" type="button" class="button outline">配置 API Key</button><button id="edit-connect-clear" type="button" class="quiet" hidden>清除配置</button></div><p id="edit-connect-status" role="status"></p></details><div class="edit-buttons"><button class="button primary" id="edit-generate" type="submit">开始修改成图 →</button><button class="button outline" id="edit-save" type="button">保存改图任务</button></div><p id="edit-status" role="status">选好两张图，填写要求或上传标注图后，点击“开始修改成图”。出图服务状态见上方说明。</p></form>
    <section class="edit-task" aria-label="完整修改任务"><div class="section-head"><h2>修改说明与交接</h2><select id="edit-history" aria-label="打开已保存的改图任务"><option value="">选择已保存的改图任务</option></select></div><pre id="edit-prompt">选好两张图，填写要求或上传标注图后，保存任务会生成完整修改说明。</pre><div id="edit-task-actions" class="edit-buttons" hidden><a id="edit-download" class="button primary" download>导出改图任务 ↓</a><button id="edit-copy-prompt" class="button outline" type="button">复制修改说明</button><button id="edit-copy-handoff" class="button outline" type="button">复制交接给助手的指令</button><button id="edit-import-result" class="button outline" type="button">导入完成的改图 ＋</button></div><p>导出的 HTML 文件包含原图、参考图、已保存的标注与对照图和修改说明；连接出图服务后可直接修改成图，结果显示在右侧。</p></section>
    <input id="edit-reference-file" type="file" accept="image/jpeg,image/png,image/webp" hidden><input id="edit-annotation-file" type="file" accept="image/jpeg,image/png,image/webp" hidden><input id="edit-target-file" type="file" accept="image/jpeg,image/png,image/webp" hidden><input id="edit-result-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>`;
    const modelPanel=document.createElement('section');modelPanel.id='model-panel';modelPanel.className='model-panel';modelPanel.hidden=true;modelPanel.innerHTML='<div class="section-head"><div><span class="eyebrow">EDIT RESULT TO SKETCHUP</span><h2>由修改后图生成 SketchUp 模型</h2><p id="model-source">先确认构件尺寸和材料，再直接发送到 SketchUp。</p></div><button type="button" class="quiet" id="model-add">＋增加构件</button></div><label>模型名称<input id="model-title" maxlength="160" value="改图结果 · SketchUp 模型"></label><div id="model-components"></div><p id="model-empty" class="model-empty">点击“直接生成 SketchUp 模型”后，这里会出现构件草稿。</p><div id="model-actions" class="model-actions"><button type="button" class="button primary" id="model-save" disabled>直接生成 SketchUp 模型 →</button><span id="model-status" role="status">连接 SketchUp 桥接插件后，将自动新建并保存 .skp 模型。</span></div>';
    $('#edit-view').append(modelPanel);
    const modelButton=document.createElement('button');modelButton.type='button';modelButton.id='edit-model-build';modelButton.className='button outline';modelButton.hidden=true;modelButton.textContent='生成可编辑构件 →';modelButton.onclick=openModelBuilder;$('#edit-continue').after(modelButton);
    $('#model-add').onclick=()=>{E.modelComponents.push(modelComponent());renderModelComponents();};$('#model-save').onclick=()=>void saveModelProject();
    const retry=document.createElement('button');
    retry.type='button';retry.className='button outline';retry.id='edit-retry-preview';retry.hidden=true;retry.textContent='重新加载预览';
    $('#edit-result-state').before(retry);
    retry.onclick=async()=>{
      if(E.busy||!E.task?.resultUrl)return;
      busy(true);
      try{if(await previewResult(E.task))status('已载入保存的成图。');}
      finally{busy(false);}
    };
    bindAnnotation();
    bindCanvas('reference');bindCanvas('target');
    for(const id of ['edit-title','edit-request','edit-preserve','edit-borrow','edit-reference-source'])$('#'+id).oninput=dirty;
    $('#edit-form').onsubmit=e=>{e.preventDefault();void generate();};
    $('#edit-save').onclick=async()=>{
      if(E.busy||!ready())return;busy(true);status('正在保存两张原图、标注和修改说明…');
      try{await saveTask();status('改图任务已保存，尚未生成修改结果。');}
      catch(error){status(error.message);}finally{busy(false);}
    };
    $('#edit-copy-prompt').onclick=()=>copy(E.task?.prompt||'').then(()=>status('修改说明已复制。')).catch(e=>status(e.message));
    $('#edit-copy-handoff').onclick=()=>{if(E.task)void copy('请按这个改图任务进行图像编辑，使用 '+selectedModel()+'。先读取任务与全部输入图，按指定位置借鉴参考并保留原图其余部分。任务：'+(E.task.taskPath||new URL(siteUrl('/api/image-edits/'+E.task.id+'/task.json'),location.origin).href)+'。如当前会话没有画图工具，请明确说明，勿把准备任务当成已完成出图。').then(()=>status('交接指令已复制，可粘贴给支持画图的助手。')).catch(e=>status(e.message));};
    $('#edit-import-result').onclick=()=>$('#edit-result-file').click();
    $('#edit-history').onchange=async e=>{
      const id=e.target.value;if(!id)return;
      if((E.reference||E.target)&&!E.task&&!confirm('打开已保存任务会替换当前尚未保存的改图内容，继续吗？')){e.target.value='';return;}
      const serial=++E.serial;
      try{
        status('正在打开已保存的改图任务…');const task=await request('/api/image-edits/'+id);if(E.serial!==serial)return;
        await loadImage('target',task.assets.target);await loadImage('reference',task.assets.reference);
        setPrevious(task.assets.previous||task.legacyPrevious,task.restoreMode);
        showAnnotation(task.assets.annotation||null,task.assets.annotation?'已载入本轮标注图。':'');
        E.targetBox=task.targetBox;E.referenceBox=task.referenceBox;draw('target');draw('reference');
        $('#edit-title').value=task.title;$('#edit-request').value=task.request;$('#edit-borrow').value=task.borrow;$('#edit-preserve').value=task.preserve;$('#edit-reference-source').value=task.sourceUrl||'';$('#edit-reference-name').textContent='已保存任务的参考图';
        const model=task.attempt?.model||task.result?.model||task.model;
        if(Object.hasOwn(MODELS,model)&&selectedModel()!==model){$('#edit-model').value=model;void refreshService();}
        if(task.attempt||task.resultUrl){
          busy(true);
          try{await follow(task);}catch(error){resultState('error',error.message);status(error.message);}finally{busy(false);}
        }else{displayTask(task);status('已打开保存的改图任务。');}
      }catch(error){status(error.message);}
    };
    $('#edit-result-file').onchange=async e=>{
      const file=e.target.files[0],task=E.task;if(!file||!task)return;
      try{status('正在导入修改结果…');const data=await readFile(file),updated=await request('/api/image-edits/'+task.id+'/result',{image:data});if(E.task?.id===task.id){displayTask(updated);if(await previewResult(updated))status('修改结果已导入，可与原图对比。');}}
      catch(error){status(error.message);}finally{e.target.value='';}
    };
    let serviceRevision=0,serviceState=null;
    async function refreshService(){
      const model=selectedModel(),provider=MODELS[model],revision=++serviceRevision;
      serviceState=null;
      $('#edit-service-credential').value='';
      $('#edit-endpoint').value='';
      $('#edit-workspace').value='';
      $('#edit-workspace-label').hidden=model!==qwenModel;
      $('#edit-endpoint-label').hidden=model!==defaultModel;
      $('#edit-connect-status').textContent='';
      $('#edit-service-state').textContent='正在检查 '+provider.label+' 配置…';
      $('#edit-connect-submit').disabled=true;
      $('#edit-connect-clear').hidden=true;
      const portal=$('#edit-provider-portal');
      portal.href=provider.portal;portal.textContent=provider.provider+' API Key 管理 ↗';
      const guide=$('#edit-provider-guide'),endpoint=$('#edit-model-endpoint');
      guide.hidden=!provider.guide;guide.href=provider.guide||'#';
      endpoint.hidden=!provider.endpoint;endpoint.textContent=provider.endpoint?'API：'+provider.endpoint:'';
      try{
        const service=await request(servicePath(model));
        if(revision!==serviceRevision)return;
        serviceState=service;
        const guest=service.personalKeyRequired?guestCredential(model):null;
        const available=service.available||!!guest?.key;
        const canRemember=model===defaultModel&&!service.personalKeyRequired&&!service.manualAuthentication;
        const remember=$('#edit-remember-credential');
        remember.closest('label').hidden=!canRemember;
        remember.checked=canRemember;
        $('#edit-workspace').value=guest?.workspace||service.workspace||'';
        $('#edit-endpoint').value=service.endpoint||'https://api.ppkey.cc/v1/images/edits';
        $('#edit-endpoint').readOnly=!service.canConfigure;
        $('#edit-endpoint-save').hidden=!service.canConfigure||model!==defaultModel;
        $('#edit-connect').hidden=!service.canConfigure&&!service.personalKeyRequired;
        $('#edit-connect').open=!available;
        $('#edit-connect-clear').hidden=!available;
        $('#edit-connect summary').textContent=service.personalKeyRequired?'配置个人 API Key':'配置出图服务（仅本机）';
        $('#edit-connect-help').textContent=model===hyModel
          ?'使用腾讯云 TokenHub 的 API Key，并在“在线推理 → 视觉模型”开启 HY Image 3.5 后付费。支持上传标注图做局部编辑，生成后自动保存图片；无需填写业务空间 ID。配置仅在当前页面或服务会话内有效。'
          :model===qwenModel
          ?'使用北京地域 API Key，并填写同一业务空间的 ID。配置在本次会话内有效。'
          :canRemember?'选择记住后，重启服务会自动加载本机配置。'
          :'个人 Key 只保存在本机浏览器中，下次打开页面自动使用；点“清除配置”即可删除。';
        $('#edit-service-state').textContent=guest?.key?provider.label+' 个人 API Key 已配置。':service.message;
      }catch{
        if(revision===serviceRevision)$('#edit-service-state').textContent='暂未能连接改图服务，请确认网站仍在运行。';
      }finally{
        if(revision===serviceRevision)$('#edit-connect-submit').disabled=!serviceState;
      }
    }
    const connectNow=async()=>{
      if(E.busy||!serviceState)return;
      const model=selectedModel(),service=serviceState;
      const input=$('#edit-service-credential'),credential=input.value.trim();
      const workspace=$('#edit-workspace').value.trim();
      const feedback=$('#edit-connect-status');
      if(credential.length<16){feedback.textContent='请输入有效的出图服务 API Key。';return;}
      if(model===qwenModel&&!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(workspace)){
        feedback.textContent='请输入阿里云百炼北京地域的业务空间 ID。';return;
      }
      input.value='';
      busy(true);
      try{
        if(service.personalKeyRequired){
          guestCredentials.set(model,{key:credential,workspace});
          saveGuestCredentials(guestCredentials);
        }else{
          await request('/api/image-edits/configure',{model,workspace,credential,remember:$('#edit-remember-credential').checked});
        }
        await refreshService();
        status(MODELS[model].label+' 已配置。点击“开始修改成图”发起实际请求。');
      }catch(error){feedback.textContent=error.message;}
      finally{busy(false);}
    };
    $('#edit-model').onchange=()=>void refreshService();
    $('#edit-endpoint-save').onclick=async()=>{
      if(E.busy||!serviceState?.canConfigure||selectedModel()!==defaultModel)return;
      const button=$('#edit-endpoint-save');
      button.disabled=true;
      try{
        const configured=await request('/api/image-edits/configure',{model:defaultModel,endpoint:$('#edit-endpoint').value.trim()});
        $('#edit-endpoint').value=configured.endpoint;
        $('#edit-connect-status').textContent=configured.message;
      }catch(error){$('#edit-connect-status').textContent=error.message;}
      finally{button.disabled=false;}
    };
    $('#edit-connect-submit').onclick=connectNow;
    for(const id of ['edit-service-credential','edit-workspace'])$('#'+id).onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();void connectNow();}
    };
    $('#edit-connect-clear').onclick=async()=>{
      if(E.busy||!serviceState)return;
      const model=selectedModel();
      busy(true);
      try{
        if(serviceState.personalKeyRequired){
          guestCredentials.delete(model);
          saveGuestCredentials(guestCredentials);
        }else await request('/api/image-edits/configure',{model,clear:true});
        await refreshService();
      }catch(error){$('#edit-connect-status').textContent=error.message;}
      finally{busy(false);}
    };
    void refreshService();
    void refreshTasks().catch(()=>{});
  }
  window.MaterialEditUI={init,async useReference(item){
    if(E.busy){status('正在处理当前改图任务，请完成后再更换参考图。');return;}
    const serial=++E.serial;
    try{status('正在读取参考图…');const image=await imageData(item.image);if(serial!==E.serial)return;await loadImage('reference',image);$('#edit-reference-name').textContent=item.title||'已选参考案例';$('#edit-reference-source').value=item.referenceUrl||item.url||'';status('参考图已选好，请在右侧上传待修改原图。');}
    catch(error){status(error.message);}
  }};
})();
