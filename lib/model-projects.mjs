import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const clean=(value,max=500)=>typeof value==='string'?value.trim().slice(0,max):'';
const number=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;

function safeComponent(value={}){
  const type=['ceiling','wall','floor','furniture','lighting','plant','other'].includes(value.type)?value.type:'other';
  return {
    id:clean(value.id,80)||randomUUID(),
    name:clean(value.name,120)||'未命名构件',
    type,
    materialId:clean(value.materialId,80),
    dimensions:{width:number(value.dimensions?.width),length:number(value.dimensions?.length),height:number(value.dimensions?.height)},
    quantity:Math.max(1,Math.min(9999,Math.round(number(value.quantity,1)))),
    sourceTaskId:idPattern.test(value.sourceTaskId||'')?value.sourceTaskId:null,
    sourceResultUrl:clean(value.sourceResultUrl,240),
    sourceRegion:{x:number(value.sourceRegion?.x),y:number(value.sourceRegion?.y),w:number(value.sourceRegion?.w),h:number(value.sourceRegion?.h)},
    note:clean(value.note,1000),
    confirmed:Boolean(value.confirmed)
  };
}

function safeProject(body={}){
  return {
    id:idPattern.test(body.id||'')?body.id:randomUUID(),
    title:clean(body.title,160)||'来自改图结果的空间模型',
    sourceTaskId:idPattern.test(body.sourceTaskId||'')?body.sourceTaskId:null,
    sourceResultUrl:clean(body.sourceResultUrl,240),
    targetImage:clean(body.targetImage,240),
    resultImage:clean(body.resultImage,240),
    referenceImage:clean(body.referenceImage,240),
    units:'mm',
    geometry:{width:number(body.geometry?.width),length:number(body.geometry?.length),clearHeight:number(body.geometry?.clearHeight)},
    components:(Array.isArray(body.components)?body.components:[]).slice(0,200).map(safeComponent),
    createdAt:clean(body.createdAt,40)||new Date().toISOString(),
    updatedAt:new Date().toISOString()
  };
}

export function modelProjectStore(root){
  const folder=path.join(root,'model-projects');
  const file=id=>{if(!idPattern.test(id))throw new Error('建模项目标识无效。');return path.join(folder,id+'.json');};
  const init=fs.mkdir(folder,{recursive:true});
  return {
    async list(){await init;const names=await fs.readdir(folder);const items=[];for(const name of names.filter(x=>idPattern.test(x.slice(0,-5))&&x.endsWith('.json'))){try{items.push(JSON.parse(await fs.readFile(path.join(folder,name),'utf8')));}catch{}}return items.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,100);},
    async get(id){await init;return JSON.parse(await fs.readFile(file(id),'utf8'));},
    async save(body){await init;const project=safeProject(body);const dest=file(project.id);const tmp=dest+'.tmp';await fs.writeFile(tmp,JSON.stringify(project,null,2));await fs.rename(tmp,dest);return project;},
    async writeAsset(id,name,content){await init;if(!idPattern.test(id)||!/^sketchup\.rb$/.test(name))throw new Error('建模文件名无效。');const dir=path.join(folder,id);await fs.mkdir(dir,{recursive:true});const dest=path.join(dir,name);await fs.writeFile(dest,content,'utf8');return dest;},
    safeProject
  };
}
