import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {normalizeReference} from './core.mjs';
import {defaultImageModel,imageModels,isImageModel} from './image-provider.mjs';

export const editService={available:false,model:'gpt-image-2',message:'自动改图服务尚未连接。可保存并导出双图修改任务，在支持画图的会话中继续。'};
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
  if(!request)throw new Error('请填写待修改图片的修改要求。');
  const referenceBox=editBox(body.referenceBox),targetBox=editBox(body.targetBox);
  const title=clean(body.title,160)||'参考图局部修改';
  const sourceUrl=normalizeReference(body.sourceUrl)||null;
  const model=isImageModel(body.model)?body.model:defaultImageModel;
  const prompt=[
    '任务：以参考案例指导原图的局部室内／建筑设计修改。',
    '使用模型：'+model+'。',
    '输入图1 target.jpg：待修改原图，是输出画面的基础。',
    '输入图2 reference.jpg：设计参考，只借鉴指定元素，不把整张参考图当成输出画面。',
    `参考图借鉴区域：${area(referenceBox)}。`,
    `待修改原图操作区域：${area(targetBox)}。`,
    borrow?`借鉴内容：${borrow}`:'借鉴内容：按用户修改要求理解参考图中的材料、纹理或细节。',
    `用户修改要求：${request}`,
    `保留要求：${preserve||'保留原图视角、空间结构、透视关系，以及未被要求修改的其他部分。'}`,
    '带框图片仅用于定位，框线和标注不应出现在最终图中。',
    '将新元素融入原图的透视、尺度、光照和阴影。输出一张修改完成的图片。'
  ].join('\n');
  return {title,sourceUrl,request,borrow,preserve,referenceBox,targetBox,prompt,model};
}
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const assets=new Set(['target.jpg','reference.jpg','target-marked.jpg','reference-marked.jpg','result.jpg','task.json','brief.html']);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function editStore(root,{readImage,generateImage}={}){
  const folder=id=>{if(!idPattern.test(id))throw new Error('改图任务标识无效。');return path.join(root,id);};
  async function read(id){
    const dir=folder(id),task=JSON.parse(await fs.readFile(path.join(dir,'task.json'),'utf8'));
    task.id=id;task.taskPath=path.join(dir,'task.json');
    for(const [role,file]of Object.entries({target:'target.jpg',reference:'reference.jpg',targetMarked:'target-marked.jpg',referenceMarked:'reference-marked.jpg'})){
      if(task.inputs[role])task.inputs[role]={...task.inputs[role],file,path:path.join(dir,file)};
    }
    return task;
  }
  const publicTask=task=>({...task,assets:Object.fromEntries(Object.keys(task.inputs).map(k=>[k,'/api/image-edits/'+task.id+'/'+task.inputs[k].file])),resultUrl:task.result?'/api/image-edits/'+task.id+'/result.jpg':null});
  const generating=new Set();
  async function save(task){
    await fs.writeFile(task.taskPath+'.tmp',JSON.stringify(task,null,2));
    await fs.rename(task.taskPath+'.tmp',task.taskPath);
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
          const prompt=model===task.model?task.prompt:editBrief({...task,model}).prompt;
          const result=await runner({model,prompt,target,reference,targetBox:task.targetBox,referenceBox:task.referenceBox});
          const info=await readImage(result);
          const dest=path.join(folder(id),'result.jpg');
          await fs.writeFile(dest+'.tmp',info.buffer);
          await fs.rename(dest+'.tmp',dest);
          const generatedAt=new Date().toISOString();
          task.status='generated';task.result={origin:'ai_generated',model,generatedAt};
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
      const images=await Promise.all([readImage(body.target),readImage(body.reference),body.targetMarked?readImage(body.targetMarked):null,body.referenceMarked?readImage(body.referenceMarked):null]);
      const id=randomUUID(),dir=folder(id),inputs={};
      await fs.mkdir(dir,{recursive:true});
      for(const [index,role]of ['target','reference','targetMarked','referenceMarked'].entries()){
        const image=images[index];if(!image)continue;
        const file={target:'target.jpg',reference:'reference.jpg',targetMarked:'target-marked.jpg',referenceMarked:'reference-marked.jpg'}[role];
        await fs.writeFile(path.join(dir,file),image.buffer);inputs[role]={file,path:path.join(dir,file)};
      }
      const task={id,...brief,status:'prepared',createdAt:new Date().toISOString(),inputs,taskPath:path.join(dir,'task.json'),result:null};
      await fs.writeFile(task.taskPath,JSON.stringify(task,null,2));
      const picture=(i,label)=>`<figure><img src="data:image/jpeg;base64,${images[i].buffer.toString('base64')}" alt="${esc(label)}"><figcaption>${esc(label)}</figcaption></figure>`;
      const html=`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(task.title)}</title><style>body{font:15px/1.8 system-ui,sans-serif;color:#252525;background:#f4f3f1;margin:0}main{max-width:1100px;margin:auto;padding:30px}.images{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0}img{width:100%;max-height:550px;object-fit:contain}pre{white-space:pre-wrap;background:white;padding:24px;border-radius:12px}a{color:inherit}@media(max-width:650px){.images{grid-template-columns:1fr}}</style><main><h1>${esc(task.title)}</h1><p>双图修改任务 · 尚未自动生成 · ${esc(task.model)}</p><div class="images">${picture(0,'图1：待修改原图')}${picture(1,'图2：设计参考')}${images[2]?picture(2,'待修改位置标注'):''}${images[3]?picture(3,'参考借鉴位置标注'):''}</div><h2>修改说明</h2><pre>${esc(task.prompt)}</pre>${task.sourceUrl?`<p>参考来源：<a href="${esc(task.sourceUrl)}" target="_blank" rel="noopener noreferrer">原始案例</a></p>`:''}<p>可以右键保存原图，在支持双图编辑的画图工具中上传图1与图2，并粘贴修改说明。标注图仅辅助定位。</p></main></html>`;
      await fs.writeFile(path.join(dir,'brief.html'),html);
      return publicTask(task);
    },
    async get(id){
      const task=await read(id);
      if(task.attempt?.state==='running'&&!generating.has(id))task.attempt={...task.attempt,state:'failed',message:'生成期间服务已重启。请先核对服务商记录，再决定是否重新提交。'};
      return publicTask(task);
    },
    async list(){let names=[];try{names=await fs.readdir(root);}catch{}const tasks=await Promise.all(names.filter(n=>idPattern.test(n)).map(n=>read(n).catch(()=>null)));return tasks.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,60).map(t=>({id:t.id,title:t.title,status:t.status,createdAt:t.createdAt}));},
    async importResult(id,image){if(generating.has(id))throw Object.assign(new Error("正在出图，暂不能导入。"),{statusCode:409});const task=await read(id),info=await readImage(image);await fs.writeFile(path.join(folder(id),'result.jpg'),info.buffer);delete task.attempt;task.status='result_imported';task.result={origin:'manual_import',importedAt:new Date().toISOString()};await fs.writeFile(task.taskPath,JSON.stringify(task,null,2));return publicTask(task);},
    async asset(id,name){if(!assets.has(name))throw new Error('改图文件不存在。');return fs.readFile(path.join(folder(id),name));}
  };
}
