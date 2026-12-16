import {randomUUID} from 'node:crypto';
import '../public/cost-engine.js';
const C=globalThis.MaterialCost;
export const families={travertine:['洞石','石灰石'],marble:['大理石'],wood:['木饰面','木皮','护墙板','饰面板','实木','竹木'],plaster:['艺术涂料','灰泥','艺术漆','硅藻泥'],concrete:['微水泥','清水混凝土'],tile:['瓷砖','马赛克','陶瓷砖'],metal:['不锈钢','金属饰面','铝板'],brass:['黄铜','铜板','铜饰面'],fabric:['软包','布艺','织物','面料'],glass:['玻璃','U玻'],brick:['陶土砖','红砖','文化砖'],leather:['皮革','仿皮','人造革']};
const sites={gzy:{name:'公装云',host:'www.gzy360.com'},baix:{name:'百信建材网',host:'www.51jcwpt.com'}};
const clean=(s,n=600)=>String(s??'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp|lt|gt|quot|apos);|&#(?:x[0-9a-f]+|\d+);/gi,e=>{
  const named={'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};if(named[e.toLowerCase()])return named[e.toLowerCase()];const v=e[2].toLowerCase()==='x'?parseInt(e.slice(3),16):Number(e.slice(2,-1));return v>0&&v<=0x10ffff?String.fromCodePoint(v):'';
}).replace(/\s+/g,' ').trim().slice(0,n);
const cls=(html,tag,name)=>html.match(new RegExp('<'+tag+'\\b[^>]*class=["\'][^"\']*\\b'+name+'\\b[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/'+tag+'>','i'))?.[1]||'';
const tagText=(html,tag,name)=>clean(cls(html,tag,name));
const blocked=s=>/class\s*=\s*["'][^"']*\b(isVisible|login-only|auth-only)\b|登录后.*(?:查看|可见)|授权后可见|会员专享/.test(s);
export function normalizeUnit(raw){return ({'平方米':'m2','平米':'m2','㎡':'m2','m²':'m2','m2':'m2','平方英尺':'ft2','ft2':'ft2','延米':'lm','米':'lm','m':'lm','件':'piece','张':'piece','片':'piece','块':'piece','套':'piece'})[clean(raw).replace(/^\//,'').toLowerCase()]||null;}
export function parsePrice(raw){
  const s=clean(raw).replace(/[¥￥,\s]/g,'').replace(/元(?:\/.*)?$/,'');
  const m=s.match(/^(\d+(?:\.\d+)?)(?:[-~～–至](\d+(?:\.\d+)?))?(?:起)?$/);
  if(!m)return null;const low=Number(m[1]),high=Number(m[2]||m[1]);
  if(low<=.01||high<low||high>1e8||[9999,99999,999999].includes(low))return null;
  return {low,high};
}
export function parseGzyList(html){
  const items=[];for(const m of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)){
    const s=m[1],id=s.match(/href=["']\/material\/details\/(\d+)["']/)?.[1];if(!id||blocked(s))continue;
    const name=tagText(s,'div','names');if(!name)continue;
    const spans=[...s.matchAll(/<span\b[^>]*>([\s\S]*?)<\/span>/gi)].map(x=>clean(x[1]));
    items.push({site:'gzy',key:id,name,rawPrice:tagText(s,'p','c-red'),specification:spans.find(x=>x.startsWith('规格：'))?.slice(3)||'',sourceLocation:spans.find(x=>x.startsWith('配送地：'))?.slice(4)||'',supplier:tagText(s,'span','c-666'),sourceUrl:'https://www.gzy360.com/material/details/'+id});
  }return items;
}
export function parseGzyDetail(html,item){
  const start=html.indexOf('class="goods-describe');if(start<0)return {...item,rawUnit:'',unit:null,reason:'产品详情格式变化，需原站核对'};
  const scope=html.slice(start).split('</form>')[0];
  const priceBlock=scope.match(/<p\b[^>]*class=["'][^"']*\bmarket_price\b[^"']*["'][^>]*>[\s\S]*?<\/p>/i)?.[0]||'';
  if(blocked(priceBlock))return {...item,unit:null,reason:'报价需原站登录／授权核对'};
  const name=clean(scope.match(/<h5\b[^>]*>([\s\S]*?)<\/h5>/i)?.[1])||item.name;
  const rawPrice=tagText(priceBlock,'span','price'),specs=[...scope.matchAll(/<span\b[^>]*class=["'][^"']*\bspecification_btn\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)].map(x=>clean(x[1]));
  const quantity=cls(scope,'div','quantityGoods');const rawUnit=tagText(quantity,'span','c-999');
  const paragraphs=[...scope.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(x=>clean(x[1]));
  const label=name=>paragraphs.find(x=>x.startsWith(name))?.slice(name.length).trim()||'';
  return {...item,name,rawPrice,rawUnit,unit:normalizeUnit(rawUnit),brand:label('品牌'),sourceLocation:label('发货地')||item.sourceLocation,specification:specs.join(' / ')||item.specification,inclusions:['税率：'+(label('税率')||'未注明'),'运费：'+(label('运费')||'未注明'),'安装、基层处理未注明'].join('；'),multipleSpecifications:specs.length>1};
}
export function parseBaixList(html){
  const items=[];for(const m of html.matchAll(/<li\b[^>]*id=["']item_(\d+)["'][^>]*>([\s\S]*?)<\/li>/gi)){
    const s=m[2];if(blocked(s))continue;const name=tagText(s,'h3','title_list');if(!name)continue;
    const raw=tagText(s,'span','su-price'),unit=clean(s.match(/<span>\/([^<]+)<\/span>/)?.[1]);
    const fields=new Map([...s.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)].map(x=>[clean(x[1]),clean(x[2])]));
    const right=cls(s,'div','extension_right'),supplier=clean(right.match(/<p>\s*<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1]);
    const min=fields.get('最少起订')||'',match=min.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);
    items.push({site:'baix',key:m[1],name,rawPrice:raw.split('/')[0],rawUnit:unit,unit:normalizeUnit(unit),sourceUrl:'https://www.51jcwpt.com/sell/show.php?itemid='+m[1],supplier,sourceLocation:clean(right.match(/所在地[：:]([^<]+)/)?.[1]),sourceUpdated:(fields.get('更新时间')||'').slice(0,10),minimumOrder:min,minimumQuantity:match&&normalizeUnit(match[2])===normalizeUnit(unit)?Number(match[1]):null,specification:'',inclusions:'网页公开供货标价；税费、运输、安装及基层处理是否包含需向供应商核对'});
  }return items;
}
export function matchMaterial(item,query){
  const hay=(item.name+' '+item.specification).toLowerCase(),aliases=families[query.materialId]||[];
  const matched=aliases.filter(x=>hay.includes(x.toLowerCase()));
  if(!matched.length)return null;
  if(/专用胶|结构胶|万能胶|安装工具|清洁剂|清洗剂/.test(item.name))return null;
  if(query.materialId==='wood'&&/金属条|收口条|封边条/.test(item.name))return null;
  const terms=query.keyword.split(/\s+/).filter(x=>x.length>=2),hit=terms.filter(x=>hay.includes(x.toLowerCase()));
  return {matched,hit,note:'材料关键词：'+matched.join('、')+'；'+(hit.length===terms.length&&terms.length?'检索词均出现':'具体名称／规格需核对')+'。按文字匹配，未证明与参考图片为同款。',score:matched.length+hit.length*2};
}
export function prepareQuote(item,query,retrievedAt){
  const match=matchMaterial(item,query);if(!match)return null;
  const price=parsePrice(item.rawPrice),unit=item.unit;
  let reason=!price?'未取得明确有效单价（可能为议价或占位价格）':!unit?'原站计价单位不明确或本版不支持，需核对换算':item.multipleSpecifications?'产品有多个规格，单价对应关系需原站确认':'';
  if(/样品|样册|打样/.test(item.name))reason='样品／打样价格，不能作为完整材料单价';
  const sourceSite=sites[item.site].name;
  const product=!reason?C.safeProduct({name:item.name,materialId:query.materialId,brand:item.brand||'',specification:item.specification,unit,tier:'standard',priceLow:price.low,priceHigh:price.high,sourceType:'web',sourceSite,sourceNote:sourceSite+'产品页面公开标价；相似材料参考价，不代表原图同款或本项目成交报价',sourceUrl:item.sourceUrl,quoteDate:'',retrievedAt,sourceUpdated:item.sourceUpdated||'',rawUnit:item.rawUnit,rawPrice:item.rawPrice,sourceLocation:item.sourceLocation,minimumQuantity:item.minimumQuantity,minimumOrder:item.minimumOrder||'',supplier:item.supplier,inclusions:item.inclusions,matchNote:match.note}):null;
  return {...item,id:item.site+'-'+item.key,sourceSite,match,product,usable:!!product,reason,retrievedAt};
}
export function quoteQuery(body){
  if(!body||!Object.hasOwn(families,body.materialId))throw new Error('请先选择材料类别');
  const keyword=typeof body.keyword==='string'?body.keyword.trim().slice(0,60):'';
  return {materialId:body.materialId,keyword:keyword||families[body.materialId][0],city:typeof body.city==='string'?body.city.trim().slice(0,60):''};
}
export function sourceLinks(query){const k=encodeURIComponent(query.keyword);return [{id:'gzy',name:'公装云',url:'https://www.gzy360.com/material/search?type=material&searchKeyword='+k},{id:'baix',name:'百信建材网',url:'https://www.51jcwpt.com/sell/search.php?kw='+k},{id:'bmlink',name:'建材网（原站核对）',url:'https://www.bmlink.com/search.aspx?type=0&key='+k}];}
// Only fixed public endpoints. No arbitrary URLs, login sessions, cookies or credentials.
export async function publicPage(url,options={}){
  const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!Object.values(sites).some(s=>s.host===u.hostname))throw new Error('报价来源不在支持范围内');
  const allowed=u.hostname==='www.gzy360.com'?u.pathname==='/material/lucene/page'||/^\/material\/details\/\d+$/.test(u.pathname):u.pathname==='/sell/search.php';
  if(!allowed)throw new Error('报价页面路径不受支持');
  const r=await fetch(u,{...options,redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'User-Agent':'MaterialAtlas/1.0 (public material price reference)','Accept':'text/html',...options.headers}});
  if(!r.ok||r.status>=300)throw new Error('原站暂未提供公开结果（HTTP '+r.status+'）');
  if(!r.headers.get('content-type')?.includes('text/html'))throw new Error('原站返回内容格式已变化');
  let size=0;const chunks=[];for await(const c of r.body){size+=c.length;if(size>2_000_000)throw new Error('原站结果过大');chunks.push(c);}return Buffer.concat(chunks).toString('utf8');
}
async function mapLimit(items,limit,fn){const result=new Array(items.length);let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{for(;;){const at=next++;if(at>=items.length)return;result[at]=await fn(items[at]);}}));return result;}
export function materialQuotes({read=publicPage,now=()=>new Date()}={}){
  const cache=new Map(),runs=new Map();let busy=0;
  async function provider(id,query,retrievedAt){
    const site=sites[id];let used=query.keyword,fallback=false;
    try{
      const search=async keyword=>id==='gzy'?parseGzyList(await read('https://www.gzy360.com/material/lucene/page',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({pageSize:'12',searchKeyword:keyword}).toString()})):parseBaixList(await read('https://www.51jcwpt.com/sell/search.php?kw='+encodeURIComponent(keyword)));
      let items=await search(used);items=items.filter(x=>matchMaterial(x,query));
      if(!items.length&&used!==families[query.materialId][0]){used=families[query.materialId][0];fallback=true;items=(await search(used)).filter(x=>matchMaterial(x,query));}
      items.sort((a,b)=>matchMaterial(b,query).score-matchMaterial(a,query).score);
      items=items.slice(0,6);
      if(id==='gzy')items=await mapLimit(items,3,async x=>{try{return parseGzyDetail(await read(x.sourceUrl),x);}catch{return {...x,unit:null,reason:'详情暂不可读，无法核实计价单位'};}});
      const quotes=items.map(x=>prepareQuote(x,query,retrievedAt)).filter(Boolean);
      return {id,name:site.name,state:quotes.length?'ready':'empty',keyword:used,fallback,count:quotes.length,items:quotes,message:quotes.length?'已读取公开产品信息；规格与实际成交价请核对':'本次未找到可对应的公开产品信息'};
    }catch(e){return {id,name:site.name,state:'unavailable',keyword:used,count:0,items:[],message:e.message};}
  }
  return {
    async search(body){
      const query=quoteQuery(body),key=JSON.stringify(query),time=now().getTime();
      for(const [id,r]of runs)if(time-r.time>3600_000)runs.delete(id);
      for(const [key,v]of cache)if(time-v.time>600_000)cache.delete(key);
      const hit=cache.get(key);if(hit)return hit.promise;
      if(busy>=4)throw new Error('已有多个材料查价任务，请稍后再查');
      const runId=randomUUID();busy++;
      const promise=(async()=>{try{
        const retrievedAt=now().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
        const sources=await Promise.all(Object.keys(sites).map(id=>provider(id,query,retrievedAt)));
        const result={id:runId,query,retrievedAt,sources,links:sourceLinks(query),items:sources.flatMap(s=>s.items),message:'专业网站公开标价，仅作相似材料参考；查询日期不代表原站报价更新日期。'};
        runs.set(runId,{time:now().getTime(),result});while(runs.size>60)runs.delete(runs.keys().next().value);if(sources.every(s=>s.state==='unavailable'))cache.delete(key);return result;
      }finally{busy--;}})();
      cache.set(key,{time,promise});while(cache.size>60)cache.delete(cache.keys().next().value);promise.catch(()=>cache.delete(key));return promise;
    },
    adopt(body){const r=runs.get(body?.searchId);if(!r||now().getTime()-r.time>3600_000)throw new Error('查价记录已过期，请重新查询');const item=r.result.items.find(x=>x.id===body.itemId);if(!item?.usable)throw new Error('此条价格／单位未核实，暂不能直接用于估算');return C.safeProduct({...item.product,tier:Object.hasOwn(C.tiers,body.tier)?body.tier:'standard'});}
  };
}
