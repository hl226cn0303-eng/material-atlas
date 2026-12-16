(()=>{
  const C=globalThis.MaterialCost,cache=new Map(),keywords=new Map(),baiduQuotes=new Map();let mounted=false;
  const defaults={travertine:'洞石',marble:'大理石',wood:'木饰面',plaster:'艺术涂料',concrete:'微水泥',tile:'瓷砖',metal:'不锈钢',brass:'黄铜',fabric:'软包',glass:'玻璃',brick:'陶土砖',leather:'皮革'};
  const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const todayStr=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  const defaultKeyword=r=>(r.cost?.materialName||defaults[r.materialId]||'').replace(/[（(][^）)]*(候选|确认)[^）)]*[）)]/g,'').trim().slice(0,60);
  const regionKey=r=>r.id+'|'+r.materialId;
  function query(r){return {materialId:r.materialId,keyword:keywords.get(regionKey(r))??defaultKeyword(r),city:r.cost?.city||''};}

  function compareBaidu(items){
    const valid=(items||[]).filter(x=>Number.isFinite(x.price)&&x.price>0).sort((a,b)=>a.price-b.price);
    if(!valid.length)return null;
    const prices=valid.map(x=>x.price);
    const min=prices[0],max=prices[prices.length-1];
    const avg=Math.round((prices.reduce((a,b)=>a+b,0)/prices.length)*100)/100;
    const mid=prices.length%2?prices[(prices.length-1)/2]:Math.round(((prices[prices.length/2-1]+prices[prices.length/2])/2)*100)/100;
    const suggestedName=valid[0].title.replace(/商场|热卖|包邮|新款|厂家直销|定制|批发/g,'').trim().slice(0,60)||valid[0].title.slice(0,60);
    return {items:valid,min,max,avg,mid,count:valid.length,suggestedName};
  }

  async function adoptBaiduQuote({name,priceLow,priceHigh,unit,tier,platform,sourceUrl,rid,note}){
    const r=S.regions.find(x=>x.id===rid)||active();
    if(!r)return toast('请先在左侧选择一个材料区域。');
    const safeUrl=(()=>{try{const u=new URL(sourceUrl);return u.protocol==='https:'?u.href:'https://graph.baidu.com/';}catch{return 'https://graph.baidu.com/';}})();
    const product=C.safeProduct({
      name:String(name||'百度搜图同款材料').slice(0,120),
      materialId:r.materialId,
      tier:tier||'standard',
      unit:unit||'m2',
      priceLow,priceHigh,
      city:r.cost?.city||'全国',
      supplier:platform||'百度识图相关商品',
      sourceType:'web',
      sourceSite:'百度识图 · '+(platform||'电商同款'),
      sourceNote:note||'百度以图搜图相关商品自动比价采集',
      sourceUrl:safeUrl,
      retrievedAt:todayStr(),
      rawPrice:'¥'+priceLow+(priceLow===priceHigh?'':'–'+priceHigh),
      rawUnit:C.units[unit||'m2'],
      inclusions:'电商参考标价，税费、运费、龙骨基层与安装费请另行核对。'
    });
    const saved=await api('/api/material-products',product);
    if(!r.cost)r.cost={};
    if(!r.cost.materialName)r.cost.materialName=product.name.slice(0,80);
    await MaterialCostUI.selectProduct(saved,r.id);
    toast('已将百度比价结果填入当前材料费用并存入团队价格库');
  }

  function renderBaiduCompare(){
    const host=$('#baidu-compare-box');
    if(!host)return;
    const r=active();
    const record=baiduQuotes.get(r?.id||'__whole__');
    host.replaceChildren();
    if(record?.generation!==S.generation||!record.items?.length){
      host.innerHTML='<p class="cost-footnote">在「四站搜图」框选表面并完成百度识图后，页面上识别到的「相关商品」价格会自动汇总到这里比价，并支持一键填入下方费用估算。</p>';
      return;
    }
    const stats=compareBaidu(record.items);
    if(!stats)return;
    const summary=node('div','selected-quote');
    summary.innerHTML=`<span class="eyebrow">BAIDU VISUAL PRICE COMPARISON · 共比价 ${stats.count} 条同款</span>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:10px 0;">
        <div><small>最低价</small><br><strong style="font-size:1.15em;">¥${stats.min.toFixed(2)}</strong></div>
        <div><small>中位参考价</small><br><strong style="font-size:1.15em;">¥${stats.mid.toFixed(2)}</strong></div>
        <div><small>平均价</small><br><strong style="font-size:1.15em;">¥${stats.avg.toFixed(2)}</strong></div>
        <div><small>最高价</small><br><strong style="font-size:1.15em;">¥${stats.max.toFixed(2)}</strong></div>
      </div>
      <p class="cost-footnote">识别同款名称：<strong>${h(stats.suggestedName)}</strong></p>`;
    const bar=node('div','online-adopt');
    bar.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:8px;';
    const unitSel=node('select');unitSel.setAttribute('aria-label','计价单位');
    for(const [id,label]of Object.entries({m2:'按 ㎡ 计价',lm:'按延米计价',piece:'按件/套计价'})){const o=node('option',null,label);o.value=id;unitSel.append(o);}
    const areaWrap=node('label');
    areaWrap.style.cssText='display:inline-flex;align-items:center;gap:6px;margin:0;white-space:nowrap;';
    const areaLabel=node('span',null,'总面积');
    const areaInput=document.createElement('input');
    areaInput.type='number';areaInput.min='0';areaInput.step='any';areaInput.placeholder='输入㎡';
    areaInput.style.cssText='width:92px;padding:6px 10px;border-radius:999px;border:1px solid var(--line,#d6d4ce);';
    areaInput.value=(r?.cost?.area!==null&&r?.cost?.area!==undefined)?r.cost.area:'';
    const areaUnitText=node('span',null,'㎡');
    areaWrap.append(areaLabel,areaInput,areaUnitText);
    const totalOut=node('strong');
    totalOut.style.cssText='padding:6px 12px;border-radius:999px;background:rgba(0,0,0,.05);font-size:.92em;white-space:nowrap;';
    const fmtMoney=v=>'¥'+Number(v).toLocaleString('zh-CN',{maximumFractionDigits:2});
    const refreshTotal=()=>{
      const a=Number(areaInput.value);
      const u=unitSel.value;
      areaLabel.textContent=u==='m2'?'总面积':u==='lm'?'总长度':'总数量';
      areaUnitText.textContent=u==='m2'?'㎡':u==='lm'?'延米':'件';
      areaInput.placeholder=u==='m2'?'输入㎡':u==='lm'?'输入延米':'输入件数';
      if(Number.isFinite(a)&&a>0){
        const lo=Math.round(stats.min*a*100)/100,hi=Math.round(stats.max*a*100)/100,avgT=Math.round(stats.avg*a*100)/100;
        totalOut.textContent='总费用：'+(lo===hi?fmtMoney(lo):fmtMoney(lo)+'–'+fmtMoney(hi))+'（均价约 '+fmtMoney(avgT)+'）';
      }else{
        totalOut.textContent='总费用：请输入'+areaLabel.textContent;
      }
    };
    areaInput.oninput=()=>{
      if(r){
        if(!r.cost)r.cost={};
        if(unitSel.value==='m2'){
          r.cost.area=areaInput.value;
          const formArea=document.querySelector('#cost-form input[name="area"]');
          if(formArea)formArea.value=areaInput.value;
        }else{
          r.cost.quantity=areaInput.value;
          const formQty=document.querySelector('#cost-form input[name="quantity"]');
          if(formQty)formQty.value=areaInput.value;
        }
        scheduleDraft();
      }
      refreshTotal();
    };
    unitSel.onchange=refreshTotal;
    refreshTotal();
    const tierSel=node('select');tierSel.setAttribute('aria-label','选材档位');
    for(const [id,label]of Object.entries(C.tiers)){const o=node('option',null,label);o.value=id;tierSel.append(o);}
    tierSel.value='standard';
    const fillNameBtn=node('button','button outline','填入材料名称');fillNameBtn.type='button';
    fillNameBtn.onclick=()=>{
      if(!r)return;
      if(!r.cost)r.cost={};
      r.cost.materialName=stats.suggestedName;
      if($('#cost-material-name'))$('#cost-material-name').value=stats.suggestedName;
      setKeyword(stats.suggestedName);
      scheduleDraft();
      toast('已将百度同款名称填入材料候选名称');
    };
    const adoptRangeBtn=node('button','button primary',`采用比价区间 ¥${stats.min}–${stats.max} →`);adoptRangeBtn.type='button';
    adoptRangeBtn.onclick=async()=>{
      adoptRangeBtn.disabled=true;
      try{
        await adoptBaiduQuote({
          name:stats.suggestedName,priceLow:stats.min,priceHigh:stats.max,
          unit:unitSel.value,tier:tierSel.value,
          platform:stats.items.map(x=>x.platform).filter((v,i,a)=>a.indexOf(v)===i).slice(0,3).join('/'),
          sourceUrl:record.pageUrl||stats.items[0].url,rid:r?.id,
          note:`百度以图搜图比价（共 ${stats.count} 条：最低 ¥${stats.min}、中位 ¥${stats.mid}、均价 ¥${stats.avg}、最高 ¥${stats.max}）`
        });
      }catch(e){toast(e.message);}finally{adoptRangeBtn.disabled=false;}
    };
    bar.append(unitSel,areaWrap,totalOut,tierSel,fillNameBtn,adoptRangeBtn);
    summary.append(bar);
    host.append(summary);

    const grid=node('div','online-results');
    for(const item of stats.items.slice(0,12)){
      const diffPct=Math.round(((item.price-stats.avg)/stats.avg)*100);
      const badge=diffPct<=-5?`低于均价 ${Math.abs(diffPct)}% · 性价比优先`:diffPct>=8?`高于均价 ${diffPct}%`:'接近市场均价';
      const c=node('article','online-quote-card');
      c.innerHTML=`<span class="eyebrow">${h(item.platform)} · ${h(badge)}</span><h4>${h(item.title)}</h4><strong>¥${item.price.toFixed(2)}</strong><p><a href="${h(item.url)}" target="_blank" rel="noopener noreferrer">查看原商品 ↗</a></p>`;
      const b=node('button','button outline','采用此单价并入库');b.type='button';
      b.onclick=async()=>{
        b.disabled=true;
        try{
          await adoptBaiduQuote({
            name:item.title,priceLow:item.price,priceHigh:item.price,
            unit:unitSel.value,tier:tierSel.value,platform:item.platform,
            sourceUrl:item.url,rid:r?.id,
            note:`百度以图搜图同款单价（${item.platform}，同批比价均价 ¥${stats.avg}）`
          });
        }catch(e){toast(e.message);}finally{b.disabled=false;}
      };
      c.append(b);
      grid.append(c);
    }
    host.append(grid);
  }

  function card(item,run,rid){
    const n=node('article','online-quote-card');
    const older=item.sourceUpdated&&new Date(item.retrievedAt)-new Date(item.sourceUpdated)>180*86400_000;
    n.innerHTML=`<span class="eyebrow">相似材料参考 · ${h(item.sourceSite)}</span><h4>${h(item.name)}</h4><strong>${item.product?h(C.price(item.product)):'待询价／待核实'}</strong><p>${h(item.supplier||'商家未注明')} · 发货地 ${h(item.sourceLocation||'未注明')}</p><p>原站更新：${h(item.sourceUpdated||'未注明')} · 查询：${h(item.retrievedAt)}</p>${older?'<p class="cost-alert">原站信息较早，请向商家重新询价。</p>':''}<details><summary>规格与匹配依据</summary><p>规格：${h(item.specification||'原站列表未明确，请在产品页核对')}</p><p>原站标价文字：${h(item.rawPrice||'未注明')}；单位：${h(item.rawUnit||'未注明')}；最少起订：${h(item.minimumOrder||'未注明')}</p><p>${h(item.match.note)}</p><p>${h(item.inclusions||'报价范围待核对')}</p></details><a href="${h(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">原始产品与报价 ↗</a>`;
    if(item.usable&&active()){
      const controls=node('div','online-adopt');const tier=node('select');tier.setAttribute('aria-label',item.name+'的选材档位');for(const [id,label]of Object.entries(C.tiers)){const o=node('option',null,label);o.value=id;tier.append(o);}tier.value='standard';
      const b=node('button','button outline','采用此参考价');b.type='button';
      b.onclick=async()=>{b.disabled=true;try{const p=await api('/api/material-quotes/adopt',{searchId:run.id,itemId:item.id,tier:tier.value});await MaterialCostUI.selectProduct(p,rid);toast('已采用专业网站参考价，并保留原始来源');}catch(e){toast(e.message);}finally{b.disabled=false;}};controls.append(tier,b);n.append(controls);
    }else n.append(node('p','cost-alert',item.usable?'选定区域后可采用此价格':item.reason||'价格／单位待核实，暂不能直接计算费用'));
    return n;
  }
  function draw(entry,rid){
    const host=$('#quote-results'),status=$('#quote-status');host.replaceChildren();$('#quote-source-links').replaceChildren();
    if(entry?.pending){status.textContent='正在查询专业建材网站，并核对产品单价与计价单位…';host.append(node('p','cost-footnote','首次查询通常需要几秒；只查询材料文字，不上传参考图片。'));return;}
    if(entry?.error){status.textContent=entry.error;return;}
    if(!entry?.data){status.textContent='按材料名称查询公开产品报价；原站标价可作为方案参考。';return;}
    const run=entry.data;status.textContent='检索“'+run.query.keyword+'” · '+run.items.length+' 条产品，'+run.items.filter(x=>x.usable).length+' 条可作估算参考。查询 '+run.retrievedAt+'；原站价格可能另有更新日期。';
    for(const source of run.sources){
      const group=node('section','online-source');const top=node('div','online-source-head');top.append(node('h4',null,source.name),node('span',null,source.state==='ready'?'已读取 '+source.count+' 条':source.state==='empty'?'未找到匹配产品':'暂不可读取'));group.append(top);
      if(source.fallback)group.append(node('p','cost-alert','具体名称暂无公开结果，以下改按“'+source.keyword+'”提供类别参考。'));
      if(!source.items.length)group.append(node('p','cost-footnote',source.message));
      for(const item of source.items)group.append(card(item,run,rid));host.append(group);
    }
    const links=$('#quote-source-links');links.replaceChildren(...run.links.map(l=>{const a=node('a',null,l.name+' ↗');a.href=l.url;a.target='_blank';a.rel='noopener noreferrer';return a;}));
  }
  async function search(force=false){
    const r=current();if(!r)return;const input=$('#quote-keyword'),keyword=input.value.trim()||defaultKeyword(r);keywords.set(regionKey(r),keyword);input.value=keyword;
    const q=query(r),key=JSON.stringify(q),rid=r.id;
    let entry=cache.get(key);if(!force&&entry&&!entry.error&&Date.now()-entry.createdAt<300000){draw(entry,rid);return;}
    entry={pending:true,createdAt:Date.now()};cache.set(key,entry);while(cache.size>40)cache.delete(cache.keys().next().value);draw(entry,rid);
    try{entry.data=await api('/api/material-quotes/search',q);}catch(e){entry.error='本次查价未完成：'+e.message;}finally{entry.pending=false;const now=current();if(now&&JSON.stringify(query(now))===key&&cache.get(key)===entry&&S.result==='cost')draw(entry,now.id);}
  }
  let preview, generation;
  const current=()=>active()||preview;
  async function detect(candidate){
    try{
      const job=await api('/api/analyze',{image:S.image});
      for(let i=0;i<45;i++){
        await pause(1200);
        if(candidate!==preview||generation!==S.generation||candidate.manual)return;
        const j=await api('/api/jobs/'+job.id);
        if(j.state==='error')break;
        if(j.state!=='complete')continue;
        const id=j.result.materials[0]?.id;
        if(defaults[id]&&!candidate.manual&&generation===S.generation)candidate.materialId=id;
        break;
      }
    }catch{}finally{
      candidate.pending=false;
      if(candidate===preview&&!active())render();
    }
  }
  function render(){
    if(!mounted||S.result!=='cost')return;
    if(generation!==S.generation||!preview){
      generation=S.generation;
      preview={id:uid()};
    }
    if(!active()&&S.image&&!preview.started&&!preview.manual){preview.pending=true;preview.started=true;void detect(preview);}
    const r=current(),whole=!active();
    $('#quote-category').value=r.materialId||'';
    $('#quote-category').disabled=!whole;
    $('#quote-whole').hidden=!whole||!S.image;
    $('#quote-whole').disabled=!r.materialId;
    $('#quote-keyword').value=query(r).keyword;
    $('#quote-keyword').disabled=!r.materialId;
    $('#quote-submit').disabled=!r.materialId;
    renderBaiduCompare();
    if(!r.materialId){
      draw(null,r.id);
      $('#quote-status').textContent=r.pending?'正在识别整图材料，也可以手动选择类别…':'请选择材料类别查价，或框选图片中的材料。';
      return;
    }
    void search();
  }
  function init(){
    const panel=node('section','online-quotes');
    panel.innerHTML='<div class="online-heading"><h3>材料候选与公开参考价</h3></div><form id="quote-search"><label>材料类别（待确认） <select id="quote-category"><option value="">选择类别</option></select></label><div><input id="quote-keyword" aria-label="查价材料名称" maxlength="60"><button id="quote-submit" class="button outline">查询报价</button></div></form><p id="quote-status" role="status"></p><button id="quote-whole" class="button outline">将整图作为一个区域估算</button><div id="quote-results" class="online-results"></div><div id="quote-source-links"></div>';
    $('#cost-workspace').before(panel);
    for(const m of S.meta.materials)$('#quote-category').add(new Option(m.name,m.id));
    $('#quote-category').onchange=e=>{preview.manual=true;preview.pending=false;preview.materialId=e.target.value;render();};
    $('#quote-search').onsubmit=e=>{e.preventDefault();void search(true);};
    $('#quote-whole').onclick=()=>{
      if(active()||!preview.materialId||!S.image)return;
      if(S.regions.length>=16)return toast('最多保留 16 个区域');
      const r={id:uid(),name:'整图 · '+defaults[preview.materialId],image:crop({x:0,y:0,w:1,h:1}),box:{x:0,y:0,w:1,h:1},materialId:preview.materialId,confirmed:false,note:'整图材料候选，待确认。'};
      keywords.set(regionKey(r),$('#quote-keyword').value.trim()||defaultKeyword(r));
      if(baiduQuotes.get('__whole__')?.generation===S.generation)baiduQuotes.set(r.id,baiduQuotes.get('__whole__'));
      S.regions.push(r);selectRegion(r.id);
    };
    const baiduSection=node('section','online-quotes');baiduSection.id='baidu-compare-section';
    baiduSection.innerHTML='<div class="online-heading"><div><span class="eyebrow">VISUAL SEARCH PRICE COMPARISON</span><h3>百度以图搜图 · 同款商品实时比价</h3></div><span class="online-source-label">自动采集 · 面积联动算总价</span></div><div id="baidu-compare-box"></div>';
    $('#cost-form').before(baiduSection);mounted=true;
    render();
  }
  function setKeyword(value){
    const r=active();if(!r)return;
    keywords.set(regionKey(r),value.trim().slice(0,60)||defaultKeyword(r));
    $('#quote-keyword').value=query(r).keyword;
    draw(null,r.id);
  }
  function setBaiduProducts(rid,items,pageUrl){
    if(!Array.isArray(items)||!items.length)return;
    const record={items,pageUrl,updatedAt:Date.now(),generation:S.generation};
    if(rid)baiduQuotes.set(rid,record);
    
    if(mounted&&S.result==='cost')renderBaiduCompare();
  }
  globalThis.MaterialQuoteUI={init,render,setKeyword,setBaiduProducts};
})();
