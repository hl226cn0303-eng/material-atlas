import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {inspectMaterials} from './vision.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const segmentState={state:'idle',message:'本地 SAM 轮廓模型尚未加载',files:[]};
let loaded,loading,last,queue=Promise.resolve();
export async function loadSegmenter(){if(loaded)return loaded;if(!loading)loading=(async()=>{
  segmentState.state='loading';segmentState.message='正在加载本地 SlimSAM，首次需要下载模型';
  const {SamModel,AutoProcessor,env}=await import('@huggingface/transformers');env.cacheDir=path.join(root,'data','models');env.localModelPath=path.join(root,'data','models')+path.sep;env.allowLocalModels=true;env.allowRemoteModels=true;
  const progress_callback=p=>{if(p.file)segmentState.files=[...segmentState.files.filter(x=>x.file!==p.file),{file:p.file,progress:p.progress??null,status:p.status}].slice(-10);};
  const processor=await AutoProcessor.from_pretrained('Xenova/slimsam-77-uniform');
  const model=await SamModel.from_pretrained('Xenova/slimsam-77-uniform',{dtype:'q8',device:'cpu',progress_callback});
  loaded={model,processor};segmentState.state='ready';segmentState.message='本地 SlimSAM 轮廓分割已就绪';return loaded;
})().catch(e=>{loading=null;segmentState.state='error';segmentState.message='本地 SAM 未能加载，可继续框选搜图。';throw e;});return loading;}
function maskIoU(a,b){let intersection=0,union=0;for(let i=0;i<a.length;i++){if(a[i]&&b[i])intersection++;if(a[i]||b[i])union++;}return union?intersection/union:0;}
export function validBox(b){return b&&['x','y','w','h'].every(k=>Number.isFinite(b[k])&&b[k]>=0&&b[k]<=1)&&b.w>=.01&&b.h>=.01&&b.x+b.w<=1.001&&b.y+b.h<=1.001;}
async function segment(buffer,box,point){
  const {model,processor}=await loadSegmenter();const {RawImage}=await import('@huggingface/transformers');
  const normalized=await sharp(buffer).rotate().resize({width:640,height:640,fit:'inside',withoutEnlargement:true}).jpeg().toBuffer();
  const hash=createHash('sha256').update(normalized).digest('hex');const raw=await RawImage.fromBlob(new Blob([normalized],{type:'image/jpeg'}));
  const w=raw.width,h=raw.height;
  const seeds=point?[[point.x*w,point.y*h]]:box?null:[.18,.5,.82].flatMap(y=>[.18,.5,.82].map(x=>[x*w,y*h]));
  // SAM v1 ONNX represents box corners as prompt labels 2 and 3.
  const prompts=box?{input_points:[[[[box.x*w,box.y*h],[(box.x+box.w)*w,(box.y+box.h)*h]]]],input_labels:[[[2,3]]]}:{input_points:[seeds.map(p=>[p])]};
  const inputs=await processor(raw,prompts);if(last?.hash===hash)Object.assign(inputs,last.embeddings);else{const embeddings=await model.get_image_embeddings(inputs);last={hash,embeddings};Object.assign(inputs,embeddings);}
  const output=await model(inputs);const processed=await processor.post_process_masks(output.pred_masks,inputs.original_sizes,inputs.reshaped_input_sizes);
  const masks=processed[0];const scores=output.iou_scores.data;const plane=w*h;const groups=box?1:seeds.length;const channels=masks.dims[masks.dims.length-3];const candidates=[];
  for(let g=0;g<groups;g++){
    let best=-1,bestScore=-Infinity;for(let k=0;k<channels;k++){const score=Number(scores[g*channels+k]);if(score>bestScore){best=k;bestScore=score;}}
    if(best<0)continue;const data=masks.data.slice((g*channels+best)*plane,(g*channels+best+1)*plane);
    let minX=w,minY=h,maxX=-1,maxY=-1,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[y*w+x]){count++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
    const area=count/plane;if(!count||area<.012||(!box&&!point&&area>.8)||bestScore<.35)continue;
    if(candidates.some(c=>maskIoU(c.data,data)>.72))continue;
    candidates.push({data,score:bestScore,count,left:minX,top:minY,width:maxX-minX+1,height:maxY-minY+1});
  }
  const chosen=candidates.sort((a,b)=>b.score-a.score).slice(0,6);const regions=[];
  for(const c of chosen){
    const rgba=Buffer.alloc(plane*4);for(let i=0;i<plane;i++){rgba[i*4]=96;rgba[i*4+1]=131;rgba[i*4+2]=174;rgba[i*4+3]=c.data[i]?115:0;}
    const mask='data:image/png;base64,'+(await sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer()).toString('base64');
    const crop=await sharp(normalized).extract({left:c.left,top:c.top,width:c.width,height:c.height}).resize({width:720,height:720,fit:'inside',withoutEnlargement:true}).jpeg({quality:87}).toBuffer();
    regions.push({box:{x:c.left/w,y:c.top/h,w:c.width/w,h:c.height/h},mask,image:'data:image/jpeg;base64,'+crop.toString('base64'),segmentationScore:Number(c.score.toFixed(3)),confirmed:false});
  }
  if(regions.length){const classified=await inspectMaterials(regions.map(r=>r.image));for(let i=0;i<regions.length;i++){regions[i].materialId=classified[i]?.id||'wood';regions[i].name=(classified[i]?.name?.split(' / ')[0]||'可见表面')+' '+(i+1);regions[i].note='SlimSAM 分割的可见区域；CLIP 材料候选，需设计师确认。';}}
  return {regions,method:'本地 SlimSAM 轮廓分割＋CLIP 材料候选',message:regions.length?'已提取 '+regions.length+' 个可见区域，点击标签查看。':'没有得到可靠轮廓，请框选目标表面。',width:w,height:h};
}
export function segmentImage(buffer,{box,point}={}){if(box&&!validBox(box))throw new Error('选区坐标无效。');if(point&&!['x','y'].every(k=>Number.isFinite(point[k])&&point[k]>=0&&point[k]<=1))throw new Error('点击坐标无效。');const task=queue.then(()=>segment(buffer,box,point));queue=task.catch(()=>{});return task;}
