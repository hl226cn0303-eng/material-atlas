import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MATERIALS,STYLES,SCENES} from './core.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const modelState={state:'idle',message:'本地视觉模型尚未加载',files:[]};
let instance,featureInstance,loading,featureLoading,chain=Promise.resolve();
export async function getVision(){
  if(instance)return instance;
  if(!loading)loading=(async()=>{
    modelState.state='loading';modelState.message='正在加载本地视觉模型，首次需下载模型文件';
    const {pipeline,env}=await import('@huggingface/transformers');
    env.cacheDir=path.join(root,'data','models');
    env.localModelPath=path.join(root,'data','models')+path.sep;env.allowLocalModels=true;env.allowRemoteModels=true;
    instance=await pipeline('zero-shot-image-classification','Xenova/clip-vit-base-patch32',{dtype:'q8',device:'cpu',progress_callback:p=>{
      if(p.file){const item={file:p.file,progress:p.progress??null,status:p.status};modelState.files=[...modelState.files.filter(x=>x.file!==p.file),item].slice(-12);}
    }});
    modelState.state='ready';modelState.message='CLIP 本地视觉模型已就绪';return instance;
  })().catch(()=>{loading=null;modelState.state='error';modelState.message='本地模型加载失败，可重试或先手动标注材料';throw new Error(modelState.message);});
  return loading;
}
async function getFeatureVision(){
  if(featureInstance)return featureInstance;
  if(!featureLoading)featureLoading=(async()=>{
    const {pipeline,env}=await import('@huggingface/transformers');
    env.cacheDir=path.join(root,'data','models');
    env.localModelPath=path.join(root,'data','models')+path.sep;env.allowLocalModels=true;env.allowRemoteModels=true;
    featureInstance=await pipeline('image-feature-extraction','Xenova/clip-vit-base-patch32',{dtype:'q8'});
    return featureInstance;
  })().catch(e=>{featureLoading=null;throw e;});
  return featureLoading;
}
export function withVision(fn){const task=chain.then(fn,fn);chain=task.catch(()=>{});return task;}
function top(results,labels,count){return results.slice(0,count).map(r=>{const item=labels.find(x=>x.label===r.label);return {...item,relativeScore:Number(r.score.toFixed(4)),evidence:'CLIP 候选间相对匹配，待人工确认'};});}
export async function inspectImage(image){return withVision(async()=>{
  const vision=await getVision();const {RawImage}=await import('@huggingface/transformers');const raw=await RawImage.fromBlob(new Blob([Buffer.from(image.split(',')[1],'base64')],{type:'image/jpeg'}));
  const scenes=top(await vision(raw,SCENES.map(x=>x.label)),SCENES,3);
  const styles=top(await vision(raw,STYLES.map(x=>x.label)),STYLES,3);
  const materials=top(await vision(raw,MATERIALS.map(x=>x.label)),MATERIALS,4);
  return {scene:scenes[0],scenes,styles,materials,method:'CLIP 本地图片分类；候选假设，非 Gemini 或 SAM3 分割',warning:scenes[0]?.id==='other'?'这张图可能不是空间照片；请检查材料建议，或换一张空间参考图。':'整图材料可能来自家具或装饰物。框选具体表面后识别更有针对性。'};
});}
export async function embedImage(image){return withVision(async()=>{
  const vision=await getVision();const {RawImage}=await import('@huggingface/transformers');const raw=await RawImage.fromBlob(new Blob([Buffer.from(image.split(',')[1],'base64')],{type:'image/jpeg'}));
  const {pixel_values}=await vision.processor(raw);const tokens=await vision.tokenizer(['a material reference'],{padding:true,truncation:true});
  const output=await vision.model({...tokens,pixel_values});const projected=output.image_embeds;const values=projected?.data;if(!values)throw new Error('视觉模型未返回可比较的图像特征。');
  const width=projected.dims.at(-1);const vector=Array.from(values.slice(0,width),Number);const norm=Math.sqrt(vector.reduce((s,v)=>s+v*v,0))||1;return vector.map(v=>v/norm);
});}
export async function inspectMaterials(images){return withVision(async()=>{
  const vision=await getVision();const {RawImage}=await import('@huggingface/transformers');
  const raw=await Promise.all(images.map(image=>RawImage.fromBlob(new Blob([Buffer.from(image.split(',')[1],'base64')],{type:'image/jpeg'}))));
  const outputs=await vision(raw,MATERIALS.map(x=>x.label));return outputs.map(results=>top(results,MATERIALS,1)[0]);
});}
