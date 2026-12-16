/* User-sourced quotations and measured quantities; no model-generated prices. */
(()=>{
  const C=globalThis.MaterialCost;
  let products=[],importRows=[],editingImage=null,ready=false;
  const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const options=obj=>Object.entries(obj).map(([id,label])=>`<option value="${id}">${h(label)}</option>`).join('');
  const field=(key,label,type='text',attrs='')=>`<label>${label}<input name="${key}" type="${type}" ${attrs}></label>`;
  const number=(key,label)=>field(key,label,'number','min="0" step="any" placeholder="留空表示未知"');
  const pair=(key,label)=>`<fieldset><legend>${label}</legend><div class="cost-pair">${number(key+'Low','下限')}${number(key+'High','上限')}</div></fieldset>`;
  const base=r=>r.cost||(r.cost={});
  function cost(r){return C.safeCost(r?.cost||{});}
  function selected(r){return r?.cost?.selected||null;}
  function detail(p){return [p.brand,p.model,p.specification].filter(Boolean).join(' · ')||'品牌／规格待补充';}
  function provenance(p){return [C.sources[p.sourceType],p.sourceSite,p.sourceNote,p.sourceType==='web'?'查询 '+p.retrievedAt+' / 原站更新 '+(p.sourceUpdated||'未注明'):p.quoteDate?'报价 '+p.quoteDate:'报价日期待补充',p.validUntil?'有效至 '+p.validUntil:'',p.city||'适用地区未注明',p.sourceLocation?'发货地 '+p.sourceLocation:'',p.rawUnit?'原站单位 '+p.rawUnit:'',p.minimumOrder?'最少起订 '+p.minimumOrder:'',p.supplier].filter(Boolean).join(' · ');}
  function source(p){return p.sourceUrl?`<a href="${h(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看报价来源 ↗</a>`:'';}
  function snapshotNotice(p){const fresh=products.find(x=>x.id===p.id);return fresh&&JSON.stringify(C.safeProduct(fresh))!==JSON.stringify(C.safeProduct(p))?'库中报价已修改；看板保留选定时的报价，重新选择可更新。':'';}
  async function load(){products=(await api('/api/material-products')).items;renderCatalog();if(ready)render();}
  function productCard(p,mode,c){
    const card=node('article','product-card');card.dataset.product=p.id;
    if(p.image){const img=node('img','product-image');img.src=window.MaterialShare?.url(p.image)||p.image;img.alt=p.name;img.loading='lazy';card.append(img);}
    const body=node('div','product-body');
    body.innerHTML=`<span class="eyebrow">${h(C.tiers[p.tier])} · ${h(material(p.materialId)?.name)}</span><h3>${h(p.name)}</h3><p>${h(detail(p))}</p><strong class="product-price">${h(C.price(p))}</strong><p class="quote-provenance">${h(provenance(p))}</p><p>${h(p.inclusions||'报价范围未注明，请核对税费、运费、基层等项目。')}</p>${p.packSize?`<p>每包装 ${h(p.packSize)} ${h(C.units[p.unit])}</p>`:''}${source(p)}`;
    if(mode==='select'){
      const result=C.estimate(p,c),preview=node('p','product-estimate',result.complete?'预计总费用 '+C.money(result.total):'已知费用小计 '+C.money(result.subtotal));body.append(preview);
      const b=node('button','button outline',selected(active())?.id===p.id?'更新所选报价':'选作相似产品');b.onclick=()=>{base(active()).selected=structuredClone(C.safeProduct(p));scheduleDraft();render();};body.append(b);
    }else{const b=node('button','button outline','编辑报价');b.onclick=()=>openProduct(p);body.append(b);}
    card.append(body);return card;
  }
  function summaryHTML(r){
    let c;try{c=cost(r);}catch(e){return `<p class="cost-alert" role="status">${h(e.message)}。相同数值请上下限都填写；明确不发生的费用可填 0。</p>`;}
    const p=c?.selected,e=C.estimate(p,c||{});
    return `${p?`<div class="selected-quote"><span class="eyebrow">已选相似产品 · 报价快照</span><h3>${h(p.name)}</h3><p>${h(detail(p))}</p><strong>${h(C.price(p))}</strong><p>${h(provenance(p))}</p><p>报价范围：${h(p.inclusions||'未注明')}</p>${source(p)}${snapshotNotice(p)?`<p class="cost-alert">${h(snapshotNotice(p))}</p>`:''}</div>`:'<p class="cost-empty">尚未选择产品。可在上方采用百度以图搜图比价，或从下方团队价格库挑选。</p>'}
    <div class="cost-measure">采购数量：${e.quantity===null||e.quantity===undefined?'待填写':h(e.quantity)+' '+h(p.rawUnit||C.units[p.unit])}${e.packages?' · '+h(e.packages)+' 包（已按整包取整）':''}</div>
    <div class="cost-lines">${e.parts.map(x=>`<div><span>${x.name}费</span><strong>${x.known?h(C.money(x)):x.name==='材料'?'待询价／待数量':'待评估'}</strong></div>`).join('')}<div class="cost-total"><span>${e.complete?'预计总费用':'已知费用小计'}</span><strong>${h(C.money(e.complete?e.total:e.subtotal))}</strong></div></div>
    <p class="cost-footnote">${e.complete?'方案阶段估算；施工与采购前请核对范围。':'尚有费用未知，小计不代表完整预算。'} 人工和辅材按净面积计算，材料采购量计入损耗与整包取整。</p>
    <ul class="cost-warnings">${e.warnings.map(w=>`<li>${h(w)}</li>`).join('')}</ul>`;
  }
  function projectHTML(regions){
    let low=0,high=0,known=0,complete=0;
    for(const r of regions){try{const c=cost(r)||{},e=C.estimate(c.selected,c);if(e.subtotal){low+=e.subtotal.low;high+=e.subtotal.high;known++;}if(e.complete)complete++;}catch{}}
    return `<strong>项目已知费用小计：${known?h(C.money({low,high})):'待估算'}</strong><p>${complete} / ${regions.length} 个区域费用完整。${regions.length-complete?'未完整的区域仍需补充产品、数量或费用。':''} 同一施工范围请勿在多个区域重复填写。</p>`;
  }
  function renderComparisons(){
    const host=$('#cost-comparisons'),r=active();if(!r)return;
    let c;try{c=cost(r)||{};}catch{host.replaceChildren(node('p','cost-alert','请先补全费用上下限，再查看对比。'));return;}
    const list=products.filter(p=>p.materialId===r.materialId);
    host.replaceChildren();for(const [id,label]of Object.entries(C.tiers)){
      const col=node('section','cost-tier');col.append(node('h3',null,label));const matches=list.filter(p=>p.tier===id);
      if(!matches.length)col.append(node('p','cost-empty','暂无该档报价，可在价格库补充。'));
      for(const p of matches)col.append(productCard(p,'select',c));host.append(col);
    }
    $('#cost-match-note').textContent='按当前材料类别列出 '+list.length+' 项团队产品。相似性请结合实物确认；档位由录入人定义，各报价会注明地区和日期。';
  }
  function updateEstimate(){const r=active();$('#cost-summary').innerHTML=r?summaryHTML(r):'';$('#cost-project').innerHTML=projectHTML(S.regions);renderComparisons();}
  function render(){
    if(!ready)return;const r=active();$('#cost-no-region').hidden=!!r;$('#cost-workspace').hidden=!r;$('#cost-project').innerHTML=projectHTML(S.regions);if(!r){window.MaterialQuoteUI?.render();return;}
    const c=base(r);if(c.selected&&c.selected.materialId!==r.materialId){c.selected=null;scheduleDraft();toast('材料类别已变化，请重新选择对应产品报价');}
    $('#cost-region-name').textContent=r.name;
    for(const input of $('#cost-form').elements){if(input.name)input.value=c[input.name]??'';}
    $('#cost-material-name').placeholder=(material(r.materialId)?.name.split(' / ')[0]||'材料')+'（待样板确认）';
    $('#cost-clear-product').hidden=!c.selected;updateEstimate();window.MaterialQuoteUI?.render();
  }
  function renderCatalog(){
    if(!ready)return;const q=$('#products-query').value.toLowerCase(),m=$('#products-material').value,t=$('#products-tier').value;
    const list=products.filter(p=>(!m||m===p.materialId)&&(!t||t===p.tier)&&(!q||[p.name,p.brand,p.model,p.specification,p.city,p.supplier].join(' ').toLowerCase().includes(q)));
    $('#products-count').textContent=products.length;const grid=$('#products-grid');grid.replaceChildren(...list.map(p=>productCard(p,'edit')));
    $('#products-empty').hidden=!!list.length;
  }
  function openProduct(p){
    const f=$('#product-form');f.reset();$('#product-status').textContent='';
    for(const input of f.elements){if(input.name)input.value=p?.[input.name]??'';}
    f.elements.materialId.value=p?.materialId||active()?.materialId||'wood';f.elements.tier.value=p?.tier||'standard';f.elements.unit.value=p?.unit||'m2';f.elements.sourceType.value=p?.sourceType||'supplier';
    editingImage=p?.image||null;$('#product-photo-label').textContent=editingImage?'已附产品图片':'尚未附图（可选）';$('#product-heading').textContent=p?'编辑材料报价':'录入材料报价';$('#product-dialog').showModal();
  }
  async function saveProduct(e){
    e.preventDefault();const form=e.currentTarget,b=$('#product-submit');b.disabled=true;
    try{const raw=Object.fromEntries(new FormData(form));delete raw.photo;const photo=form.elements.photo.files[0];if(photo)editingImage=await readImage(photo);const p=C.safeProduct(raw);p.image=editingImage;await api('/api/material-products',p);await load();$('#product-dialog').close();toast('材料报价已存入团队价格库');}catch(error){$('#product-status').textContent=error.message;}finally{b.disabled=false;}
  }
  const csvFields=['name','materialId','tier','unit','priceLow','priceHigh','brand','model','specification','city','supplier','sourceType','sourceNote','quoteDate','validUntil','packSize','inclusions','sourceUrl','notes'];
  function downloadCSV(){
    const sample={name:'请替换为实际产品名称',materialId:'wood',tier:'standard',unit:'m2',sourceType:'supplier'};
    const text='\uFEFF'+csvFields.join(',')+'\r\n'+csvFields.map(k=>sample[k]||'').join(',')+'\r\n';
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));download(url,'材境-材料报价导入模板.csv');setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  async function previewCSV(file){
    importRows=[];$('#csv-submit').disabled=true;$('#csv-preview').replaceChildren();$('#csv-status').textContent='';
    try{if(!file) return;if(file.size>2_000_000)throw new Error('CSV请小于2 MB');const raw=C.parseCSV(await file.text());if(!Object.hasOwn(raw[0],'name')||!Object.hasOwn(raw[0],'materialId')||!Object.hasOwn(raw[0],'unit'))throw new Error('请使用模板表头：name、materialId、unit 等');importRows=raw.map((r,i)=>{try{return C.safeProduct(r);}catch(e){throw new Error('第'+(i+2)+'行：'+e.message);}});
      const table=node('table');table.innerHTML='<thead><tr><th>产品名称</th><th>档位</th><th>单价</th><th>依据 / 日期</th></tr></thead><tbody>'+importRows.map(p=>`<tr><td>${h(p.name)}</td><td>${h(C.tiers[p.tier])}</td><td>${h(C.price(p))}</td><td>${h(provenance(p))}</td></tr>`).join('')+'</tbody>';$('#csv-preview').append(table);$('#csv-status').textContent='预览 '+importRows.length+' 条；确认后全部新增到共享价格库，不覆盖原有报价。';$('#csv-submit').disabled=false;
    }catch(e){importRows=[];$('#csv-status').textContent=e.message;}
  }
  async function init(){
    $('#cost-results').innerHTML=`<div class="cost-heading"><div><span class="eyebrow">MATERIAL & COST</span><h2>材料名称与费用</h2><p>通过百度以图搜图自动比价，或从团队价格库选择产品估算项目费用。</p></div><button id="cost-add" class="button outline">录入报价 ＋</button></div><div id="cost-no-region" class="cost-empty">可先查看类别参考价。计算费用时，请框选材料或将整图作为一个区域。</div><div id="cost-workspace" hidden><h3 id="cost-region-name"></h3><form id="cost-form" class="cost-form" autocomplete="off"><div class="cost-fields">${field('materialName','材料候选名称','text','id="cost-material-name" maxlength="160"')}${field('city','项目城市','text','maxlength="60" placeholder="例如：上海"')}${number('area','实测净面积（㎡）')}${number('quantity','实际长度（延米）／件数')}${field('lossPercent','损耗率（%）','number','min="0" max="100" step="any" placeholder="请明确填写；无损耗填 0"')}</div><p class="cost-footnote">面积请依据图纸或实测填写。延米和按件计价使用“实际长度／件数”；平方英尺会从平方米换算。材料候选名称由你确认，不代表已识别品牌或原图同款。</p><div class="cost-fields cost-fees">${pair('labor','人工费（元 / 净㎡）')}${pair('aux','辅材费（元 / 净㎡）')}${pair('other','其他费用合计（元）')}</div><label>费用备注<textarea name="costNote" maxlength="500" rows="2" placeholder="注明包含／不包含税费、运费、基层处理等；明确为零的费用上下限均填 0"></textarea></label></form><div class="cost-summary-head"><h3>当前选材与费用</h3><button id="cost-clear-product" class="quiet" hidden>取消所选产品</button></div><div id="cost-summary" aria-live="polite"></div><div class="cost-summary-head"><h3>三档选材对比</h3><button id="cost-refresh" class="quiet">刷新团队报价 ↻</button></div><p id="cost-match-note" class="cost-footnote"></p><div id="cost-comparisons" class="cost-comparisons"></div></div><div id="cost-project" class="cost-project"></div>`;
    $('#products-view').innerHTML=`<div class="section-head"><div><span class="eyebrow">TEAM MATERIAL CATALOG</span><h1>材料价格库 <small id="products-count">0</small></h1></div><div class="product-actions"><button id="products-csv" class="button outline">导入 CSV 报价表</button><button id="products-add" class="button primary">录入材料报价 ＋</button></div></div><p class="cost-footnote">共享团队录入的产品与报价。图片识别只提供材料方向；具体品牌、规格和价格需有来源依据。货币统一为人民币。</p><div class="library-filter"><input id="products-query" placeholder="搜索名称、品牌、规格、城市或供应商"><select id="products-material"><option value="">全部材料</option></select><select id="products-tier"><option value="">全部档位</option>${options(C.tiers)}</select></div><div id="products-grid" class="products-grid"></div><div id="products-empty" class="cost-empty"><h3>从一条团队报价开始</h3><p>可以录入供应商报价、官网标价或历史采购价，也可以先保存待询价的产品。用 Excel 按模板整理后，另存为 UTF-8 CSV 即可批量导入。</p><button id="products-empty-add" class="button outline">录入第一条报价 ＋</button></div>`;
    const dialog=node('dialog','product-dialog');dialog.id='product-dialog';dialog.innerHTML=`<form id="product-form"><div class="dialog-heading"><h2 id="product-heading">录入材料报价</h2><button class="close-dialog" type="button" aria-label="关闭">×</button></div><input name="id" type="hidden"><p>有价格时必须填写价格依据和日期。尚未报价可将上下限同时留空，显示“待询价”。</p><div class="product-form-grid">${field('name','材料／产品名称 *','text','required maxlength="160"')}<label>材料类别 *<select name="materialId"></select></label>${field('brand','品牌')}${field('model','型号')}${field('specification','规格／表面工艺')}<label>选材档位<select name="tier">${options(C.tiers)}</select></label><label>计价单位<select name="unit">${options(C.units)}</select></label>${number('packSize','每包装数量（可选；按计价单位）')}${number('priceLow','单价下限（人民币）')}${number('priceHigh','单价上限（人民币）')}${field('city','适用城市','text','placeholder="例如：上海 / 全国"')}${field('supplier','供应商')}<label>价格来源<select name="sourceType">${options(C.sources)}</select></label>${field('sourceNote','价格依据（有价格时必填）','text','maxlength="500" placeholder="例如：供应商报价单编号、采购记录或网页说明"')}${field('quoteDate','报价日期','date')}${field('validUntil','有效期至（可选）','date')}${field('sourceUrl','来源链接（可选，HTTPS）','url','placeholder="https://…"')}${field('inclusions','报价范围','text','maxlength="400" placeholder="注明税费、运费、基层、安装等是否包含"')}</div><label>产品备注<textarea name="notes" maxlength="500" rows="2"></textarea></label><label>产品图片（可选）<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><div class="product-actions"><span id="product-photo-label"></span><button type="button" id="product-use-crop" class="quiet">使用当前局部图</button><button type="button" id="product-remove-photo" class="quiet">移除图片</button></div><p id="product-status" role="status"></p><button id="product-submit" class="button primary">保存到团队价格库</button></form>`;document.body.append(dialog);
    const csv=node('dialog','csv-dialog');csv.id='csv-dialog';csv.innerHTML=`<div class="dialog-heading"><h2>导入报价表</h2><button class="close-dialog" aria-label="关闭">×</button></div><p>先下载模板，在 Excel 中整理并另存为 UTF-8 CSV。每次最多 200 条，全部验证通过才会写入。导入为新增，不覆盖旧报价。</p><button id="csv-template" class="button outline">下载 CSV 模板 ↓</button><details class="csv-help"><summary>字段填写说明</summary><p>name 名称；materialId 材料类别；unit 计价单位；tier 档位；priceLow / priceHigh 单价上下限；brand 品牌；model 型号；specification 规格；city 城市；supplier 供应商；sourceType 来源类型；sourceNote 价格依据；quoteDate 报价日期；validUntil 有效期；packSize 每包装数量；inclusions 报价范围；sourceUrl 来源链接；notes 备注。</p><p>unit：m2 ㎡ / ft2 平方英尺 / lm 延米 / piece 件。tier：economy 经济 / standard 标准 / premium 升级。sourceType：supplier 供应商 / official 官网 / purchase 历史采购 / estimate 人工估算。日期 YYYY-MM-DD。单价仅填数字；同一价格上下限填相同数字。</p><p id="csv-material-help"></p></details><label>选择 UTF-8 CSV<input id="csv-file" type="file" accept=".csv,text/csv"></label><div id="csv-preview" class="csv-preview"></div><p id="csv-status" role="status"></p><button id="csv-submit" class="button primary" disabled>确认新增报价</button>`;document.body.append(csv);
    ready=true;fill('#products-material',S.meta.materials);fill('#product-form select[name="materialId"]',S.meta.materials);$('#csv-material-help').textContent='materialId：'+S.meta.materials.map(m=>m.id+' = '+m.name).join('；');
    for(const b of [dialog.querySelector('.close-dialog'),csv.querySelector('.close-dialog')])b.onclick=()=>b.closest('dialog').close();
    for(const id of ['cost-add','products-add','products-empty-add'])$('#'+id).onclick=()=>openProduct();
    $('#cost-form').onsubmit=e=>e.preventDefault();$('#cost-form').oninput=e=>{const r=active();if(!r||!e.target.name)return;base(r)[e.target.name]=e.target.value;if(e.target.name==='materialName')window.MaterialQuoteUI?.setKeyword(e.target.value);updateEstimate();scheduleDraft();};
    $('#cost-clear-product').onclick=()=>{base(active()).selected=null;render();scheduleDraft();};$('#cost-refresh').onclick=()=>load().catch(e=>toast(e.message));
    for(const id of ['products-query','products-material','products-tier'])$('#'+id).addEventListener('input',renderCatalog);
    $('#product-form').onsubmit=saveProduct;$('#product-use-crop').onclick=()=>{const r=active();if(!r?.image)return toast('请先在参考图中选择局部');editingImage=r.image;$('#product-form').elements.photo.value='';$('#product-photo-label').textContent='将使用当前局部图（材料表达参考）';};$('#product-remove-photo').onclick=()=>{editingImage=null;$('#product-form').elements.photo.value='';$('#product-photo-label').textContent='已移除图片';};
    $('#products-csv').onclick=()=>{$('#csv-dialog').showModal();};$('#csv-template').onclick=downloadCSV;$('#csv-file').onchange=e=>previewCSV(e.target.files[0]);
    $('#csv-submit').onclick=async()=>{const b=$('#csv-submit');b.disabled=true;try{const result=await api('/api/material-products/import',{items:importRows});importRows=[];await load();$('#csv-file').value='';$('#csv-preview').replaceChildren();$('#csv-dialog').close();toast('已新增 '+result.count+' 条报价');}catch(e){$('#csv-status').textContent=e.message;b.disabled=!importRows.length;}};
    const form=$('#product-form');const extra=node('details','web-quote-fields');extra.innerHTML='<summary>专业网站来源记录（网页参考价使用）</summary><div class="product-form-grid">'+field('sourceSite','来源网站')+field('retrievedAt','网页查询日期','date')+field('sourceUpdated','原站更新时间','date')+field('sourceLocation','原站发货地')+field('rawUnit','原站计价单位')+field('rawPrice','原站单价文字')+number('minimumQuantity','最少起订数量（同计价单位）')+field('minimumOrder','原站起订说明')+field('matchNote','匹配说明')+'</div>';$('#product-status').before(extra);
    window.MaterialQuoteUI?.init();render();try{await load();}catch(e){$('#products-empty').textContent='价格库暂未加载：'+e.message;toast(e.message);}
  }
  function exportRegion(r){if(!r.cost)return '<p>此区域尚未进行材料费用分析。</p>';const p=selected(r);return `<div class="cost-export"><h3>材料与费用</h3><p>材料候选：${h(r.cost.materialName||material(r.materialId)?.name||'待确认')}（待样板确认）</p><p>项目城市：${h(r.cost.city||'未填写')}；实测净面积：${h(r.cost.area??'未填写')} ㎡；长度／件数：${h(r.cost.quantity??'未填写')}；损耗：${h(r.cost.lossPercent??'未填写')}%</p>${summaryHTML(r)}<p>费用备注：${h(r.cost.costNote||'未填写')}</p>${p?.notes?`<p>产品备注：${h(p.notes)}</p>`:''}</div>`;}
  async function selectProduct(p,rid){const r=S.regions.find(x=>x.id===rid);if(r&&r.materialId===p.materialId){base(r).selected=structuredClone(C.safeProduct(p));scheduleDraft();}await load();render();}
  globalThis.MaterialCostUI={init,render,renderCatalog,reload:load,exportRegion,exportProject:()=>projectHTML(S.regions),selectProduct};
})();
