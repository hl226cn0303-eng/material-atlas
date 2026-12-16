(()=>{
  function pinURL(value,depth=0){
    if(typeof value!=='string'||value.length>5000||depth>2)return null;
    try{
      const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return null;
      if(/(^|\.)pinterest\.com$/.test(u.hostname)){
        const id=u.pathname.match(/^\/pin\/(\d{6,25})(?:\/|$)/)?.[1];
        return id?'https://www.pinterest.com/pin/'+id+'/':null;
      }
      if(/(^|\.)google\.com$/.test(u.hostname)&&['/imgres','/url','/search'].includes(u.pathname)){
        for(const key of ['imgrefurl','url','q']){const result=pinURL(u.searchParams.get(key),depth+1);if(result)return result;}
      }
    }catch{}
    return null;
  }
  function references(panes){
    const google=panes.find(p=>p.id==='google');
    if(!google||google.state!=='ready'||!google.resultConfirmed||!google.imageSubmitted||google.mode==='keyword')return [];
    const items=[],seen=new Set();
    for(const [index,item]of(google.items||[]).entries()){
      const url=pinURL(item.url);if(!url||seen.has(url))continue;seen.add(url);
      items.push({...item,id:'pinterest-lens-'+index,provider:'pinterest',url,sourceProvider:'google',sourceIndex:index});
    }
    return items;
  }
  function panesWithReferences(panes){
    const pinterest=panes.find(p=>p.id==='pinterest');
    if(!pinterest||pinterest.state!=='needs_upload'||!['entry_missing','input_missing'].includes(pinterest.diagnostic?.stage))return panes;
    const items=references(panes);
    const google=panes.find(p=>p.id==='google');
    const waiting=!google||['idle','queued','opening','searching'].includes(google.state);
    return panes.map(p=>p.id!=='pinterest'?p:items.length?{
      ...p,state:'reference_ready',route:'pinterest_lens',items,hasFrame:false,frame:null,imageSubmitted:false,uploadAttempted:false,resultConfirmed:true,
      message:'已从同一局部的 Google Lens 相似图中找到 '+items.length+' 个 Pinterest 原站案例。',
      diagnostic:{...p.diagnostic,stage:'references_confirmed',candidates:items.length}
    }:{...p,message:p.message+(waiting?' 正在等待同一局部的 Google Lens 搜图结果，再核对 Pinterest 来源。':' 当前局部的 Google Lens 结果中暂未发现可确认的 Pinterest 原站案例。')});
  }
  function itemSource(p,index){
    const item=p.items?.[index];
    return p.route==='pinterest_lens'&&item?.sourceProvider==='google'&&Number.isInteger(item.sourceIndex)?{provider:'google',index:item.sourceIndex}:{provider:p.id,index};
  }
  globalThis.MaterialPinterest={pinURL,references,panesWithReferences,itemSource};
})();
