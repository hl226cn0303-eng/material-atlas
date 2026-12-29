'use strict';
const siteUrl=value=>window.MaterialShare?.url(value)||value;
const siteFetch=(...args)=>window.MaterialShare?window.MaterialShare.fetch(...args):window.fetch(...args);
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const S={meta:null,image:null,photo:null,regions:[],activeId:null,selection:null,tool:'rect',library:[],savedIds:[],caseLinks:{},id:null,scene:'living',style:'warm',result:'web',run:null,panes:[],paneUI:{},searchSerial:0,generation:0,segmentBusy:false,decision:null};
const providers=[{id:'pinterest',name:'Pinterest',mark:'P',home:'https://www.pinterest.com/'},{id:'huaban',name:'花瓣',mark:'花',home:'https://huaban.com/'},{id:'baidu',name:'百度识图',mark:'百',home:'https://graph.baidu.com/pcpage/index?tpl=pc'},{id:'google',name:'Google Lens',mark:'G',home:'https://www.google.com/imghp?hl=zh-CN'}];
let toastTimer,draftTimer,pollTimer,detail=null,largeProvider=null,pointer=null;
const maskCache=new Map();
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function uid(){return 'r-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);}
function material(id){return S.meta?.materials.find(x=>x.id===id);}
function active(){return S.regions.find(x=>x.id===S.activeId);}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,5000);}
function emptyDecision(){return {problem:'',constraints:'',options:[{name:'',reason:'',tradeoffs:''},{name:'',reason:'',tradeoffs:''}],selected:'',reason:'',pending:'',owner:'',outcome:'',rounds:null,revisions:null,adoption:'not-shared',updatedAt:''};}
function decisionFromForm(){return {problem:$('#decision-problem').value.trim(),constraints:$('#decision-constraints').value.trim(),options:[{name:$('#decision-option-a-name').value.trim(),reason:$('#decision-option-a-reason').value.trim(),tradeoffs:$('#decision-option-a-tradeoffs').value.trim()},{name:$('#decision-option-b-name').value.trim(),reason:$('#decision-option-b-reason').value.trim(),tradeoffs:$('#decision-option-b-tradeoffs').value.trim()}],selected:$('#decision-selected').value,reason:$('#decision-reason').value.trim(),pending:$('#decision-pending').value.trim(),owner:$('#decision-owner').value.trim(),outcome:$('#decision-outcome').value.trim(),rounds:$('#decision-rounds').value===''?null:Number($('#decision-rounds').value),revisions:$('#decision-revisions').value===''?null:Number($('#decision-revisions').value),adoption:$('#decision-adoption').value,updatedAt:new Date().toISOString()};}
function applyDecision(value){const d={...emptyDecision(),...(value||{})};d.options=[{...emptyDecision().options[0],...(value?.options?.[0]||{})},{...emptyDecision().options[1],...(value?.options?.[1]||{})}];S.decision=d;for(const [id,val] of [['decision-problem',d.problem],['decision-constraints',d.constraints],['decision-option-a-name',d.options[0].name],['decision-option-a-reason',d.options[0].reason],['decision-option-a-tradeoffs',d.options[0].tradeoffs],['decision-option-b-name',d.options[1].name],['decision-option-b-reason',d.options[1].reason],['decision-option-b-tradeoffs',d.options[1].tradeoffs],['decision-selected',d.selected],['decision-reason',d.reason],['decision-pending',d.pending],['decision-owner',d.owner],['decision-outcome',d.outcome],['decision-rounds',d.rounds??''],['decision-revisions',d.revisions??''],['decision-adoption',d.adoption||'not-shared']])$('#'+id).value=val;updateDecisionStatus();}
function updateDecisionOptions(){const a=$('#decision-option-a-name'),b=$('#decision-option-b-name');if(!a.value&&S.regions[0])a.value=S.regions[0].name+' · '+(material(S.regions[0].materialId)?.name?.split(' / ')[0]||'方向');if(!b.value&&S.regions[1])b.value=S.regions[1].name+' · '+(material(S.regions[1].materialId)?.name?.split(' / ')[0]||'方向');updateDecisionStatus();}
function updateDecisionStatus(){const d=decisionFromForm();const count=d.options.filter(x=>x.name||x.reason||x.tradeoffs).length;const complete=!!(d.problem&&count>=2&&d.selected&&d.reason);$('#decision-option-count').textContent=count+' 个方向';$('#decision-complete').textContent=complete?'已形成判断':(d.selected||d.reason?'进行中':'待填写');$('#decision-complete').classList.toggle('complete',complete);}
async function api(url,body,method){let r;try{r=await siteFetch(url,{method:method||(body===undefined?'GET':'POST'),headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(65000)});}catch(e){throw new Error(['TimeoutError','AbortError'].includes(e.name)?'操作等待超时，请稍后重试。':'后台连接暂时中断，正在检测恢复；参考图和选区已保留。');}let data;try{data=await r.json();}catch{throw new Error('服务没有返回有效结果。请确认网站仍在运行。');}if(!r.ok)throw new Error(data.error||'操作未完成');return data;}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function fill(id,items){for(const item of items){const op=el('option',null,item.name);op.value=item.id;$(id).append(op);}}
function query(){const r=active();if(r&&!r.confirmed&&/^框选表面/.test(r.name))return '';return [r?material(r.materialId)?.en:'',S.meta?.styles.find(x=>x.id===S.style)?.en,S.meta?.scenes.find(x=>x.id===S.scene)?.en,r?'material detail':'interior design'].filter(Boolean).join(' ');}
function providerURL(id,term){const q=encodeURIComponent(term||$('#search-query').value||query());return {baidu:'https://image.baidu.com/search/index?tn=baiduimage&word='+q,google:'https://www.google.com/search?udm=2&q='+q}[id];}
function providerOpenURL(p){
  if(!p?.resultConfirmed||p.mode==='keyword')return '#';
  if(MaterialNative.only(p.id))return verifiedPane(p).state==='ready'?p.url:'#';
  const candidate=String(p?.url||'');
  const hosts={pinterest:/(^|\.)pinterest\.(com|com\.au|co\.uk|ca|de|fr|jp)$/i,huaban:/(^|\.)huaban\.com$/i,baidu:/(^|\.)baidu\.com$/i,google:/(^|\.)google\.(com|com\.au|co\.uk|co\.jp|com\.hk|com\.tw|com\.sg|de|fr|ca)$/i};
  try{const u=new URL(candidate);if(u.protocol==='https:'&&!u.username&&!u.password&&hosts[p?.id]?.test(u.hostname))return u.href;}catch{}
  return '#';
}
function lensUpload(image){
  const form=el('form'),input=el('input'),transfer=new DataTransfer();
  const [prefix,raw]=image.split(',');
  const mime=prefix.slice(5).split(';')[0];
  const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
  transfer.items.add(new File([bytes],'material.'+mime.split('/')[1],{type:mime}));
  input.type='file';input.name='encoded_image';input.files=transfer.files;
  form.action='https://lens.google.com/v3/upload?hl=zh-CN';form.target='_blank';form.rel='noopener noreferrer';
  form.method='post';form.enctype='multipart/form-data';form.hidden=true;form.append(input);
  document.body.append(form);form.submit();form.remove();
}
function manualImageSearch(id){
  const image=searchImage(),site=providers.find(p=>p.id===id);
  if(!image||!site)return toast('请先上传参考图。');
  const dialog=$('#native-handoff'),pin=id==='pinterest';
  dialog.querySelector('h2').textContent=site.name+' · 上传本次图片';
  dialog.querySelector('img').src=image;
  dialog.querySelector('p').textContent='保存下方图片，打开'+site.name+'并登录。'+(pin?'点击搜索框旁的“Pinterest 镜头”，选择“上传文件”。':'点击“以图搜索”，选择“上传图片”。')+'选择刚保存的文件，结果在原站查看。';
  const save=dialog.querySelector('a[download]');
  save.href=image;save.download='魔镜选区-'+Date.now()+'.jpg';
  dialog.querySelector('a[target]').href=site.home;
  dialog.querySelector('a[target]').textContent='2. 打开'+site.name+' ↗';
  dialog.showModal();
}
function teamSearch(p){
  const image=searchImage();
  if(!image)return toast('请先上传参考图。');
  if(image!==S.runImage||!S.run){if(MaterialNative.only(p.id)&&window.MaterialShare?.base===''&&document.querySelector('.chrome-connection')?.dataset.connected==='false')return manualImageSearch(p.id);return void startSearch();}
  if(providerOpenURL(p)!=='#'&&p.items?.length)return window.open(providerOpenURL(p),'_blank','noopener,noreferrer');
  if(p.id==='google'&&image.startsWith('data:image/')){
    try{return lensUpload(image);}catch{}
  }
  if(MaterialNative.only(p.id))return manualImageSearch(p.id);
  window.open(siteUrl('/search-launch.html?provider='+p.id+'&run='+encodeURIComponent(S.run)),'_blank','noopener,noreferrer');
}
async function openProviderURL(p){
  if(window.MaterialShare?.base===''&&S.transport!=='chrome')return teamSearch(p);
  if(p?.transport==='direct'&&p?.resultConfirmed&&providerOpenURL(p)!=='#'){window.open(providerOpenURL(p),'_blank','noopener,noreferrer');return;}
  const image=searchImage();if(!image)return toast('请先上传参考图或框选需要搜索的区域。');
  const mode=$('#browser-mode')?.value||'auto';
  if(mode==='auto'&&S.transport==='service'&&S.run&&S.runImage===image){
    window.open(siteUrl('/search-launch.html?provider='+p.id+'&run='+encodeURIComponent(S.run)),'_blank','noopener,noreferrer');
    return;
  }
  // Chrome owns its result tabs. A missing connection must never open an empty
  // local waiting page or automatically launch another dashboard window.
  if(mode!=='service'){
    const connected=typeof window.checkChrome==='function'&&await window.checkChrome(true);
    if(!connected){window.showChromeRequired();return;}
  }
  // The explicitly selected service transport reserves its own result tab.
  const tab=mode==='service'?window.open(siteUrl('/search-launch.html?provider='+p.id),'_blank'):null;
  if(tab)tab.opener=null;
  if(mode==='service'&&!tab)return toast('请允许魔镜打开新标签页，再点击“打开搜图页”。');
  try{
    if(!S.run||S.runImage!==image||(mode==='service'?S.transport!=='service':S.transport!=='chrome'))await startSearch();
    if(!S.run)throw new Error('搜图尚未启动，请检查浏览器连接后重试。');
    if(S.transport==='chrome'){
      if(tab)tab.close();
      await window.MaterialChrome.call('action',{runId:S.run,provider:p.id,action:{type:'focus'}});
    }else{const target=siteUrl('/search-launch.html?provider='+p.id+'&run='+encodeURIComponent(S.run));if(tab)tab.location.replace(target);else{window.open(target,'_blank','noopener,noreferrer');toast('已启动主机搜图；如新标签页未打开，请再点一次“以图搜图”。');}}
  }catch(e){if(tab&&!tab.closed)tab.location.replace(siteUrl('/search-launch.html?provider='+p.id+'&failed=1'));toast(e.message);}
}
function crop(box){if(!S.photo)return null;if(!box)return S.image;const c=document.createElement('canvas');c.width=Math.max(1,Math.round(box.w*S.photo.naturalWidth));c.height=Math.max(1,Math.round(box.h*S.photo.naturalHeight));c.getContext('2d').drawImage(S.photo,box.x*S.photo.naturalWidth,box.y*S.photo.naturalHeight,box.w*S.photo.naturalWidth,box.h*S.photo.naturalHeight,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.9);}
function searchImage(){return S.selection?crop(S.selection):active()?.box?crop(active().box):active()?.image||S.image;}
function draw(){if(!S.photo)return;const c=$('#reference-canvas'),g=c.getContext('2d');c.width=S.photo.naturalWidth;c.height=S.photo.naturalHeight;g.drawImage(S.photo,0,0);const r=active();if(r?.mask){let mask=maskCache.get(r.mask);if(!mask){mask=new Image();maskCache.set(r.mask,mask);mask.onload=draw;mask.src=r.mask;}if(mask.complete&&mask.naturalWidth)g.drawImage(mask,0,0,c.width,c.height);}if(S.selection){const b=S.selection;g.fillStyle='#0005';g.fillRect(0,0,c.width,c.height);g.drawImage(S.photo,b.x*c.width,b.y*c.height,b.w*c.width,b.h*c.height,b.x*c.width,b.y*c.height,b.w*c.width,b.h*c.height);g.strokeStyle='#fff';g.lineWidth=c.width/200;g.setLineDash([c.width/60,c.width/100]);g.strokeRect(b.x*c.width,b.y*c.height,b.w*c.width,b.h*c.height);g.setLineDash([]);}renderOverlays();}
function renderOverlays(){const host=$('#surface-overlays');host.replaceChildren();for(const r of S.regions){if(!r.box)continue;const b=r.box;const n=el('div','surface-box'+(r.id===S.activeId?' selected':'')+(b.y<.05?' bottom':''));n.style.cssText=`left:${b.x*100}%;top:${b.y*100}%;width:${b.w*100}%;height:${b.h*100}%`;const tag=el('button','surface-tag',r.name);tag.setAttribute('aria-label','选择 '+r.name);tag.onclick=()=>selectRegion(r.id,true);n.append(tag);host.append(n);}}
function renderSurfaces(){const chips=$('#surface-chips');chips.replaceChildren();for(const r of S.regions){const button=el('button','surface-chip'+(r.id===S.activeId?' active':''));if(r.image){const img=el('img');img.src=r.image;img.alt='';button.append(img);}button.append(el('span',null,r.name));button.onclick=()=>selectRegion(r.id,true);chips.append(button);}$('#surface-count').textContent=S.regions.length+' 个材料区域';const r=active();$('#surface-inspector').hidden=!r;if(r){$('#crop-image').src=r.image||crop(r.box);$('#surface-name').value=r.name;$('#surface-material').value=r.materialId;$('#surface-note').value=r.note||'';$('#surface-decision-reason').value=r.decisionReason||'';$('#surface-tradeoffs').value=r.tradeoffs||'';$('#surface-confirmed-by').value=r.confirmedBy||'';$('#surface-outcome').value=r.outcome||'';$('#surface-confirmed').checked=!!r.confirmed;}$('#discovery-title').textContent=r?'匹配 '+r.name:'寻找整体空间的表达';$('#query-image-label').textContent=r?'当前局部 · '+(r.confirmed?'已确认':'待确认'):'整张参考图';$('#search-query').value=query();$('#refine-region').disabled=!r?.box||S.segmentBusy;$('#decision-panel').hidden=!S.image;updateDecisionOptions();draw();renderSaved();window.MaterialCostUI?.render();}
function selectRegion(id,search=false){S.activeId=id;S.selection=null;renderSurfaces();scheduleDraft();if(search&&$('#auto-search').checked)void startSearch();else if(S.run&&S.runRegionId!==id)$('#search-status').textContent='选区已切换。现有结果来自上一次搜索，点击“四站同时搜图”更新。';}
async function readImage(file){if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPG、PNG 或 WebP 图片。');if(file.size>8*1024*1024)throw new Error('图片超过 8 MB。');const u=URL.createObjectURL(file);try{const img=new Image();img.src=u;await img.decode();if(img.naturalWidth*img.naturalHeight>25e6)throw new Error('图片尺寸过大，请先缩小。');const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*scale);c.height=Math.round(img.naturalHeight*scale);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.88);}finally{URL.revokeObjectURL(u);}}
async function showImage(image){const img=new Image();img.src=siteUrl(image);await img.decode();S.image=image;S.photo=img;$('#intake').hidden=true;$('#workbench').hidden=false;draw();}
async function upload(file){try{const data=await readImage(file);if(S.regions.length&&!confirm('更换参考图会清除当前材料区域，已收集的案例会保留。继续？'))return;await stopRun();S.generation++;S.regions=[];S.caseLinks={};S.activeId=null;S.selection=null;maskCache.clear();await showImage(data);renderSurfaces();resetPanes();scheduleDraft();$('#search-status').textContent='图片已就绪，可搜整图或框选局部。';}catch(e){toast(e.message);}}
function setTool(tool){S.tool=tool;$('#rect-tool').classList.toggle('active',tool==='rect');$('#point-tool').classList.toggle('active',tool==='point');$('#stage-hint').textContent=tool==='point'?'点击一个表面，提取真实轮廓':'拖动框选一个表面，松开后同时搜图';}
const canvas=$('#reference-canvas');function point(e){const b=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))};}
canvas.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();pointer=point(e);S.selection=null;canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!pointer||S.tool!=='rect')return;const p=point(e);S.selection={x:Math.min(pointer.x,p.x),y:Math.min(pointer.y,p.y),w:Math.abs(p.x-pointer.x),h:Math.abs(p.y-pointer.y)};draw();};
canvas.onpointerup=e=>{if(!pointer)return;const p=point(e),start=pointer;pointer=null;if(S.tool==='point'){S.selection=null;void segment({point:p});return;}if(!S.selection||S.selection.w<.02||S.selection.h<.02){S.selection=null;const hits=S.regions.filter(r=>r.box&&p.x>=r.box.x&&p.y>=r.box.y&&p.x<=r.box.x+r.box.w&&p.y<=r.box.y+r.box.h).sort((a,b)=>a.box.w*a.box.h-b.box.w*b.box.h);if(hits[0])selectRegion(hits[0].id,true);else draw();return;}if(S.regions.length>=16){S.selection=null;draw();return toast('最多保留 16 个区域，请先删除不需要的区域。');}const box={...S.selection};const r={id:uid(),name:'框选表面 '+(S.regions.filter(x=>x.box).length+1),image:crop(box),box,confirmed:false,materialId:active()?.materialId||'wood',note:'人工框选；请选择并确认材料方向。',decisionReason:'',tradeoffs:'',confirmedBy:'',confirmedAt:'',outcome:''};S.regions.push(r);S.activeId=r.id;S.selection=null;renderSurfaces();scheduleDraft();if($('#auto-search').checked)void startSearch();};
canvas.onpointercancel=()=>{pointer=null;S.selection=null;draw();};
async function classifyRegion(r){
  if(!r?.image||r.classifying||r.confirmed)return;r.classifying=true;const generation=S.generation,initialName=r.name,initialNote=r.note;
  try{const job=await api('/api/analyze',{image:r.image});for(let i=0;i<120;i++){
    await pause(1200);if(generation!==S.generation||!S.regions.some(x=>x.id===r.id))return;
    const j=await api('/api/jobs/'+job.id);if(j.state==='error')return;if(j.state!=='complete')continue;
    const m=j.result.materials[0];if(m&&!r.confirmed&&r.name===initialName&&r.note===initialNote){if(r.cost?.selected||r.cost?.materialName)return;r.materialId=m.id;r.name=m.name.split(' / ')[0]+'局部';r.note='局部图像的 CLIP 材料候选，请结合实际样板确认。';if(S.activeId===r.id)renderSurfaces();else renderOverlays();scheduleDraft();}return;
  }}catch{}finally{r.classifying=false;}
}
canvas.addEventListener('pointerup',()=>{const r=active();if(r?.note==='人工框选；请选择并确认材料方向。')void classifyRegion(r);});
 $('#rect-tool').onclick=()=>setTool('rect');$('#point-tool').onclick=()=>setTool('point');
$('#clear-region').onclick=()=>{
  pointer=null;
  if(S.selection){S.selection=null;draw();toast('已清除临时框选');return;}
  const r=active()?.box?active():S.regions.filter(x=>x.box).at(-1);
  if(!r){toast('当前没有选框；请在参考图片上按住并拖动创建。');return;}
  void stopRun();delete S.caseLinks[r.id];S.regions=S.regions.filter(x=>x.id!==r.id);
  S.activeId=null;S.selection=null;renderSurfaces();resetPanes();scheduleDraft();
  $('#search-status').textContent='已清除「'+r.name+'」。重新框选或点击整图搜图。';toast('已清除：'+r.name);
};
$('#whole-tool').onclick=()=>{S.activeId=null;S.selection=null;renderSurfaces();void startSearch();};
$('#dropzone').onclick=()=>$('#image-file').click();$('#replace-image').onclick=()=>$('#image-file').click();$('#image-file').onchange=e=>{void upload(e.target.files[0]);e.target.value='';};for(const event of ['dragenter','dragover'])$('#dropzone').addEventListener(event,e=>{e.preventDefault();$('#dropzone').classList.add('dragging');});for(const event of ['dragleave','drop'])$('#dropzone').addEventListener(event,e=>{e.preventDefault();$('#dropzone').classList.remove('dragging');if(event==='drop')void upload(e.dataTransfer.files[0]);});document.addEventListener('paste',e=>{if(!$('#edit-view').hidden)return;if(['INPUT','TEXTAREA'].includes(document.activeElement.tagName))return;const item=[...(e.clipboardData?.items||[])].find(x=>x.type.startsWith('image/'));if(item){e.preventDefault();void upload(item.getAsFile());}});
$('#try-example').onclick=async()=>{const r=await siteFetch('/demo-room.jpg');void upload(new File([await r.blob()],'示例空间.jpg',{type:'image/jpeg'}));};
async function segment(options={}){if(!S.image||S.segmentBusy)return;const generation=S.generation,rid=active()?.id;S.segmentBusy=true;$('#auto-segment').disabled=true;$('#refine-region').disabled=true;const status=$('#model-status');status.classList.add('busy');status.textContent='提取轮廓 → 分类材料。首次加载模型需要稍等。';try{const job=await api('/api/segment',{image:S.image,...options});let result;for(let i=0;i<900;i++){await pause(1500);if(generation!==S.generation)return;const j=await api('/api/jobs/'+job.id);if(j.state==='error')throw new Error(j.message);if(j.state==='complete'){result=j.result;break;}if(i%4===0){const meta=await api('/api/status');const loading=meta.segmentation.files.find(f=>f.progress!==null&&f.progress<100);status.textContent=loading?'下载轮廓模型 '+Math.round(loading.progress)+'%':j.message;}}if(!result)throw new Error('轮廓处理超时，可以继续框选搜图。');if(generation!==S.generation)return;const fresh=result.regions.map(r=>({...r,id:uid()}));if(options.box&&rid&&fresh[0]){const at=S.regions.findIndex(r=>r.id===rid);if(at>=0){const previous=S.regions[at];fresh[0]={...fresh[0],id:rid,name:previous.name,materialId:previous.materialId,note:previous.note,confirmed:previous.confirmed,decisionReason:previous.decisionReason||'',tradeoffs:previous.tradeoffs||'',confirmedBy:previous.confirmedBy||'',confirmedAt:previous.confirmedAt||'',outcome:previous.outcome||'',cost:previous.cost};S.regions[at]=fresh[0];S.activeId=rid;}}else{const room=16-S.regions.length;S.regions.push(...fresh.slice(0,room));if(fresh[0]&&room>0)S.activeId=fresh[0].id;}renderSurfaces();status.textContent=result.message+' 材料为候选，请确认。';scheduleDraft();if(fresh.length&&$('#auto-search').checked)void startSearch();}catch(e){status.textContent=e.message;}finally{if(generation===S.generation){S.segmentBusy=false;$('#auto-segment').disabled=false;$('#refine-region').disabled=!active()?.box;status.classList.remove('busy');}}}
$('#auto-segment').onclick=()=>segment();$('#refine-region').onclick=()=>active()?.box&&segment({box:active().box});
for(const id of ['surface-name','surface-note','surface-decision-reason','surface-tradeoffs','surface-confirmed-by','surface-outcome','surface-material','surface-confirmed'])$('#'+id).addEventListener(id==='surface-confirmed'||id==='surface-material'?'change':'input',()=>{const r=active();if(!r)return;r.name=$('#surface-name').value.trim()||'材料表面';r.note=$('#surface-note').value;r.decisionReason=$('#surface-decision-reason').value;r.tradeoffs=$('#surface-tradeoffs').value;r.confirmedBy=$('#surface-confirmed-by').value;r.outcome=$('#surface-outcome').value;if(r.cost&&r.materialId!==$('#surface-material').value){r.cost.selected=null;r.cost.materialName='';}r.materialId=$('#surface-material').value;const confirmed=$('#surface-confirmed').checked;if(confirmed&&!r.confirmedAt)r.confirmedAt=new Date().toISOString();if(!confirmed)r.confirmedAt='';r.confirmed=confirmed;$('#discovery-title').textContent='匹配 '+r.name;renderOverlays();scheduleDraft();});
$('#surface-name').onchange=renderSurfaces;$('#surface-material').addEventListener('change',renderSurfaces);$('#delete-surface').onclick=()=>{const id=S.activeId;S.regions=S.regions.filter(r=>r.id!==id);delete S.caseLinks[id];S.activeId=S.regions[0]?.id||null;S.selection=null;renderSurfaces();scheduleDraft();};
function download(url,name){const a=el('a');a.href=siteUrl(url);a.download=name;document.body.append(a);a.click();a.remove();}
$('#download-crop').onclick=()=>{const image=searchImage();if(image)download(image,(active()?.name||'空间参考')+'.jpg');};
function resetPanes(){S.panes=providers.map(p=>({...p,state:'idle',message:'框选或选择一个表面后，这里显示真实搜图网页。',imageSubmitted:false,items:[],hasFrame:false,revision:0}));S.rawPanes=S.panes;S.paneUI={};$('#provider-grid').replaceChildren();for(const p of S.panes)createPane(p);}
function verifiedPane(p){
  if(p.id==='pinterest'||p.id==='huaban'){
    const valid=p.mode==='image'&&p.state==='ready'&&p.imageSubmitted&&p.resultConfirmed&&MaterialNative.result(p.id,p.url);
    const items=valid?(p.items||[]).map((item,index)=>({...item,searchIndex:index})).filter(item=>MaterialNative.card(p.id,item)):[];
    if(items.length)return {...p,items};
    const rejected=p.state==='ready'||p.mode==='keyword'||p.state==='keyword'||p.state==='reference_ready';
    return {...p,mode:'pending',items:[],hasFrame:false,frame:null,externalLink:null,imageSubmitted:false,resultConfirmed:false,
      ...(rejected?{state:'unconfirmed',message:'还没有收到本次图片的相似结果，请重新上传或在原站检查。'}:{})};
  }
  // Older connectors counted every image on ZCOOL's results URL, including the
  // header advertising banner. A result must actually point to a design case.
  if(p.id!=='zcool'||p.mode==='keyword'||p.state!=='ready')return p;
  const items=(p.items||[]).map((item,index)=>({...item,searchIndex:index})).filter(item=>{try{const u=new URL(item.url);return u.protocol==='https:'&&/(^|\.)zcool\.com\.cn$/.test(u.hostname)&&/^\/(?:work|community)\//.test(u.pathname);}catch{return false;}});
  if(items.length)return {...p,items};
  return {...p,state:'unconfirmed',resultConfirmed:false,imageSubmitted:false,uploadAttempted:!!p.uploadAttempted||!!p.imageSubmitted,hasFrame:false,frame:null,items:[],message:'站酷尚未返回可确认的相似案例。广告图、登录提示和加载页面不计作结果。'};
}
function providerItemSource(p,index){const n=p.items?.[index]?.searchIndex;return {provider:p.id,index:Number.isInteger(n)&&n>=0&&n<32?n:index};}
function mergePanes(incoming){
  const byId=new Map((S.rawPanes||providers).map(p=>[p.id,p]));
  for(const p of incoming||[]){
    const prev=byId.get(p.id);
    if(prev?.transport==='direct'&&prev?.state==='ready'&&p.transport!=='direct'&&p.mode!=='keyword'){if(p.id==='baidu'&&p.products?.length)prev.products=p.products;continue;}
    byId.set(p.id,p);

  }
  return providers.map(base=>byId.get(base.id)||{...base,state:'idle',message:'等待搜图',items:[]});
}
function renderPanes(panes){
  S.rawPanes=mergePanes(panes);
  S.panes=S.rawPanes.map(verifiedPane).map(p=>{
    if(p.id==='baidu'&&S.baiduPending&&!p.resultConfirmed&&p.mode!=='keyword'&&['needs_upload','unconfirmed','error'].includes(p.state))return {...p,state:'searching',message:'正在等待百度后台识图结果…'};
    if(p.id!=='baidu'||S.transport!=='chrome'||!S.directBaiduError)return p;
    if(['error','needs_upload','unconfirmed'].includes(p.state))return {...p,message:'百度后台搜图失败。'+S.directBaiduError+' '+p.message};
    if(['opening','searching'].includes(p.state))return {...p,message:p.message+' 百度后台也未返回结果。'+S.directBaiduError};
    return p;
  });S.panes.forEach(updatePane);
  const baidu=S.panes.find(p=>p.id==='baidu');
  if(baidu?.products?.length)window.MaterialQuoteUI?.setBaiduProducts(S.runRegionId||'__whole__',baidu.products,baidu.url);
  if(S.transport==='chrome')window.MaterialDiagnostics.report('view',{panes:S.panes});
}
function searchSummary(){
  const native=S.panes.filter(p=>p.state==='ready'&&p.resultConfirmed&&p.imageSubmitted&&p.items?.length).length;
  const keyword=S.panes.filter(p=>p.state==='keyword'&&p.items?.length).length;
  const help=S.panes.filter(p=>['login_required','blocked','needs_upload','error','unconfirmed','connection_required'].includes(p.state)).length;
  const direct=S.panes.filter(p=>p.transport==='direct'&&p.state==='ready').length;return native+' / 4 站实时搜图已出图'+(direct?'（含 '+direct+' 站后台搜图）':'')+(keyword?' · '+keyword+' 站为关键词结果':'')+(help?' · '+help+' 路待检查或登录':'')+' · '+(S.transport==='chrome'?'当前浏览器连接器':S.transport==='service'?'主机后台搜图':'正在准备搜图');
}
// Limit thumbnail requests so the public gateway can still carry search progress.
const thumbnailQueue=[];let thumbnailsLoading=0;
function loadSearchThumbnail(img,src,serial=S.searchSerial){
  thumbnailQueue.push({img,src,serial});
  queueMicrotask(pumpSearchThumbnails);
}
function pumpSearchThumbnails(){
  while(thumbnailsLoading<2&&thumbnailQueue.length){
    const job=thumbnailQueue.shift(),{img,src,serial}=job;
    if(serial!==S.searchSerial||!img.isConnected)continue;
    thumbnailsLoading++;let finished=false,timer;
    const finish=()=>{
      if(finished)return;finished=true;clearTimeout(timer);
      img.removeEventListener('load',finish);img.removeEventListener('error',finish);
      thumbnailsLoading--;setTimeout(pumpSearchThumbnails,350);
    };
    img.addEventListener('load',finish,{once:true});img.addEventListener('error',finish,{once:true});
    timer=setTimeout(finish,15000);img.loading='eager';img.src=src;
  }
}
function createPane(p){
  const card=el('article','provider-pane');card.id='pane-'+p.id;
  const header=el('header','provider-header'),identity=el('div','provider-identity');
  identity.append(el('span','provider-mark '+p.id,providers.find(x=>x.id===p.id).mark));
  const title=el('div');title.append(el('h3',null,p.name),el('p','provider-mode','等待选区'));identity.append(title);
  identity.title='使用当前选区，以图搜图并打开完整结果';identity.tabIndex=0;identity.setAttribute('role','button');identity.onclick=()=>void openProviderURL(S.panes.find(x=>x.id===p.id)||p);identity.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();identity.click();}};
  const actions=el('div','provider-actions'),retry=el('button',null,'重试'),expand=el('button',null,'放大'),open=el('button','provider-open','打开搜图页 ↗');
  retry.onclick=()=>retryProvider(p.id);expand.onclick=()=>openLarge(p.id);open.onclick=()=>void openProviderURL(S.panes.find(x=>x.id===p.id)||p);open.title='上传当前选区，打开这个平台的图片搜索结果';actions.append(retry,expand,open);header.append(identity,actions);
  const viewport=el('div','provider-viewport'),image=el('img','provider-frame'),placeholder=el('div','provider-placeholder'),gallery=el('div','provider-gallery');
  image.alt=p.name+' 的真实搜图网页';image.hidden=true;image.draggable=false;bindFrame(image,p.id);
  placeholder.append(el('span','provider-mark '+p.id,providers.find(x=>x.id===p.id).mark),el('p',null,'框选一个表面，同时寻找相似图。'),el('small',null,'真实网页 · 图片搜索'));
  gallery.hidden=true;viewport.append(image,placeholder,gallery);
  const status=el('p','provider-status',p.message);status.setAttribute('role','status');const footer=el('div','provider-footer');
  for(const [label,type]of [['图片','images'],['网页','web'],['重新上传','upload'],['关键词','keyword']]){
    if(type==='keyword'&&MaterialNative.only(p.id))continue;
    const b=el('button',type==='images'?'active':'',label);b.dataset.mode=type;
    b.onclick=()=>{
      if(type==='web'&&!S.panes.find(x=>x.id===p.id)?.hasFrame)return void openProviderURL(S.panes.find(x=>x.id===p.id)||p);
      if(type==='web'||type==='images'){S.paneUI[p.id].mode=type;updatePane(S.panes.find(x=>x.id===p.id));return;}
      if(type==='upload')return void retryProvider(p.id);
      const q=$('#search-query').value.trim()||query();
      if(!q)return toast('请先输入检索词。');
      if(window.MaterialShare?.base==='')window.open(providerURL(p.id,q),'_blank','noopener,noreferrer');
      else void paneAction(p.id,{type,query:q});
    };footer.append(b);
  }
  const connect=el('button','connect-account','在 Chrome 中处理');connect.title='打开当前 Chrome 的真实搜图标签页，沿用此浏览器已有登录';if(window.MaterialShare?.base===''){connect.title='在设备浏览器中访问平台';connect.textContent='访问原站 ↗';}connect.onclick=()=>connectAccount(p.id);
  const resume=el('button','resume-search','继续搜图');resume.hidden=true;resume.onclick=()=>paneAction(p.id,{type:'resume'});
  const handoff=el('button','button primary pane-handoff','在 Chrome 中打开');handoff.hidden=true;if(window.MaterialShare?.base==='')handoff.textContent='访问原站 ↗';handoff.onclick=()=>connectAccount(p.id);placeholder.append(handoff);
  const external=el('a','external-case','查看外部案例 ↗');external.hidden=true;external.target='_blank';external.rel='noopener noreferrer';
  const progress=el('p','provider-progress');progress.hidden=true;
  footer.append(el('span','spacer'),connect,resume);card.append(header,viewport,status,progress,external,footer);$('#provider-grid').append(card);
  S.paneUI[p.id]={card,image,placeholder,gallery,status,mode:'images',revision:-1,galleryKey:'',busy:false};
}
function updatePane(p){
  const ui=S.paneUI[p.id];if(!ui)return;const card=ui.card;
  card.classList.toggle('has-results',!!p.items?.length&&p.resultConfirmed===true);
  card.querySelector('.provider-mode').textContent=p.state==='keyword'?'关键词检索 · 非以图搜图':p.transport==='direct'&&p.state==='ready'?(p.diagnostic?.channel==='backend_browser'?'后台搜图':'后端直连')+' · 已返回 '+(p.items?.length||0)+' 张':p.resultConfirmed&&p.items?.length?'已出图 · '+p.items.length+' 张相似参考':p.uploadAttempted?'已提交局部 · 尚未确认结果':'等待搜图';
  const openButton=card.querySelector('.provider-open');openButton.title='上传当前选区，打开这个平台的图片搜索结果';
  card.querySelector('.connect-account').hidden=false;card.querySelector('.resume-search').hidden=!['login_required','blocked','needs_upload','unconfirmed'].includes(p.state);card.querySelector('.resume-search').textContent=['login_required','blocked'].includes(p.state)?'验证完成，继续搜图':'检查后继续搜图';
  const needsHelp=['login_required','blocked','needs_upload','unconfirmed','connection_required','error'].includes(p.state);
  card.querySelector('.pane-handoff').hidden=!needsHelp;if(window.MaterialShare?.base===''&&S.transport!=='chrome'){card.querySelector('.resume-search').hidden=true;card.querySelector('.pane-handoff').textContent='访问原站 ↗';}else card.querySelector('.pane-handoff').textContent=p.state==='connection_required'?'连接浏览器':['login_required','blocked'].includes(p.state)?'打开原网页登录 / 验证':'在 Chrome 中检查';
  if(!window.MaterialShare&&S.transport==='service'){
    card.querySelector('.connect-account').textContent='在当前浏览器打开';
    card.querySelector('.connect-account').title='通过当前浏览器连接器，在同一窗口的原站标签页登录或验证';
    if(needsHelp)card.querySelector('.pane-handoff').textContent=['login_required','blocked'].includes(p.state)?'打开原网页登录 / 验证':'打开原站检查';
  }
  const external=card.querySelector('.external-case');external.hidden=!p.externalLink;if(p.externalLink)external.href=p.externalLink;
  if(window.MaterialShare?.base===''&&S.transport!=='chrome'){
    const help=card.querySelector('.pane-handoff'),next=card.querySelector('.connect-account');
    const native=MaterialNative.only(p.id);
    const label=p.resultConfirmed?'打开识图结果 ↗':p.id==='google'?'用本机 Lens 搜图 ↗':native?'原站上传图片 ↗':'查看选区 ↗';
    help.textContent=label;
    next.textContent='保存选区';next.title='下载本次搜索使用的图片';
    next.onclick=()=>{const current=searchImage();if(current)download(current,'魔镜选区.jpg');};
    next.hidden=!S.runImage;
    openButton.textContent=label;openButton.title=label;
    if(needsHelp)card.querySelector('.provider-mode').textContent=p.state==='blocked'?'原站限制后台访问':p.state==='login_required'?'原站要求本人登录':p.id==='baidu'?'百度识图暂未返回，请重试':p.id==='google'?'可用本机识图':'本次图片尚未返回结果';
    if(needsHelp&&native)p={...p,message:p.message+' 可点击“连接浏览器”使用本人的原站登录，或保存本次选区到原站上传。'};
    if(needsHelp&&p.id==='google')p={...p,message:p.message+' 点击“用本机 Lens 搜图”可直接提交当前选区；如出现验证，请在原站完成。'};
  }
  if(S.transport==='chrome'&&window.MaterialShare?.base===''){
    const next=card.querySelector('.connect-account');
    if(MaterialNative.only(p.id)){
      next.onclick=()=>manualImageSearch(p.id);next.textContent='手动上传';next.title='保存当前选区并在原站搜图';
    }else if(p.id==='google'&&needsHelp){
      next.onclick=()=>teamSearch(p);next.textContent='本机 Lens ↗';
    }else{
      next.onclick=()=>connectAccount(p.id);next.textContent='查看原站 ↗';
    }
    openButton.textContent=p.resultConfirmed?'打开识图结果 ↗':'查看搜图页 ↗';
  }
  ui.status.textContent=p.message;ui.status.className='provider-status '+p.state;
  const progress=card.querySelector('.provider-progress'),d=p.diagnostic;
  progress.hidden=!d;
  if(d){const stages={finding_entry:'正在找上传入口',entry_missing:'未找到搜图按钮',input_missing:'已打开入口，未找到图片上传框',file_selected:'已选择局部图片',search_requested:'已点击搜索确认',waiting_results:'等待结果页',results_confirmed:'相似图已确认',platform_error:'网页处理失败',blocked:'等待本人验证',login_required:'等待本人登录'};progress.textContent=(stages[d.stage]||'正在检查')+' · 上传框 '+(d.inputCount||0)+' 个'+(d.confirmClicked?' · 已点击确认':'')+' · 有效结果 '+(p.items?.length||0)+' 张';}
  const web=ui.mode==='web',hasItems=(p.items||[]).length>0;ui.image.hidden=!web||!p.hasFrame;ui.gallery.hidden=web||!hasItems;ui.placeholder.hidden=web?p.hasFrame:hasItems;
  if(p.hasFrame&&p.revision!==ui.revision){ui.revision=p.revision;ui.image.src=siteUrl(S.transport==='chrome'?p.frame:'/api/search/runs/'+S.run+'/'+p.id+'/frame?v='+p.revision);}
  if(!p.hasFrame){ui.placeholder.querySelector('p').textContent=p.message;ui.placeholder.querySelector('small').textContent=['queued','opening','searching'].includes(p.state)?'正在读取平台网页…':p.state==='login_required'?'登录由你在本机浏览器中操作':'可重试，或打开原网站继续';}
  for(const b of card.querySelectorAll('[data-mode]')){b.classList.toggle('active',b.dataset.mode===ui.mode);b.disabled=false;b.title='';}
  card.querySelector('.provider-actions button:nth-child(2)').disabled=!p.hasFrame;
  const key=S.run+'|'+ui.mode+'|'+(p.items||[]).map(i=>i.id+'|'+i.image+'|'+i.url).join('~');
  if(ui.galleryKey!==key){ui.galleryKey=key;ui.gallery.replaceChildren();for(const [i,item]of(p.items||[]).entries()){
    const n=el('article','provider-result'),img=el('img');img.loading='lazy';img.alt=item.title;
    if(S.transport==='service'||p.directId){
      let retries=0;
      img.onerror=()=>{
        if(retries++<2){
          setTimeout(()=>{if(img.isConnected){const next=new URL(img.src);next.searchParams.set('retry',String(retries));loadSearchThumbnail(img,next.href);}},2500*retries);
        }else img.alt='预览暂未加载，点击用作参考可重新读取';
      };
    }
    const origin=providerItemSource(p,i);
    if(p.transport==='direct'&&p.directId){loadSearchThumbnail(img,siteUrl('/api/search/direct/'+p.directId+'/image/'+origin.index+'.jpg'));}else if(S.transport==='chrome'){const cache=(S.chromeImages??=new Map()),cacheKey=S.run+'|'+origin.provider+'|'+origin.index+'|'+item.image;if(cache.has(cacheKey)){img.src=cache.get(cacheKey);}else{img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#e9e8e4"/><text x="120" y="120" text-anchor="middle" font-size="14" fill="#777">加载参考图</text></svg>');if(ui.mode==='images'){const runId=S.run;void window.MaterialChrome.call('image',{runId,...origin,expected:item.image}).then(data=>{if(data?.image){cache.set(cacheKey,data.image);if(S.run===runId)img.src=data.image;}}).catch(()=>{img.removeAttribute('src');img.alt='图片暂未能读取，请打开原网页查看';});}}}else loadSearchThumbnail(img,siteUrl('/api/search/runs/'+S.run+'/'+origin.provider+'/image/'+origin.index+'.jpg'));
    const source=el('a',null,item.title||'原始参考 ↗');source.href=item.url;source.target='_blank';source.rel='noopener noreferrer';
    const collect=el('button',null,'+');collect.setAttribute('aria-label','收集这张'+p.name+'案例');collect.onclick=()=>collectProvider(p.id,i,collect);const use=el('button','provider-edit-reference','用作改图参考 →');use.onclick=()=>useProviderForEdit(p.id,i,use);n.append(img,source,collect,use);ui.gallery.append(n);
  }}
  if(largeProvider===p.id&&$('#pane-dialog').open&&p.hasFrame)$('#large-frame').src=ui.image.src;
}
async function closeSearchSession(id,transport){
  if(!id||String(id).startsWith('local-'))return;
  try{if(transport==='chrome')await window.MaterialChrome.call('stop',{runId:id},5000);else await api('/api/search/runs/'+id,undefined,'DELETE');}catch{}
}
function searchBusy(busy){$('#search-all').setAttribute('aria-busy',String(busy));$('#stop-search').hidden=!busy;$('#search-dot').classList.toggle('busy',busy);}
async function stopRun(){
  S.searchSerial++;clearTimeout(pollTimer);
  const id=S.run,transport=S.transport;S.run=null;searchBusy(false);
  void closeSearchSession(id,transport);
}
async function startSearch(){
  const image=searchImage();if(!image)return toast('请先上传参考图。');
  const serial=++S.searchSerial,old=S.run,oldTransport=S.transport,rid=S.activeId,label=active()?.name||'整张参考图';
  const requested=$('#browser-mode')?.value||'auto';
  const providerIds=providers.map(p=>p.id);
  clearTimeout(pollTimer);S.run=null;S.transport=null;S.runRegionId=rid;S.pinRetries=0;S.baiduPending=false;S.directBaiduError=null;S.chromeImages?.clear();void closeSearchSession(old,oldTransport);
  showResult('web');searchBusy(true);resetPanes();
  const status=$('#search-status');
  status.textContent='正在准备四站搜图…';
  if(window.matchMedia?.('(max-width: 760px)').matches){
    $('#search-all').scrollIntoView({block:'start'});
  }
  for(const p of S.panes){p.state='queued';p.message='准备使用 '+label+' 搜图';updatePane(p);}
  try{
    let run,chromeFailed=false;
    if(requested!=='service'){
      const connected=typeof window.checkChrome==='function'&&await window.checkChrome(true);
      if(serial!==S.searchSerial)return;
      if(!connected&&requested==='chrome'){
        window.showChromeRequired();
        for(const p of S.panes){p.state='connection_required';p.message=window.chromeRequirementMessage||'请连接 Chrome 后提交当前图片。';updatePane(p);}
        searchBusy(false);return;
      }
      if(connected){
        status.textContent='正在向四站提交「'+label+'」…';
        try{
          const pending=(S.chromeStartQueue||Promise.resolve()).catch(()=>{}).then(async()=>{
            if(serial!==S.searchSerial)return null;
            const created=await window.MaterialChrome.call('start',{image,providers:providerIds});
            if(serial!==S.searchSerial){await closeSearchSession(created?.id,'chrome');return null;}
            if(!created?.id)throw new Error('Chrome 未返回有效的搜图任务。');
            return created;
          });
          S.chromeStartQueue=pending.catch(()=>{});run=await pending;
        }catch(e){if(requested==='chrome')throw e;chromeFailed=true;}
      }
    }
    if(serial!==S.searchSerial)return;
    const transport=run?'chrome':'service';
    const mobileDirect=transport==='service'&&window.MaterialShare?.base===''&&requested==='auto';
    if(!run){
      status.textContent=(requested==='auto'?(chromeFailed?'Chrome 提交失败，':'Chrome 未连接，'):'')+'正在通过主机向四站提交「'+label+'」…';
      try{
        run=await api('/api/search/runs',{image,providers:mobileDirect?providerIds.filter(id=>id!=='baidu'):providerIds});
      }catch(error){
        if(!mobileDirect)throw error;
        run={id:'local-'+serial,panes:providers.filter(p=>p.id!=='baidu').map(p=>({...p,state:'error',items:[],message:'后台暂时繁忙，可以保存选区到原站搜图。'}))};
      }
      if(serial!==S.searchSerial){void closeSearchSession(run?.id,transport);return;}
      if(!run?.id)throw new Error('主机未返回有效的搜图任务。');
    }
    S.mobileDirect=mobileDirect;S.transport=transport;S.run=run.id;S.runImage=image;renderPanes(run.panes);
    if((mobileDirect||transport==='chrome'&&requested==='auto')&&!S.panes.find(p=>p.id==='baidu')?.resultConfirmed){
      S.baiduPending=true;
      if(mobileDirect)renderPanes([{...providers.find(p=>p.id==='baidu'),state:'searching',items:[],message:'正在提交图片到百度识图…'}]);
      const lookup=(attempt=0)=>api('/api/search/direct/baidu',{image}).then(res=>{
            if(serial!==S.searchSerial||S.run!==run.id)return;
            if(!res.pane?.items?.length)throw Error('没有收到相似图片');
            S.baiduPending=false;
            renderPanes([{...res.pane,directId:res.directId,transport:'direct'}]);
            status.textContent=searchSummary();
            if(String(run.id).startsWith('local-'))searchBusy(false);
            return;
          }).catch(async e=>{
            if(serial!==S.searchSerial||S.run!==run.id)return;
            const pane=S.rawPanes?.find(p=>p.id==='baidu');
            if(!attempt&&!pane?.resultConfirmed&&pane?.mode!=='keyword'){
              await new Promise(resolve=>setTimeout(resolve,1800));
              if(serial!==S.searchSerial||S.run!==run.id)return;
              return lookup(1);
            }
            S.baiduPending=false;S.directBaiduError=e.message;
            if(mobileDirect){status.textContent='百度识图暂未返回，可点击重试。';if(String(run.id).startsWith('local-'))searchBusy(false);}
            if(pane)renderPanes([mobileDirect?{...pane,state:'error',message:'百度识图暂未返回结果，请重试。'}:pane]);
          });
      void lookup();
    }
    if(String(run.id).startsWith('local-')){status.textContent='其他平台暂时繁忙，正在尝试百度识图…';}else void pollRun(serial);
  }catch(e){
    if(serial!==S.searchSerial)return;
    status.textContent=e.message;searchBusy(false);
    for(const p of S.panes){p.state='error';p.message=e.message;updatePane(p);}
  }finally{
    if(serial===S.searchSerial)$('#search-all').setAttribute('aria-busy','false');
  }
}
async function connectAccount(id){
  const image=searchImage();if(!image)return toast('请先上传参考图。');
  if(S.transport==='chrome'&&S.run&&image===S.runImage)return paneAction(id,{type:'focus'});
  const serial=S.searchSerial;
  const connected=typeof window.checkChrome==='function'&&await window.checkChrome(true);
  if(serial!==S.searchSerial||image!==searchImage())return;
  if(!connected){
    window.showChromeRequired?.();window.showChromeSettings?.();
    return toast('请连接当前浏览器的搜图连接器。原站将在当前窗口的新标签页打开。');
  }
  // Start with the same image in this browser, then focus its provider tab.
  // Preserve the prior transport selector; do not send a login to the server.
  const mode=$('#browser-mode'),previous=mode?.value;
  if(mode)mode.value='chrome';
  try{await startSearch();}finally{if(mode&&mode.value==='chrome')mode.value=previous;}
  if(S.transport==='chrome'&&S.runImage===image&&image===searchImage())return paneAction(id,{type:'focus'});
}
async function pollRun(serial,failures=0){
  const id=S.run,transport=S.transport;if(!id||String(id).startsWith('local-')||serial!==S.searchSerial)return;
  try{
    const run=transport==='chrome'?await window.MaterialChrome.call('poll',{runId:id}):await api('/api/search/runs/'+id);
    if(serial!==S.searchSerial||id!==S.run)return;
    renderPanes(run.panes);$('#search-status').textContent=searchSummary();
    $('#search-dot').classList.toggle('busy',run.state==='running');
    $('#stop-search').hidden=run.state!=='running';
    const pin=run.panes?.find(p=>p.id==='pinterest');
    if(transport==='chrome'&&pin?.state==='needs_upload'&&!pin.uploadAttempted&&S.pinRetries<2&&!S.paneUI.pinterest?.busy&&searchImage()===S.runImage){
      S.pinRetries++;
      updatePane({...pin,state:'searching',message:'正在重新加载 Pinterest 镜头（'+S.pinRetries+'/2）…'});
      if(!document.hidden){
        await paneAction('pinterest',{type:'focus'});
        if(serial!==S.searchSerial||S.run!==id)return;
      }
      void paneAction('pinterest',{type:'retry'});
    }
    const needsPoll=run.state==='running'||(run.panes||[]).some(p=>['login_required','blocked','unconfirmed','needs_upload'].includes(p.state));
    if(needsPoll&&!(window.MaterialShare?.base===''&&transport==='service'&&run.state==='settled'))pollTimer=setTimeout(()=>pollRun(serial),run.state==='running'?4000:10000);
  }catch(e){
    if(serial!==S.searchSerial||id!==S.run)return;
    clearTimeout(pollTimer);
    const waiting=S.panes.filter(p=>['queued','opening','searching'].includes(p.state));
    if(failures<5){
      $('#search-status').textContent='暂未收到进度，正在重新连接同一组搜图任务…';
      for(const p of waiting)updatePane({...p,message:'暂未收到 '+p.name+' 进度，正在重新读取…'});
      pollTimer=setTimeout(()=>pollRun(serial,failures+1),Math.min(15000,3000*(failures+1)));
      return;
    }
    for(const p of waiting){
      p.state='error';p.message='暂未读到 '+p.name+' 的搜图进度。可点此分区的“重试”或“打开搜图页”。';updatePane(p);
    }
    $('#search-status').textContent=e.message;searchBusy(false);
  }
}
$('#search-all').onclick=()=>void startSearch().catch(e=>toast(e.message));$('#stop-search').onclick=async()=>{await stopRun();$('#search-status').textContent='已停止本组搜图。点击按钮重新启动。';};
async function retryProvider(id){if(String(S.run).startsWith('local-')||id==='baidu'&&S.mobileDirect)return startSearch();if(!S.run||searchImage()!==S.runImage||S.transport==='service'&&window.MaterialShare?.base===''&&document.querySelector('.chrome-connection')?.dataset.connected==='true')return startSearch();if(S.transport==='chrome')return paneAction(id,{type:'retry'});const p=S.panes.find(x=>x.id===id);p.state='opening';p.message='正在重新连接这个平台';updatePane(p);try{await api('/api/search/runs/'+S.run+'/'+id+'/retry',{});clearTimeout(pollTimer);void pollRun(S.searchSerial);}catch(e){toast(e.message);}}
async function paneAction(id,body){if(!S.run)return toast('请先框选区域并启动搜图。');if(body.type==='resume'&&searchImage()!==S.runImage)return startSearch();const ui=S.paneUI[id];if(ui.busy)return;const run=S.run,serial=S.searchSerial;if(MaterialNative.only(id)&&body.type==='keyword')return;ui.busy=true;try{const p=S.transport==='chrome'?await window.MaterialChrome.call('action',{runId:run,provider:id,action:body}):await api('/api/search/runs/'+run+'/'+id+'/action',body);if(serial!==S.searchSerial||run!==S.run)return;renderPanes(S.rawPanes.map(x=>x.id===id?p:x));$('#search-status').textContent=searchSummary();clearTimeout(pollTimer);void pollRun(serial);}catch(e){if(serial===S.searchSerial&&run===S.run)toast(e.message);}finally{ui.busy=false;}}
function framePoint(img,e){const rect=img.getBoundingClientRect(),scale=Math.min(rect.width/1000,rect.height/740);return {x:Math.max(0,Math.min(999,(e.clientX-rect.left-(rect.width-1000*scale)/2)/scale)),y:Math.max(0,Math.min(739,(e.clientY-rect.top-(rect.height-740*scale)/2)/scale))};}
function bindFrame(img,id){img.onclick=e=>{const provider=typeof id==='function'?id():id;if(provider)void paneAction(provider,{type:'click',...framePoint(img,e)});};let scrollTimer,delta=0;img.addEventListener('wheel',e=>{e.preventDefault();delta+=e.deltaY;clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{const provider=typeof id==='function'?id():id;if(provider)void paneAction(provider,{type:'scroll',delta});delta=0;},180);},{passive:false});}
function openLarge(id){const p=S.panes.find(x=>x.id===id);if(!p?.hasFrame)return toast('此平台还没有生成网页预览，请稍等或重试。');largeProvider=id;$('#pane-dialog-title').textContent=p.name+' · 当前局部搜图';$('#large-frame').src=S.paneUI[id].image.src;$('#pane-dialog').showModal();}
bindFrame($('#large-frame'),()=>largeProvider);$('#pane-dialog').addEventListener('close',()=>largeProvider=null);$('#pane-layout').onchange=e=>$('#provider-grid').classList.toggle('columns',e.target.value==='columns');$('#update-query').onclick=()=>$('#search-query').value=query();
function showResult(name){S.result=name;for(const b of $$('[data-result]')){b.classList.toggle('active',b.dataset.result===name);b.setAttribute('aria-selected',String(b.dataset.result===name));}for(const [key,id]of [['web','web-results'],['cost','cost-results'],['saved','saved-results']])$('#'+id).hidden=name!==key;if(name==='saved')renderSaved();if(name==='cost')window.MaterialCostUI?.render();}
for(const b of $$('[data-result]'))b.onclick=()=>showResult(b.dataset.result);
function currentCaseIds(){if(S.activeId){if(Object.hasOwn(S.caseLinks,S.activeId))return S.caseLinks[S.activeId];if(Object.keys(S.caseLinks).length)return [];return S.library.filter(c=>S.savedIds.includes(c.id)&&c.materials.includes(active()?.materialId)).map(c=>c.id);}return S.savedIds;}
function addToBoard(item,rid=S.activeId){if(!S.library.some(c=>c.id===item.id))S.library.unshift(item);if(!S.savedIds.includes(item.id))S.savedIds.push(item.id);if(rid){S.caseLinks[rid]??=[];if(!S.caseLinks[rid].includes(item.id))S.caseLinks[rid].push(item.id);}renderCollections();scheduleDraft();}
async function collectProvider(id,index,button){
  button.disabled=true;const rid=S.runRegionId,r=S.regions.find(r=>r.id===rid),pane=S.panes.find(p=>p.id===id),displayed=pane?.items?.[index];
  if(!displayed){button.disabled=false;return toast('这张案例已更新，请重新选择。');}
  const origin=providerItemSource(pane,index),runId=S.run;
  try{
    const attributes={materials:r?[r.materialId]:[],description:r?'借鉴 '+r.name+' 的材料表达。':''};let item;
    if(pane.transport==='direct'&&pane.directId){
      const imgData=await dataURL('/api/search/direct/'+pane.directId+'/image/'+origin.index+'.jpg');
      if(!imgData)throw new Error('直连参考图片暂未能读取。');
      item=await api('/api/cases',{...attributes,image:imgData,title:displayed.title,source:pane.url,referenceUrl:displayed.url});
    }else if(S.transport==='chrome'){
      const data=await window.MaterialChrome.call('image',{runId,...origin,expected:displayed.image});
      item=await api('/api/cases',{...attributes,image:data.image,title:displayed.title||data.title,source:pane.url,referenceUrl:data.url});
    }else item=await api('/api/search/runs/'+runId+'/'+id+'/image',{index:origin.index,...attributes});
    addToBoard(item,rid);button.textContent='✓';toast('案例已收进对应表面，并保留来源');
  }catch(e){toast(e.message);}finally{button.disabled=false;}
}
function useEditReference(item){if($('#case-dialog').open)$('#case-dialog').close();switchView('edit');void window.MaterialEditUI.useReference(item);}
async function useProviderForEdit(id,index,button){
  const runId=S.run,pane=S.panes.find(p=>p.id===id),item=pane?.items?.[index];if(!item)return toast('这张参考图已更新，请重新选择。');
  const origin=providerItemSource(pane,index);
  button.disabled=true;
  try{
    let image;
    const visible=button.closest?.('article')?.querySelector?.('img');
    if(visible?.naturalWidth&&visible.complete&&visible.src.startsWith(location.origin+'/')){
      try{
        const copy=document.createElement('canvas');
        copy.width=visible.naturalWidth;copy.height=visible.naturalHeight;
        copy.getContext('2d').drawImage(visible,0,0);
        image=copy.toDataURL('image/jpeg',.95);
      }catch{}
    }
    if(image){useEditReference({...item,image});return;}
    if(pane.transport==='direct'&&pane.directId)image=await dataURL('/api/search/direct/'+pane.directId+'/image/'+origin.index+'.jpg');
    else if(S.transport==='chrome')image=(await window.MaterialChrome.call('image',{runId,...origin,expected:item.image})).image;
    else image=await dataURL('/api/search/runs/'+runId+'/'+origin.provider+'/image/'+origin.index+'.jpg');
    if(!image)throw new Error('参考图片读取失败，请在原网页保存后上传。');
    useEditReference({...item,image});
  }catch(e){toast(e.message);}finally{button.disabled=false;}
}
function card(item){const n=el('article','case-card');const photo=el('button','case-photo');const img=el('img');img.src=siteUrl(item.image);img.alt=item.title;img.loading='lazy';photo.append(img);if(item.ranking?.score!=null)photo.append(el('span','score-badge','参考相关 '+item.ranking.score));photo.onclick=()=>openCase(item);const content=el('div','case-content');content.append(el('span','eyebrow',item.source||'TEAM REFERENCE'),el('h3',null,item.title));const bottom=el('div','case-bottom');bottom.append(el('span',null,(item.materials||[]).map(id=>material(id)?.name.split(' / ')[0]).filter(Boolean).join(' · ')||'整体参考'));const selected=currentCaseIds().includes(item.id);const b=el('button','collect-button'+(selected?' saved':''),selected?'✓':'+');b.setAttribute('aria-label',selected?'移出当前表面':'收进当前表面');b.onclick=()=>{if(selected){if(S.activeId&&Object.hasOwn(S.caseLinks,S.activeId))S.caseLinks[S.activeId]=S.caseLinks[S.activeId].filter(id=>id!==item.id);else{S.savedIds=S.savedIds.filter(id=>id!==item.id);for(const key of Object.keys(S.caseLinks))S.caseLinks[key]=S.caseLinks[key].filter(id=>id!==item.id);}renderCollections();scheduleDraft();}else addToBoard(item);};bottom.append(b);content.append(bottom);const use=el('button','quiet case-edit-reference','用作改图参考 →');use.onclick=()=>useEditReference(item);content.append(use);n.append(photo,content);return n;}
function renderSaved(){$('#saved-grid').replaceChildren(...S.library.filter(c=>currentCaseIds().includes(c.id)).map(card));$('#saved-count').textContent=currentCaseIds().length;}
function renderLibrary(){const q=$('#library-query').value.toLowerCase(),m=$('#library-material').value;$('#library-grid').replaceChildren(...S.library.filter(c=>(!m||c.materials.includes(m))&&(!q||(c.title+' '+c.description).toLowerCase().includes(q))).map(card));$('#library-count').textContent=S.library.length;}
function renderTray(){const items=S.library.filter(c=>S.savedIds.includes(c.id));$('#tray-images').replaceChildren(...items.slice(0,4).map(c=>{const img=el('img');img.src=siteUrl(c.image);img.alt=c.title;return img;}));const surfaces=Object.values(S.caseLinks).filter(ids=>ids.length).length;$('#tray-summary').textContent=items.length?items.length+' 张案例'+(surfaces?' / '+surfaces+' 个材料表面':''):'还没有收集案例';}
function renderCollections(){renderSaved();renderLibrary();renderTray();}
async function loadLibrary(){S.library=(await api('/api/cases')).items;renderCollections();}
function openCase(item){detail=item;$('#case-title').textContent=item.title;$('#case-detail-image').src=siteUrl(item.image);$('#case-detail-note').textContent=item.description||'记录你想借鉴的材料比例、纹理或细节。';$('#case-source').hidden=!(item.referenceUrl||item.url);if(item.referenceUrl||item.url)$('#case-source').href=item.referenceUrl||item.url;$('#case-dimensions').replaceChildren();for(const d of item.ranking?.dimensions||[]){const line=el('div','dimension-row');line.append(el('span',null,d.name),el('span',null,d.value===null?'未参与':d.value+' / 100'));$('#case-dimensions').append(line);}$('#case-collect').textContent=currentCaseIds().includes(item.id)?'已收进当前表面':'收进当前表面 ＋';$('#case-dialog').showModal();}
$('#case-collect').onclick=()=>{if(detail){addToBoard(detail);$('#case-collect').textContent='已收进当前表面';}};
function openImport(){$('#import-material').value=active()?.materialId||'';$('#import-status').textContent='';$('#import-dialog').showModal();}$('#manual-import').onclick=openImport;$('#library-import').onclick=openImport;
$('#import-form').onsubmit=async e=>{e.preventDefault();const rid=S.activeId,b=$('#import-submit');b.disabled=true;$('#import-status').textContent='正在收集案例图片…';try{const image=await readImage($('#case-file').files[0]),m=$('#import-material').value;const item=await api('/api/cases',{image,title:$('#import-title').value,source:$('#import-source').value,description:$('#import-note').value,materials:m?[m]:[]});addToBoard(item,rid);$('#import-dialog').close();$('#import-form').reset();toast('案例已保存，团队同事可以共同查看');}catch(error){$('#import-status').textContent=error.message;}finally{b.disabled=false;}};
function payload(){return {id:S.id,activeId:S.activeId,title:$('#project-title').value,brief:$('#brief').value,image:S.image,regions:S.regions,savedIds:S.savedIds,caseLinks:S.caseLinks,decision:decisionFromForm(),scene:S.scene,style:S.style,theme:document.documentElement.dataset.theme};}
function draftDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('material-atlas-drafts',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function writeDraft(){try{const db=await draftDB();const tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put(payload(),'current');tx.oncomplete=()=>db.close();$('#draft-status').textContent=S.id?'已打开团队看板 · 本机修改已暂存':'本机草稿已保存';}catch{$('#draft-status').textContent='草稿未保存，请保存团队看板。';}}
function scheduleDraft(){clearTimeout(draftTimer);draftTimer=setTimeout(writeDraft,650);}
window.openBoardInChrome=async()=>{
  if(S.chromeOpenPending)return S.chromeOpenPending;
  S.chromeOpenPending=(async()=>{
  let board=S.id;
  if(S.image){const data=await api('/api/boards',payload());S.id=data.id;board=data.id;history.replaceState(null,'',siteUrl(data.url));await writeDraft();}
  return api('/api/chrome/open',board?{board}:{});
  })();
  try{return await S.chromeOpenPending;}finally{S.chromeOpenPending=null;}
};
async function readDraft(){try{const db=await draftDB();return await new Promise(resolve=>{const r=db.transaction('drafts').objectStore('drafts').get('current');r.onsuccess=()=>{resolve(r.result);db.close();};r.onerror=()=>{resolve(null);db.close();};});}catch{return null;}}
async function applyBoard(b){await stopRun();S.generation++;S.id=b.id||null;S.regions=b.regions||[];S.activeId=Object.hasOwn(b,'activeId')?(S.regions.some(r=>r.id===b.activeId)?b.activeId:null):(S.regions.find(r=>r.box)?.id||S.regions[0]?.id||null);S.savedIds=b.savedIds||[];S.caseLinks=b.caseLinks||{};S.scene=b.scene||'living';S.style=b.style||'warm';S.selection=null;S.segmentBusy=false;$('#auto-segment').disabled=false;maskCache.clear();$('#project-title').value=b.title||'未命名材料研究';$('#brief').value=b.brief||'';$('#scene-select').value=S.scene;$('#style-select').value=S.style;applyDecision(b.decision);const contest=new URLSearchParams(location.search).get('contest')==='1';$('#contest-strip').hidden=!contest;if(b.theme)setTheme(b.theme);if(b.image)await showImage(b.image);else{S.image=null;S.photo=null;$('#intake').hidden=false;$('#workbench').hidden=true;$('#decision-panel').hidden=true;}renderSurfaces();renderCollections();resetPanes();$('#model-status').classList.remove('busy');$('#model-status').textContent='可直接框选搜图，也可以先自动提取可见区域。';$('#search-status').textContent='框选后自动同时搜图，或点击“四站同时搜图”。';}
async function copy(text){try{if(navigator.clipboard&&isSecureContext){await navigator.clipboard.writeText(text);return;}}catch{}const n=el('textarea');n.value=text;n.style.cssText='position:fixed;opacity:0';document.body.append(n);n.select();const ok=document.execCommand('copy');n.remove();if(!ok)throw new Error('看板已保存，可复制浏览器地址栏链接。');}
$('#save-board').onclick=async()=>{const b=$('#save-board');b.disabled=true;try{const data=await api('/api/boards',payload());S.id=data.id;history.replaceState(null,'',siteUrl(data.url));await writeDraft();const office=window.MaterialShare?location.origin:((['localhost','127.0.0.1'].includes(location.hostname)?S.meta.addresses.find(x=>x.includes('192.168.'))||S.meta.addresses[0]:null)||location.origin);await copy(office+siteUrl(data.url));toast('团队看板已保存，分享链接已复制');}catch(e){toast(e.message);}finally{b.disabled=false;}};
async function loadBoards(){const items=(await api('/api/boards')).items;$('#boards-list').replaceChildren(...items.map(b=>{const n=el('button','board-card');n.append(el('span','eyebrow','MATERIAL STUDY'),el('h3',null,b.title),el('p',null,b.regionCount+' 项材料 · '+b.caseCount+' 张案例'),el('time',null,new Date(b.updatedAt).toLocaleString('zh-CN')));n.onclick=async()=>{try{await writeDraft();await applyBoard(await api('/api/boards/'+b.id));history.replaceState(null,'',siteUrl('/?board='+b.id));switchView('studio');}catch(e){toast(e.message);}};return n;}));}
function switchView(name){for(const n of $$('.nav[data-view]'))n.classList.toggle('active',n.dataset.view===name);for(const key of ['studio','edit','library','products','boards'])$('#'+key+'-view').hidden=name!==key;if(name==='library')void loadLibrary().catch(e=>toast(e.message));if(name==='products')void window.MaterialCostUI?.reload().catch(e=>toast(e.message));if(name==='boards')void loadBoards().catch(e=>toast(e.message));}
for(const n of $$('.nav[data-view]'))n.onclick=()=>switchView(n.dataset.view);$('#show-board').onclick=()=>{switchView('studio');showResult('saved');};$('#new-project').onclick=async()=>{if(S.image&&!confirm('开始新的材料研究？请先保存需要保留的团队修改。'))return;await applyBoard({});history.replaceState(null,'',siteUrl('/'));scheduleDraft();};
function setTheme(value){document.documentElement.dataset.theme=value;$('#theme-select').value=value;localStorage.setItem('atlas-theme',value);scheduleDraft();}$('#theme-select').onchange=e=>setTheme(e.target.value);$('#project-title').oninput=scheduleDraft;$('#brief').oninput=scheduleDraft;$('#scene-select').onchange=e=>{S.scene=e.target.value;$('#search-query').value=query();scheduleDraft();};$('#style-select').onchange=e=>{S.style=e.target.value;$('#search-query').value=query();scheduleDraft();};$('#library-query').oninput=renderLibrary;$('#library-material').onchange=renderLibrary;
for(const id of ['decision-problem','decision-constraints','decision-option-a-name','decision-option-a-reason','decision-option-a-tradeoffs','decision-option-b-name','decision-option-b-reason','decision-option-b-tradeoffs','decision-reason','decision-pending','decision-owner','decision-outcome','decision-rounds','decision-revisions'])$('#'+id).addEventListener('input',()=>{S.decision=decisionFromForm();updateDecisionStatus();scheduleDraft();});for(const id of ['decision-selected','decision-adoption'])$('#'+id).addEventListener('change',()=>{S.decision=decisionFromForm();updateDecisionStatus();scheduleDraft();});
for(const b of $$('.close-dialog'))b.onclick=()=>b.closest('dialog').close();$('#lan-button').onclick=()=>{
  const team='https://material-team--hl226-desktop-r4450nf.uua2a.ai/';
  const address=['127.0.0.1','localhost'].includes(location.hostname)?team:(window.MaterialShare?.home()||location.origin+'/');
  const host=$('#lan-addresses'),row=el('div','lan-row'),copyLink=el('button','button outline','复制链接');
  const status=el('p');status.setAttribute('role','status');
  copyLink.onclick=async()=>{try{await copy(address);status.textContent='已复制团队入口';}catch{status.textContent='请长按或选中链接复制';}};
  const link=el('a',null,address);link.href=address;link.style.overflowWrap='anywhere';
  row.append(link,copyLink);host.replaceChildren();
  if(address===team){
    const qr=el('img');qr.alt='扫码打开魔镜团队版';qr.src='data:image/png;base64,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';
    qr.style.cssText='display:block;width:min(210px,100%);margin:8px auto';host.append(qr);
  }
  host.append(row,status);
  if(navigator.share){
    const send=el('button','button primary','系统分享');
    send.onclick=async()=>{try{await navigator.share({title:'魔镜 · AI方案比选与协同平台 · 团队版',text:'打开魔镜，搜图、查材料和估算费用。',url:address});}catch(e){if(e.name!=='AbortError')status.textContent='请改用复制链接';}};
    host.append(send);
  }
  $('#lan-dialog').showModal();
};
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function decisionSelectionLabel(d){return d.selected==='a'?d.options[0].name||'方向 A':d.selected==='b'?d.options[1].name||'方向 B':d.selected==='hold'?'暂缓，先补资料':'尚未决定';}
function decisionSheetHTML(d,b){const option=(o,label)=>`<article class="option"><small>${esc(label)}</small><h2>${esc(o.name||label)}</h2><p>${esc(o.reason||'尚未填写')}</p><div class="tradeoff"><strong>代价 / 待核项</strong><br>${esc(o.tradeoffs||'尚未填写')}</div></article>`;return `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(b.title||'项目决策单')} · 魔镜</title><style>body{margin:0;background:#f4f3f1;color:#191919;font:14px/1.8 'Microsoft YaHei',sans-serif}main{max-width:1060px;margin:auto;padding:42px 30px}header{border-bottom:1px solid #ddd;padding-bottom:22px}small,.muted{color:#888;font-size:11px}h1,h2{font-family:SimSun,serif;font-weight:400}h1{font-size:32px}h2{font-size:22px}.hero{width:100%;max-height:380px;object-fit:contain;background:#e9e8e4;margin:24px 0}.context,.result,.metric{border-top:1px solid #ddd;padding:20px 0}.context-grid,.options,.metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.options{margin-top:18px}.option{background:#fff;padding:18px;border:1px solid #ddd}.option p{white-space:pre-wrap}.tradeoff{margin-top:14px;padding-top:10px;border-top:1px solid #eee;font-size:12px;color:#666}.result{background:#eef0ea;padding:20px;margin-top:18px}.result p,.pending{white-space:pre-wrap}.metrics{grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px}.metric{padding:12px;background:#fff;border:0}.metric strong{display:block;font-size:20px;font-weight:400}footer{border-top:1px solid #ddd;margin-top:30px;padding-top:15px;color:#888;font-size:11px}@media(max-width:680px){main{padding:25px 16px}.context-grid,.options,.metrics{grid-template-columns:1fr}}</style><main><header><div>MAGIC MIRROR / AI DECISION SHEET</div><h1>${esc(b.title||'未命名材料研究')}</h1><p class="muted">${esc(b.brief||'把参考图整理成可讨论、可追溯的方案判断。')}</p><small>${new Date().toLocaleDateString('zh-CN')} · ${esc(d.owner||'未填写确认人')}</small></header>${b.image?`<img class="hero" src="${b.image}" alt="空间参考图">`:''}<section class="context"><h2>本轮要解决的问题</h2><p>${esc(d.problem||'尚未填写')}</p><div class="context-grid"><div><small>项目约束 / 不可碰的边界</small><p>${esc(d.constraints||'尚未填写')}</p></div><div><small>本轮结论</small><p><strong>${esc(decisionSelectionLabel(d))}</strong></p><p>${esc(d.reason||'尚未填写判断依据')}</p></div></div></section><section class="options"><div>${option(d.options[0],'OPTION A')}</div><div>${option(d.options[1],'OPTION B')}</div></section><section class="result"><small>NEXT / FOLLOW-UP</small><h2>下一步待核项</h2><p class="pending">${esc(d.pending||'暂无')}</p><small>最终结果 / 反馈</small><p>${esc(d.outcome||'尚未记录')}</p></section><section class="metric"><small>EVIDENCE / 仅记录事实，不填想象</small><div class="metrics"><div class="metric"><span class="muted">讨论轮次</span><strong>${d.rounds??'—'}</strong></div><div class="metric"><span class="muted">效果图返工次数</span><strong>${d.revisions??'—'}</strong></div><div class="metric"><span class="muted">沟通单状态</span><strong>${d.adoption==='adopted'?'已采纳':d.adoption==='shared'?'已转发':d.adoption==='revised'?'要求修改':'未发送'}</strong></div></div></section><footer>魔镜 · AI方案比选与协同平台。本单记录本轮判断与协同结果，材料与施工仍需项目资料确认。</footer></main></html>`;}
$('#export-decision').onclick=()=>{const d=decisionFromForm(),b=payload(),u=URL.createObjectURL(new Blob([decisionSheetHTML(d,b)],{type:'text/html;charset=utf-8'}));download(u,(b.title||'项目决策单').replace(/[\\/:*?"<>|]/g,'_')+'-决策单.html');setTimeout(()=>URL.revokeObjectURL(u),12000);$('#decision-status').textContent='已导出一页决策单，可直接转发或打印为 PDF。';};
$('#copy-decision').onclick=async()=>{const d=decisionFromForm(),b=payload(),summary=[`项目：${b.title||'未命名材料研究'}`,`问题：${d.problem||'未填写'}`,`方向 A：${d.options[0].name||'未填写'}`,`方向 B：${d.options[1].name||'未填写'}`,`结论：${decisionSelectionLabel(d)}`,`依据：${d.reason||'未填写'}`,`待核项：${d.pending||'暂无'}`,`状态：${d.adoption==='adopted'?'已采纳':d.adoption==='shared'?'已转发':d.adoption==='revised'?'要求修改':'未发送'}`].join('\n');try{await copy(summary);$('#decision-status').textContent='决策摘要已复制，可直接粘贴到微信群、邮件或会议纪要。';}catch(e){$('#decision-status').textContent=e.message;}};
function decisionRecord(r){const rows=[['选择理由',r.decisionReason],['放弃项与风险',r.tradeoffs],['确认人',r.confirmedBy],['确认时间',r.confirmedAt?new Date(r.confirmedAt).toLocaleString('zh-CN'):''],['落地反馈',r.outcome]].filter(([,value])=>value);return rows.length?`<div class="decision-record-export"><h3>判断记录</h3>${rows.map(([label,value])=>`<div><strong>${label}</strong><p>${esc(value)}</p></div>`).join('')}</div>`:'<div class="decision-record-export empty"><h3>判断记录</h3><p>尚未填写选择理由与项目反馈。</p></div>';}
async function dataURL(url){if(!url)return '';if(url.startsWith('data:image/'))return url;const r=await siteFetch(url);if(!r.ok)return '';const blob=await r.blob();return new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>resolve('');reader.readAsDataURL(blob);});}
$('#export-board').onclick=async()=>{const button=$('#export-board');button.disabled=true;try{const b=payload(),items=S.library.filter(c=>b.savedIds.includes(c.id)),images=new Map();await Promise.all(items.map(async c=>images.set(c.id,await dataURL(c.image))));const renderCases=items=>items.map(c=>`<article><img src="${images.get(c.id)}" alt="${esc(c.title)}"><small>${esc(c.source)}</small><h3>${esc(c.title)}</h3><p>${esc(c.description)}</p>${c.url?`<a href="${esc(c.referenceUrl||c.url)}" target="_blank" rel="noopener noreferrer">原始来源 ↗</a>`:''}</article>`).join('');const linked=new Set(Object.values(b.caseLinks).flat());const sections=b.regions.map(r=>{const refs=items.filter(c=>b.caseLinks[r.id]?.includes(c.id)||(!Object.keys(b.caseLinks).length&&c.materials.includes(r.materialId)));return `<section><aside>${r.image?`<img class="crop" src="${r.image}" alt="局部">`:''}<h2>${esc(r.name)}</h2><p>${esc(material(r.materialId)?.name)}</p><p>${esc(r.note)}</p><small>${r.confirmed?'设计师已确认方向与判断':'材料方向与判断待确认'}</small>${decisionRecord(r)}${window.MaterialCostUI?.exportRegion(r)||''}</aside><div class="cases">${refs.length?renderCases(refs):'<p>此表面尚未收集案例。</p>'}</div></section>`;}).join('');const general=items.filter(c=>!linked.has(c.id));const html=`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(b.title)} · 魔镜</title><style>body{margin:0;background:#f4f3f1;color:#191919;font:14px/1.8 'Microsoft YaHei',sans-serif}main{max-width:1200px;margin:auto;padding:40px}h1,h2,h3{font-family:SimSun,serif;font-weight:400}h1{font-size:36px}small{color:#888}.hero{max-width:100%;max-height:550px;object-fit:contain}.asset-purpose{margin:25px 0;padding:18px 20px;border-left:3px solid #191919;background:#fff;font-size:12px}.asset-purpose strong{display:block;margin-bottom:5px}section{display:grid;grid-template-columns:260px 1fr;gap:35px;border-top:1px solid #ddd;padding:30px 0;break-inside:avoid}.crop{width:100%;max-height:230px;object-fit:contain}.cases{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.cases img{width:100%;max-height:300px;object-fit:cover}.cases p{font-size:11px}a{color:#555;overflow-wrap:anywhere}.decision-record-export{margin-top:16px;padding-top:12px;border-top:1px solid #ddd;font-size:11px}.decision-record-export h3{font-size:16px;margin:0 0 8px}.decision-record-export div{margin-top:8px}.decision-record-export strong{font-size:10px}.decision-record-export p{margin:2px 0;white-space:pre-wrap}.decision-record-export.empty{color:#888}.cost-export{font-size:11px;overflow-wrap:anywhere}.cost-export h3{font-size:17px}.cost-export .cost-lines>div{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #ddd}.cost-export ul{padding-left:16px}.cost-project{margin:25px 0;padding:20px;border:1px solid #ddd}footer{border-top:1px solid #ddd;padding-top:20px;font-size:11px;color:#888}@media(max-width:650px){main{padding:20px}section{grid-template-columns:1fr}.cases{grid-template-columns:repeat(2,minmax(0,1fr))}}@media print{body{background:white}main{padding:10px}}</style><main><header><small>魔镜 / MATERIAL REFERENCE BOARD</small><h1>${esc(b.title)}</h1><p>${esc(b.brief)}</p><small>${new Date().toLocaleDateString('zh-CN')} · ${b.regions.length} 个区域 · ${items.length} 张案例</small></header><div class="asset-purpose"><strong>为什么记录判断</strong>魔镜不只保存图片和报价，也记录为什么选择、谁确认以及落地后的效果。AI提供候选，设计师完成取舍与确认，项目反馈再成为个人和团队下一次可复用的判断依据。</div>${b.image?`<img class="hero" src="${b.image}" alt="空间参考图">`:''}${window.MaterialCostUI?`<div class="cost-project">${MaterialCostUI.exportProject()}</div>`:''}${sections}${general.length?`<section><aside><h2>整体空间参考</h2></aside><div class="cases">${renderCases(general)}</div></section>`:''}<footer>材料名称是设计方向，需结合样板确认。参考案例保留原始来源，图片归原作者所有。判断记录用于复盘和复用，最终决策仍由项目责任人确认。界面研究参考 i-am-neon/material-search。<br>本看板包含图片，可直接打开或通过浏览器打印为 PDF。</footer></main></html>`;const u=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));download(u,(b.title||'材料看板').replace(/[\\/:*?"<>|]/g,'_')+'.html');setTimeout(()=>URL.revokeObjectURL(u),15000);toast('已导出含判断记录、图片、费用和来源的独立看板');}catch(e){toast(e.message);}finally{button.disabled=false;}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.run){clearTimeout(pollTimer);void pollRun(S.searchSerial);}else clearTimeout(pollTimer);});
async function init(){const initialGeneration=S.generation;resetPanes();try{window.MaterialEditUI?.init();}catch{toast("改图面板未能启动，请刷新页面。");}try{S.meta=await api('/api/status');for(const id of ['#surface-material','#import-material','#library-material'])fill(id,S.meta.materials);fill('#scene-select',S.meta.scenes);fill('#style-select',S.meta.styles);void loadLibrary().catch(()=>toast('案例库暂时无法加载，仍可上传图片。'));void window.MaterialCostUI?.init().catch(()=>toast('报价暂未加载。'));const id=new URLSearchParams(location.search).get('board');const b=id?await api('/api/boards/'+encodeURIComponent(id)):await readDraft();if(initialGeneration!==S.generation||S.image||S.run)return;if(b)await applyBoard(b);else{const theme=localStorage.getItem('atlas-theme');if(['paper','dark','gallery'].includes(theme))setTheme(theme);}$('#search-query').value=query();}catch(e){toast(e.message);}}
window.addEventListener('pagehide',e=>{
  if(!e.persisted&&S.transport==='service'&&S.run&&!String(S.run).startsWith('local-')){
    void fetch(siteUrl('/api/search/runs/'+S.run),{method:'DELETE',keepalive:true}).catch(()=>{});
  }
});
const mobileSearch=el('button','button primary phone-search','四站同时搜图');
mobileSearch.type='button';
mobileSearch.onclick=()=>$('#search-all').click();
$('#model-status').before(mobileSearch);
const studioReady=init();
window.addEventListener('material-chrome-relay',async event=>{
  await studioReady;
  const {command,payload:request,result}=event.detail;
  if(command==='stop'){if(S.run===request.runId){S.run=null;searchBusy(false);$('#search-status').textContent='本组搜图已停止。';}return;}
  if(command==='start'){S.searchSerial++;clearTimeout(pollTimer);S.run=result.id;S.runImage=request.image;S.runRegionId=S.activeId;S.transport='chrome';showResult('web');}
  if(S.run===result.id){renderPanes(result.panes);$('#search-status').textContent=searchSummary();searchBusy(result.state==='running');}
});
void studioReady.then(()=>{if(new URLSearchParams(location.search).get('tab')==='cost')showResult('cost');});
