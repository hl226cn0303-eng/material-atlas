import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import '../public/cost-engine.js';
const {safeProduct}=globalThis.MaterialCost;
export async function materialCatalog(data){
  const file=path.join(data,'material-products.json');let items=[];
  try{const raw=JSON.parse(await fs.readFile(file,'utf8'));if(!Array.isArray(raw))throw new Error('材料库文件格式无效');items=raw;}catch(e){if(e.code!=='ENOENT')throw e;}
  let queue=Promise.resolve();
  function transaction(fn){const work=queue.catch(()=>{}).then(async()=>{const next=fn(items);const temp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,JSON.stringify(next));await fs.rename(temp,file);items=next;return items;});queue=work;return work;}
  return {
    list:()=>items.map(x=>({...x})),
    async upsert(body){const p=safeProduct(body);p.id||=randomUUID();p.updatedAt=new Date().toISOString();await transaction(old=>{const at=old.findIndex(x=>x.id===p.id);if(at<0&&old.length>=3000)throw new Error('材料库已达3000条');return at<0?[p,...old]:old.map(x=>x.id===p.id?p:x);});return p;},
    async import(rows){if(!Array.isArray(rows)||!rows.length||rows.length>200)throw new Error('每次导入1至200条产品');const products=rows.map((r,i)=>{try{return {...safeProduct(r),id:randomUUID(),updatedAt:new Date().toISOString()};}catch(e){throw new Error('第'+(i+2)+'行：'+e.message);}});await transaction(old=>{if(old.length+products.length>3000)throw new Error('材料库已达3000条');return [...products,...old];});return {count:products.length};}
  };
}
