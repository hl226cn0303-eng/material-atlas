// Live acceptance check: exact uploaded image, native result evidence and bytes.
// Never reads browser credentials, input values, environment keys or responses
// from authentication endpoints. URLs in the report omit all query parameters.
import fs from 'node:fs/promises';
import sharp from 'sharp';
const base=process.argv.find(a=>a.startsWith('--base='))?.slice(7)||'http://127.0.0.1:4191';
const reportPath=new URL('../output/search-repair-20261226/live-report.json',import.meta.url);
const safePath=value=>{try{const u=new URL(value);return u.origin+u.pathname;}catch{return null;}};
const request=async(endpoint,body,method)=>{
  const r=await fetch(base+endpoint,{method:method||(body?'POST':'GET'),headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(65000)});
  const data=await r.json();if(!r.ok)throw Error(data.error||String(r.status));return data;
};
let run;
const runId=process.argv.find(a=>a.startsWith('--run='))?.slice(6);
if(runId){
  if(!/^[a-f0-9-]{36}$/.test(runId))throw Error('Invalid run id');
  run=await request('/api/search/runs/'+runId);
}else if(process.argv.includes('--reuse')){
  const previous=JSON.parse(await fs.readFile(reportPath,'utf8'));run=await request('/api/search/runs/'+previous.runId);
}else{
  let buffer=await fs.readFile(new URL('../public/demo-room.jpg',import.meta.url));
  if(process.argv.includes('--crop')){
    const {width,height}=await sharp(buffer).metadata();
    buffer=await sharp(buffer).extract({left:Math.floor(width/4),top:Math.floor(height/4),width:Math.floor(width/2),height:Math.floor(height/2)}).jpeg().toBuffer();
  }
  const image='data:image/jpeg;base64,'+buffer.toString('base64');
  run=await request('/api/search/runs',{image,providers:['pinterest','huaban','baidu','google']});
}
console.log(JSON.stringify({runId:run.id}));
for(let i=0;i<24;i++){
  run=await request('/api/search/runs/'+run.id);
  if(run.state==='settled')break;
  await new Promise(r=>setTimeout(r,2500));
}
const panes=[];
for(const p of run.panes){
  const pane={id:p.id,state:p.state,mode:p.mode,imageSubmitted:p.imageSubmitted,resultConfirmed:p.resultConfirmed,resultCount:p.items?.length||0,resultPath:safePath(p.url),message:p.message};
  if(p.items?.length){
    const r=await fetch(base+'/api/search/runs/'+run.id+'/'+p.id+'/image/0.jpg',{signal:AbortSignal.timeout(45000)});
    const bytes=Buffer.from(await r.arrayBuffer());
    let metadata={};try{metadata=await sharp(bytes).metadata();}catch{}
    pane.thumbnail={status:r.status,contentType:r.headers.get('content-type'),bytes:bytes.length,width:metadata.width,height:metadata.height};
  }
  panes.push(pane);
}
const report={checkedAt:new Date().toISOString(),base,runId:run.id,state:run.state,ok:panes.length===4&&panes.every(p=>p.state==='ready'&&p.imageSubmitted&&p.resultConfirmed&&p.thumbnail?.status===200&&p.thumbnail.width>=100&&p.thumbnail.height>=80),panes};
await fs.mkdir(new URL('../output/search-repair-20261226/',import.meta.url),{recursive:true});
await fs.writeFile(reportPath,JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
