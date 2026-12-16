export const MATERIALS = [
  {id:'travertine',name:'洞石 / 石灰石',en:'travertine limestone',label:'travertine limestone stone surface',color:'#c7b59a',note:'观察孔洞、层理和暖灰底色；需用样板确认天然石或仿石。'},
  {id:'marble',name:'大理石纹理',en:'marble stone',label:'veined marble stone surface',color:'#d4d0c8',note:'关注纹理走向、拼接方式和表面光泽；图像不能确认石种。'},
  {id:'wood',name:'木饰面 / 木材',en:'oak wood veneer',label:'natural wooden oak wall or furniture surface',color:'#ac835b',note:'关注木色、纹路尺度与拼接方向；需确认木皮、实木或饰面板。'},
  {id:'plaster',name:'艺术涂料 / 灰泥',en:'limewash plaster',label:'limewash plaster textured wall surface',color:'#c9c1b2',note:'关注云纹、颗粒和侧光效果；需确认涂层体系。'},
  {id:'concrete',name:'清水混凝土 / 微水泥',en:'concrete microcement',label:'gray concrete or microcement surface',color:'#a5a29a',note:'关注整体连续性、分缝与粗糙度；照片不能区分混凝土与仿制涂层。'},
  {id:'tile',name:'陶瓷砖 / 马赛克',en:'ceramic tile',label:'ceramic tiles mosaic surface',color:'#9daca0',note:'关注规格、釉面、铺贴方向和勾缝颜色。'},
  {id:'metal',name:'金属饰面',en:'brushed metal stainless steel',label:'brushed stainless steel metal surface',color:'#9ca3a0',note:'关注拉丝、反射、折边和接缝；金属种类需另行确认。'},
  {id:'brass',name:'黄铜色金属',en:'brushed brass bronze',label:'gold brass bronze metal surface',color:'#b69a5d',note:'颜色可能来自电镀、涂装或铜材；需确认耐久与维护要求。'},
  {id:'fabric',name:'织物 / 软包',en:'linen boucle fabric upholstery',label:'linen boucle textile upholstered fabric surface',color:'#b5a68f',note:'关注织法、颗粒、软硬和包覆边缘；需确认耐磨与清洁方式。'},
  {id:'glass',name:'玻璃 / 半透明材质',en:'fluted glass translucent',label:'transparent or fluted glass surface',color:'#b6c8c5',note:'关注透光、反射、纹理和边框；安全构造需独立确认。'},
  {id:'brick',name:'砖 / 陶土',en:'terracotta brick',label:'terracotta red brick surface',color:'#b07556',note:'关注砌筑尺度、色差、勾缝和吸水维护。'},
  {id:'leather',name:'皮革 / 仿皮',en:'leather upholstery',label:'brown leather upholstered furniture surface',color:'#8e6046',note:'关注皮纹、缝线与光泽；照片无法确认真皮。'}
];
export const STYLES=[{id:'warm',name:'温暖克制',en:'warm minimalist',label:'a warm minimalist interior design'},{id:'natural',name:'自然松弛',en:'natural organic',label:'a natural organic interior design'},{id:'quiet',name:'沉静精致',en:'quiet luxury',label:'a quiet luxury interior design'},{id:'industrial',name:'工业质感',en:'industrial',label:'an industrial concrete interior design'},{id:'color',name:'色彩表达',en:'colorful eclectic',label:'a colorful eclectic interior design'}];
export const SCENES=[{id:'living',name:'客厅',en:'living room',label:'a photograph of an interior living room'},{id:'lobby',name:'接待 / 大堂',en:'lobby reception',label:'a photograph of an interior lobby reception'},{id:'bath',name:'卫浴',en:'bathroom',label:'a photograph of an interior bathroom'},{id:'kitchen',name:'厨房',en:'kitchen',label:'a photograph of an interior kitchen'},{id:'cafe',name:'餐饮 / 咖啡',en:'cafe restaurant',label:'a photograph of a cafe or restaurant interior'},{id:'bed',name:'卧室',en:'bedroom',label:'a photograph of an interior bedroom'},{id:'office',name:'办公',en:'office',label:'a photograph of an office interior'},{id:'exterior',name:'建筑外观',en:'architecture facade',label:'a photograph of a building exterior architecture facade'},{id:'swatch',name:'材料样板',en:'material texture',label:'a photograph of a material texture sample closeup'},{id:'other',name:'其他 / 非空间',en:'design reference',label:'a diagram screenshot text graphic or unrelated object'}];
export function pinterestUrl(query){return 'https://www.pinterest.com/search/pins/?q='+encodeURIComponent(query);}
export function normalizePin(input){
  let u;try{u=new URL(input);}catch{throw new Error('请输入完整的 Pinterest Pin 链接。');}
  if(u.protocol!=='https:'||!/(^|\.)pinterest\.(com|co\.uk|ca|jp|de|fr|es|it|com\.au|co\.kr)$/.test(u.hostname)||u.username||u.password)throw new Error('仅支持 Pinterest 的公开 Pin 链接。短链接请先在浏览器打开。');
  const match=u.pathname.match(/^\/pin\/(\d{6,25})\/?$/);if(!match)throw new Error('请复制单张图片的 /pin/数字/ 链接，而非搜索页或画板。');
  return 'https://www.pinterest.com/pin/'+match[1]+'/';
}
export function pinImageUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='i.pinimg.com'&&!u.username&&!u.password&&/\.(jpg|jpeg|png|webp)(?:$|\?)/i.test(u.pathname)?u.href:null;}catch{return null;}}
export function unescapeHtml(s=''){return s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');}
export function meta(html,key){for(const tag of html.matchAll(/<meta\b[^>]*>/gi)){const attrs={};for(const m of tag[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs))attrs[m[1].toLowerCase()]=unescapeHtml(m[3]);if((attrs.property||attrs.name)===key)return attrs.content||'';}return '';}
export function parsePin(html,url){const image=pinImageUrl(meta(html,'og:image'));const title=meta(html,'og:title').slice(0,250);if(!image||!title||/page not found|找不到|not available/i.test(title))throw new Error('Pinterest 没有提供这张 Pin 的公开预览。可在 Pinterest 打开，再手动导入案例图片。');return {url,image,title,description:meta(html,'og:description').slice(0,1200)};}
export function validDataImage(value){return typeof value==='string'&&value.length<12_000_000&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(value);}
export function normalizeSource(value){if(!value)return null;let u;try{u=new URL(value);}catch{throw new Error('请输入完整的案例来源网址。');}if(u.protocol!=='https:'||u.username||u.password||u.href.length>4000||!/(^|\.)(pinterest\.(com|com\.au|co\.uk|ca|jp|de|fr|es|it|co\.kr)|zcool\.com\.cn|huaban\.com|baidu\.com|google\.(com|com\.au))$/.test(u.hostname))throw new Error('案例来源仅支持 站酷、花瓣、百度或 Google（兼容已有 Pinterest 案例） 的 HTTPS 页面。');return u.href;}
// Stored as an attribution link only; the server never fetches this address.
export function normalizeReference(value){if(!value)return null;let u;try{u=new URL(value);}catch{throw new Error('案例原站链接无效。');}if(u.protocol!=='https:'||u.username||u.password||u.href.length>4000||!/[a-z]$/i.test(u.hostname)||!u.hostname.includes('.')||/(^|\.)(localhost|local|internal)$/.test(u.hostname))throw new Error('案例原站需要公开的 HTTPS 网址。');return u.href;}
export function cosine(a,b){if(!a?.length||a.length!==b?.length)return null;let dot=0,aa=0,bb=0;for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}return aa&&bb?Math.max(-1,Math.min(1,dot/Math.sqrt(aa*bb))):null;}
export function rankCase(item,{embedding,color,materialId,query=''}){
  const visual=cosine(embedding,item.embedding);const palette=color&&item.color?Math.max(0,1-Math.sqrt(color.reduce((s,v,i)=>s+(v-item.color[i])**2,0))/(255*Math.sqrt(3))):null;
  const tags=new Set((item.materials||[]).map(x=>typeof x==='string'?x:x.id));const material=materialId?(tags.has(materialId)?1:0):null;
  const words=query.toLowerCase().split(/\s+/).filter(Boolean);const text=(item.title+' '+(item.description||'')+' '+[...tags].join(' ')).toLowerCase();const semantic=words.length?words.filter(x=>text.includes(x)).length/words.length:null;
  const dims=[{key:'visual',name:'图像相似',value:visual,weight:0.55},{key:'palette',name:'平均色接近',value:palette,weight:0.15},{key:'material',name:'材料标签一致',value:material,weight:0.25},{key:'semantic',name:'文字匹配',value:semantic,weight:0.05}];
  const known=dims.filter(x=>x.value!==null);const sum=known.reduce((s,x)=>s+x.weight,0);return {score:sum?Math.round(100*known.reduce((s,x)=>s+x.weight*x.value,0)/sum):null,dimensions:dims.map(({key,name,value})=>({key,name,value:value===null?null:Math.round(value*100)})),scope:'参考图相关性，不代表材料鉴定或空间可行性'};
}
