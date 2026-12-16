(()=>{
  const units={m2:'㎡',ft2:'平方英尺',lm:'延米',piece:'件'};
  const tiers={economy:'经济款',standard:'标准款',premium:'升级款'};
  const sources={web:'建材网站公开参考价',supplier:'供应商报价',official:'官网标价',purchase:'历史采购价',estimate:'人工估算'};
  const families=new Set(['travertine','marble','wood','plaster','concrete','tile','metal','brass','fabric','glass','brick','leather']);
  const str=(x,n=160)=>typeof x==='string'?x.trim().slice(0,n):'';
  const number=(x,label,max=1e8)=>{
    if(x===null||x===undefined||typeof x==='string'&&!x.trim())return null;
    if(typeof x!=='number'&&typeof x!=='string')throw new Error(label+'需填写有效数字');
    const v=Number(x);if(!Number.isFinite(v)||v<0||v>max)throw new Error(label+'需为0至'+max+'的数字');return v;
  };
  function date(value){const v=str(value,10);if(!v)return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw new Error('报价日期无效');return v;}
  function pair(low,high,label){const a=number(low,label),b=number(high,label);if((a===null)!==(b===null)||a!==null&&a>b)throw new Error(label+'请同时填写上下限，且下限不大于上限');return [a,b];}
  function safeProduct(b){
    if(!b||typeof b!=='object')throw new Error('产品信息无效');
    const name=str(b.name);if(!name)throw new Error('请填写材料／产品名称');
    if(!families.has(b.materialId))throw new Error('请选择材料类别');
    if(!Object.hasOwn(units,b.unit))throw new Error('计价单位仅支持m2、ft2、lm、piece');
    const [priceLow,priceHigh]=pair(b.priceLow,b.priceHigh,'材料单价');
    const quoteDate=date(b.quoteDate),validUntil=date(b.validUntil),sourceNote=str(b.sourceNote,500);
    const sourceType=Object.hasOwn(sources,b.sourceType)?b.sourceType:'estimate';
    const retrievedAt=date(b.retrievedAt),sourceUpdated=date(b.sourceUpdated);
    if(priceLow!==null&&(!sourceNote||!(sourceType==='web'?retrievedAt:quoteDate)))throw new Error(sourceType==='web'?'网页价格需记录查询日期和价格依据':'有价格时请填写报价日期和价格依据');
    if(validUntil&&quoteDate&&validUntil<quoteDate)throw new Error('有效期不能早于报价日期');
    if(b.currency&&b.currency!=='CNY')throw new Error('本版价格库使用人民币，请先换算并在依据中注明原币种与汇率');
    let sourceUrl=str(b.sourceUrl,2000);if(sourceUrl){let u;try{u=new URL(sourceUrl);}catch{throw new Error('来源链接无效');}if(u.protocol!=='https:'||u.username||u.password)throw new Error('来源请使用无认证信息的HTTPS链接');sourceUrl=u.href;}
    if(sourceType==='web'&&!sourceUrl)throw new Error('网页参考价必须保留原始产品链接');
    const minimumQuantity=number(b.minimumQuantity,'最小起订量',1e6);
    const packSize=number(b.packSize,'每包装数量',1e6);if(packSize===0)throw new Error('每包装数量需大于0，散装可留空');if(b.unit==='piece'&&packSize!==null&&!Number.isInteger(packSize))throw new Error('按件计价时，每包装数量需为整数');
    const image=typeof b.image==='string'&&(/^\/media\/[a-f0-9-]+\.jpg$/.test(b.image))?b.image:null;
    return {id:/^[a-f0-9-]{36}$/.test(b.id||'')?b.id:null,name,materialId:b.materialId,brand:str(b.brand),model:str(b.model),specification:str(b.specification),tier:Object.hasOwn(tiers,b.tier)?b.tier:'standard',unit:b.unit,currency:'CNY',priceLow,priceHigh,city:str(b.city,60),supplier:str(b.supplier),sourceType,sourceNote,sourceUrl,quoteDate,validUntil,packSize,image,inclusions:str(b.inclusions,400),notes:str(b.notes,500),retrievedAt,sourceUpdated,sourceSite:str(b.sourceSite,80),rawUnit:str(b.rawUnit,40),rawPrice:str(b.rawPrice,100),sourceLocation:str(b.sourceLocation,100),minimumQuantity,minimumOrder:str(b.minimumOrder,80),matchNote:str(b.matchNote,500)};
  }
  function safeCost(b){
    if(!b||typeof b!=='object')return null;
    const [laborLow,laborHigh]=pair(b.laborLow,b.laborHigh,'人工费'),[auxLow,auxHigh]=pair(b.auxLow,b.auxHigh,'辅材费'),[otherLow,otherHigh]=pair(b.otherLow,b.otherHigh,'其他费用');
    return {materialName:str(b.materialName),city:str(b.city,60),area:number(b.area,'实测面积',1e6),quantity:number(b.quantity,'实际长度／件数',1e6),lossPercent:number(b.lossPercent,'损耗率',100),laborLow,laborHigh,auxLow,auxHigh,otherLow,otherHigh,costNote:str(b.costNote,500),selected:b.selected?safeProduct(b.selected):null};
  }
  const round=x=>Math.round((x+Number.EPSILON)*100)/100;
  function estimate(product,cost={},today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'})){
    const warnings=[],parts=[];
    if(!product)warnings.push('请选择相似产品；价格待询价');
    let q=!product?null:product.unit==='m2'?cost.area:product.unit==='ft2'?(cost.area===null||cost.area===undefined?null:cost.area*10.7639104167):cost.quantity;
    if(!Number.isFinite(q)||q<=0)q=null;
    if(cost.lossPercent===null||cost.lossPercent===undefined){warnings.push('损耗率未填写，采购量未计算');q=null;}else if(q!==null)q*=1+cost.lossPercent/100;
    let packages=null;
    if(q!==null&&product.minimumQuantity&&q<product.minimumQuantity){q=product.minimumQuantity;warnings.push('采购数量已按原站最小起订量 '+q+' '+(product.rawUnit||units[product.unit])+' 计算');}
    if(q!==null&&product.packSize){packages=Math.ceil((q-1e-9)/product.packSize);q=packages*product.packSize;}
    if(q!==null&&product.unit==='piece'){q=Math.ceil(q);if(product.packSize)packages=q/product.packSize;}
    if(q===null&&product)warnings.push(product.unit==='m2'||product.unit==='ft2'?'请填写实测面积和损耗率':'请填写实际长度／件数和损耗率');
    const material=product&&q!==null&&product.priceLow!==null&&product.priceHigh!==null?{low:round(q*product.priceLow),high:round(q*product.priceHigh)}:null;
    if(!material)warnings.push('材料费待核对单价或数量');
    parts.push({name:'材料',...material,known:!!material});
    for(const [name,key,perArea]of [['人工','labor',true],['辅材','aux',true],['其他','other',false]]){
      const lo=cost[key+'Low'],hi=cost[key+'High'],area=cost.area;
      const known=Number.isFinite(lo)&&Number.isFinite(hi)&&(!perArea||lo===0&&hi===0||Number.isFinite(area)&&area>0);
      parts.push({name,known,low:known?round(lo*(perArea?(area||0):1)):null,high:known?round(hi*(perArea?(area||0):1)):null});
      if(!known)warnings.push(name+'费未评估');
    }
    if(product?.validUntil&&product.validUntil<today)warnings.push('报价已过有效期，请重新询价');
    if(product?.quoteDate&&product.quoteDate>today)warnings.push('报价日期晚于当前日期，请核对');
    if(cost.city&&product?.city&&product.city!=='全国'&&cost.city!==product.city)warnings.push('报价地区与项目城市不同，请确认适用性');
    if(product?.sourceType==='estimate')warnings.push('价格依据为人工估算，不是供应商承诺报价');
    if(product?.sourceType==='web'){
      warnings.push('采用专业建材网站相似产品公开参考价，不代表原图同款或本项目成交价');
      if(!product.sourceUpdated)warnings.push('原站未注明报价更新时间；查询日期不等于报价日期');
      else if(new Date(today)-new Date(product.sourceUpdated)>180*86400_000)warnings.push('原站信息距今超过180天，请向商家重新询价');
      if(product.minimumOrder)warnings.push('原站最少起订：'+product.minimumOrder);
    }
    warnings.push('税费、运费、基层处理等以报价范围说明为准；未填写不代表已包含');
    const known=parts.filter(p=>p.known),subtotal=known.length?{low:round(known.reduce((a,p)=>a+p.low,0)),high:round(known.reduce((a,p)=>a+p.high,0))}:null;
    const complete=parts.every(p=>p.known);
    return {quantity:q===null?null:Math.round(q*1e6)/1e6,packages,material,parts,subtotal,total:complete?subtotal:null,complete,warnings};
  }
  function price(p){return p?.priceLow===null||p?.priceLow===undefined?'待询价':'¥'+p.priceLow.toLocaleString('zh-CN')+(p.priceLow===p.priceHigh?'':'–'+p.priceHigh.toLocaleString('zh-CN'))+' / '+(p.rawUnit||units[p.unit]);}
  function money(v){return v?'¥'+v.low.toLocaleString('zh-CN',{maximumFractionDigits:2})+(v.low===v.high?'':'–'+v.high.toLocaleString('zh-CN',{maximumFractionDigits:2})):'待估算';}
  function parseCSV(input){
    const rows=[];let row=[],field='',quoted=false;
    const s=input.replace(/^\uFEFF/,'');
    for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'&&s[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}else if(c==='"'){if(field)throw new Error('CSV引号格式错误');quoted=true;}else if(c===','){row.push(field);field='';}else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field='';}else field+=c;}
    if(quoted)throw new Error('CSV引号未闭合');row.push(field);if(row.some(x=>x.trim()))rows.push(row);
    if(rows.length<2)throw new Error('CSV需包含表头和至少一条产品');if(rows.length>201)throw new Error('每次最多导入200条产品');
    const headers=rows.shift().map(x=>x.trim());if(new Set(headers).size!==headers.length)throw new Error('CSV表头重复');
    return rows.map((r,i)=>{if(r.length!==headers.length)throw new Error('第'+(i+2)+'行列数不一致');return Object.fromEntries(headers.map((h,j)=>[h,r[j].trim()]));});
  }
  globalThis.MaterialCost={units,tiers,sources,safeProduct,safeCost,estimate,price,money,parseCSV};
})();
