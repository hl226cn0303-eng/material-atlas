import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {normalizeReference} from './core.mjs';
import {defaultImageModel,imageModels,isImageModel} from './image-provider.mjs';

export const editService={available:false,model:'gpt-image-2',message:'自动改图服务尚未连接。可保存并导出改图任务，在支持画图的会话中继续。'};
const clean=(v,max=3000)=>typeof v==='string'?v.trim().slice(0,max):'';
export function editBox(value){
  if(value==null)return null;
  const {x,y,w,h}=value;
  if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1.000001||y+h>1.000001)throw new Error('改图选区超出图片范围，请重新框选。');
  return {x,y,w,h};
}
function area(box){return box?`左上角 (${Math.round(box.x*100)}%, ${Math.round(box.y*100)}%)，宽 ${Math.round(box.w*100)}%，高 ${Math.round(box.h*100)}%`:'未框选，请根据下方文字定位';}
export function editBrief(body){
  const request=clean(body.request),borrow=clean(body.borrow,1200),preserve=clean(body.preserve,1600);
  const annotated=Boolean(body.annotation);
  const previous=Boolean(body.previous);
  const mode=previous&&body.restoreMode==='restore'?'restore':'auto';
  const source=annotated?'图4':'图3';
  if(!request&&!annotated)throw new Error('请填写待修改图片的修改要求。');
  const referenceBox=editBox(body.referenceBox),targetBox=editBox(body.targetBox);
  const title=clean(body.title,160)||'参考图局部修改';
  const sourceUrl=normalizeReference(body.sourceUrl)||null;
  const model=isImageModel(body.model)?body.model:defaultImageModel;
  const prompt=[
    previous?'任务：在当前成图上做局部修订。以本轮文字及截图注释为准，只输出修订后的图1。':'任务：以参考案例指导原图的局部室内／建筑设计修改。',
    '使用模型：'+model+'。',
    '输入图1 target.jpg：待修改原图，是输出画面的基础。',
    previous?'输入图2 reference.jpg：设计参考。仅在本轮明确要求借鉴时使用，恢复旧效果时忽略图2。':'输入图2 reference.jpg：设计参考，只借鉴指定元素，不把整张参考图当成输出画面。',
    ...(annotated?[
      '输入图3 annotation.jpg：用户的修改要求截图。对照图1识别圈线、箭头所指的部位，逐字阅读截图中的修改意见。截图可能带边框或界面，按场景特征对齐。',
      '仅调整标注指定的区域。图3中的圈线、箭头、说明文字、水印和界面都不要画入成图。范围外保留图1的细节和原有文字。'
    ]:[]),
    ...(previous?[
      `输入${source} previous.jpg：修改前的对照原图。图1是本轮底图，${source}是恢复局部时的唯一依据。`,
      '图3 annotation.jpg中的圈线、箭头和文字说明是本轮修改意图的最高优先级。出现“保留之前的”“恢复”“改回原来”等表达时，按文字要求从previous恢复对应区域。',
      mode==='restore'
        ?`必须将指定部位从图1的现状替换为${source}同一位置的原有设计。清除冲突的新增元素，恢复原来的造型、颜色、材质和照明。`
        :`若标注或文字提到“保留之前的”“恢复”“改回原来”等，必须将该部位还原到${source}，移除图1中覆盖该部位的新增元素。其他修改按本轮要求执行。`,
      '范围之外严格沿用图1。不要带回对照图中的其他改动、说明文字、尺寸线或水印。'
    ]:[]),
    `参考图借鉴区域：${area(referenceBox)}。`,
    `待修改原图操作区域：${annotated&&!targetBox?'按图3标注定位':area(targetBox)}。`,
    ...(borrow?[`借鉴内容：${borrow}`]:previous?[]:['借鉴内容：按用户修改要求理解参考图中的材料、纹理或细节。']),
    `用户修改要求：${request||'按图3标注和文字要求进行局部修改。'}`,
    `保留要求：${preserve||'保留原图视角、空间结构、透视关系，以及未被要求修改的其他部分。'}`,
    '带框图片仅用于定位，框线和标注不应出现在最终图中。',
    '将新元素融入原图的透视、尺度、光照和阴影。输出一张修改完成的图片。'
  ].join('\n');
  return {title,sourceUrl,request,borrow,preserve,referenceBox,targetBox,prompt,model,restoreMode:mode};
}
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const inputFiles={target:'target.jpg',reference:'reference.jpg',annotation:'annotation.jpg',previous:'previous.jpg',targetMarked:'target-marked.jpg',referenceMarked:'reference-marked.jpg'};
const assets=new Set([...Object.values(inputFiles),'result.jpg','task.json','brief.html']);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// A coarse visual warning, not a verdict on the design or an automatic retry.
export async function smallEditDelta(target,result){
  const sample=bytes=>sharp(bytes).resize(64,36,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const [a,b]=await Promise.all([sample(target),sample(result)]);
  let sum=0,changed=0;
  for(let i=0;i<a.length;i+=3){
    const diff=(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
    sum+=diff;
    if(diff>30)changed++;
  }
  return sum/(a.length/3)<11&&changed/(a.length/3)<.08;
}

export function editStore(root,{readImage,generateImage}={}){
  const folder=id=>{if(!idPattern.test(id))throw new Error('改图任务标识无效。');return path.join(root,id);};
  async function read(id){
    const dir=folder(id),task=JSON.parse(await fs.readFile(path.join(dir,'task.json'),'utf8'));
    task.id=id;task.taskPath=path.join(dir,'task.json');
    for(const [role,file]of Object.entries(inputFiles)){
      if(task.inputs[role])task.inputs[role]={...task.inputs[role],file,path:path.join(dir,file)};
    }
    return task;
  }
  // Pre-versioned tasks only have a short id in the title. Never attach
  // an image by title alone. Verify the actual clean result after normalization.
  async function legacySource(task){
    // Newly created versioned tasks must not guess a prior source. A completed
    // pre-fix task can still be repaired when its title and clean result match.
    if(task.inputs.previous||task.previousSourceTaskId||!task.inputs.annotation||(!task.result&&task.lineageVersion))return null;
    const short=/^局部修改 · ([a-f0-9]{8})$/.exec(task.title)?.[1];
    if(!short)return null;
    const matches=(await fs.readdir(root)).filter(n=>idPattern.test(n)&&n.startsWith(short)&&n!==task.id);
    if(matches.length!==1)return null;
    const id=matches[0];
    try{
      const raw=await fs.readFile(path.join(folder(id),'result.jpg'));
      const normalized=await readImage('data:image/jpeg;base64,'+raw.toString('base64'));
      const current=await fs.readFile(task.inputs.target.path);
      if(!normalized.buffer.equals(current)&&!raw.equals(current))return null;
      await fs.access(path.join(folder(id),'target.jpg'));
      return id;
    }catch{return null;}
  }
  const publicTask=task=>({...task,assets:Object.fromEntries(Object.keys(task.inputs).map(k=>[k,'/api/image-edits/'+task.id+'/'+task.inputs[k].file])),resultUrl:task.result?'/api/image-edits/'+task.id+'/result.jpg':null});
  const generating=new Set();
  async function save(task){
    await fs.writeFile(task.taskPath+'.tmp',JSON.stringify(task,null,2));
    await fs.rename(task.taskPath+'.tmp',task.taskPath);
  }
  async function refreshBrief(task){
    const images={};
    for(const [role,input] of Object.entries(task.inputs||{}))images[role]=await fs.readFile(input.path);
    const label={target:'图1：待修改原图',reference:'图2：设计参考',annotation:'图3：修改要求图',previous:images.annotation?'图4：修改前对照':'图3：修改前对照',targetMarked:'待修改位置标注',referenceMarked:'参考借鉴位置标注'};
    const picture=(role)=>`<figure><img src="data:image/jpeg;base64,${images[role].toString('base64')}" alt="${esc(label[role]||role)}"><figcaption>${esc(label[role]||role)}</figcaption></figure>`;
    const ordered=['target','reference','annotation','previous','targetMarked','referenceMarked'].filter(role=>images[role]);
    const html=`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(task.title)}</title><style>body{font:15px/1.8 system-ui,sans-serif;color:#252525;background:#f4f3f1;margin:0}main{max-width:1100px;margin:auto;padding:30px}.images{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{width:100%;max-height:550px;object-fit:contain}pre{white-space:pre-wrap;background:white;padding:24px;border-radius:12px}a{color:inherit}@media(max-width:650px){.images{grid-template-columns:1fr}}</style><main><h1>${esc(task.title)}</h1><p>改图任务 · ${task.result?'已生成':'尚未自动生成'} · ${esc(task.model)}</p><div class="images">${ordered.map(picture).join('')}</div><h2>修改说明</h2><pre>${esc(task.prompt)}</pre>${task.sourceUrl?`<p>参考来源：<a href="${esc(task.sourceUrl)}" target="_blank" rel="noopener noreferrer">原始案例</a></p>`:''}<p>请按编号上传图1、图2${images.annotation||images.previous?'、图3':''}${images.annotation&&images.previous?'、图4':''}，并粘贴修改说明。</p></main></html>`;
    await fs.writeFile(path.join(folder(task.id),'brief.html'),html);
  }
  async function resolvePrevious(task){
    if(task.inputs.previous)return fs.readFile(task.inputs.previous.path);
    const sourceId=await legacySource(task);
    if(!sourceId)return undefined;
    const previousPath=path.join(folder(task.id),'previous.jpg');
    const previous=await fs.readFile(path.join(folder(sourceId),'target.jpg'));
    await fs.writeFile(previousPath+'.tmp',previous);
    await fs.rename(previousPath+'.tmp',previousPath);
    task.inputs.previous={file:'previous.jpg',path:previousPath};
    task.previousSourceTaskId=sourceId;
    task.lineageVersion=1;
    task.previousResolvedAt=new Date().toISOString();
    await save(task);
    await refreshBrief(task);
    return previous;
  }
  return {
    setGenerator(value){if(generating.size)throw new Error('请等待当前出图任务完成后再调整服务连接。');generateImage=value;},
    service(){return {...editService,available:typeof generateImage==='function',message:typeof generateImage==='function'?'gpt-image-2 已连接。点击“开始修改成图”，结果将显示在右侧。':editService.message};},
    async generate(id,{overrideGenerator,model=defaultImageModel,background=false}={}){
      const runner=overrideGenerator||(model===defaultImageModel?generateImage:undefined);
      if(typeof runner!=='function')throw Object.assign(new Error((imageModels[model]||model)+' 出图服务尚未连接，请先填写有效的 API 密钥。'),{statusCode:503,code:'IMAGE_SERVICE_UNAVAILABLE'});
      if(generating.has(id))throw Object.assign(new Error('这个任务正在修改成图，请等待当前操作完成。'),{statusCode:409});
      generating.add(id);
      let task;
      try{
        task=await read(id);
        task.attempt={state:'running',model,startedAt:new Date().toISOString()};
        await save(task);
      }catch(error){generating.delete(id);throw error;}
      const finish=async()=>{
        try{
          const [target,reference]=await Promise.all(['target.jpg','reference.jpg'].map(file=>fs.readFile(path.join(folder(id),file))));
          const annotation=task.inputs.annotation?await fs.readFile(path.join(folder(id),'annotation.jpg')):undefined;
          const previous=await resolvePrevious(task);
          const brief=editBrief({...task,model,annotation,previous});
          task.prompt=brief.prompt;task.model=model;task.restoreMode=brief.restoreMode;
          task.referenceBox=brief.referenceBox;task.targetBox=brief.targetBox;
          await save(task);await refreshBrief(task);
          const prompt=brief.prompt;
          const result=await runner({model,prompt,target,reference,annotation,previous,targetBox:task.targetBox,referenceBox:task.referenceBox});
          const info=await readImage(result);
          const subtle=annotation?await smallEditDelta(target,info.buffer).catch(()=>null):null;
          const dest=path.join(folder(id),'result.jpg');
          await fs.writeFile(dest+'.tmp',info.buffer);
          await fs.rename(dest+'.tmp',dest);
          const generatedAt=new Date().toISOString();
          task.status='generated';task.result={origin:'ai_generated',model,generatedAt,subtle};
          task.attempt={...task.attempt,state:'complete',endedAt:generatedAt};
          await save(task);
          return publicTask(task);
        }catch(error){
          const message=error.statusCode?error.message:'未能保存有效的修改结果，请检查服务或图片格式。';
          task.attempt={...task.attempt,state:'failed',message,endedAt:new Date().toISOString()};
          await save(task);
          throw error;
        }finally{generating.delete(id);}
      };
      if(!background)return finish();
      void finish().catch(()=>{});
      return publicTask(task);
    },
    async create(body){
      const brief=editBrief(body);
      if(!body.reference||!body.target)throw new Error('请先选择参考图并上传待修改原图。');
      const entries=Object.entries(inputFiles).filter(([role])=>body[role]);
      const images={};
      for(const [role] of entries)images[role]=(await readImage(body[role])).buffer;
      const id=randomUUID(),dir=folder(id),inputs={};
      await fs.mkdir(dir,{recursive:true});
      for(const [role,file] of entries){
        await fs.writeFile(path.join(dir,file),images[role]);
        inputs[role]={file,path:path.join(dir,file)};
      }
      const task={id,...brief,lineageVersion:1,status:'prepared',createdAt:new Date().toISOString(),inputs,taskPath:path.join(dir,'task.json'),result:null};
      await fs.writeFile(task.taskPath,JSON.stringify(task,null,2));
      await refreshBrief(task);
      return publicTask(task);
    },
    async get(id){
      const task=await read(id);
      const source=await legacySource(task);
      if(source)task.legacyPrevious='/api/image-edits/'+source+'/target.jpg';
      if(task.inputs.annotation&&task.result?.origin==='ai_generated'&&task.result.subtle===undefined){
        task.result.subtle=await smallEditDelta(await fs.readFile(task.inputs.target.path),await fs.readFile(path.join(folder(id),'result.jpg'))).catch(()=>null);
      }
      if(task.attempt?.state==='running'&&!generating.has(id))task.attempt={...task.attempt,state:'failed',message:'生成期间服务已重启。请先核对服务商记录，再决定是否重新提交。'};
      return publicTask(task);
    },
    async list(){let names=[];try{names=await fs.readdir(root);}catch{}const tasks=await Promise.all(names.filter(n=>idPattern.test(n)).map(n=>read(n).catch(()=>null)));return tasks.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,60).map(t=>({id:t.id,title:t.title,status:t.status,createdAt:t.createdAt}));},
    async importResult(id,image){if(generating.has(id))throw Object.assign(new Error("正在出图，暂不能导入。"),{statusCode:409});const task=await read(id),info=await readImage(image);await fs.writeFile(path.join(folder(id),'result.jpg'),info.buffer);delete task.attempt;task.status='result_imported';task.result={origin:'manual_import',importedAt:new Date().toISOString()};await fs.writeFile(task.taskPath,JSON.stringify(task,null,2));return publicTask(task);},
    async asset(id,name){if(!assets.has(name))throw new Error('改图文件不存在。');return fs.readFile(path.join(folder(id),name));}
  };
}
