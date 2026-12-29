import './native.js';
const native=globalThis.MaterialNative;
export const providers=[
  {id:'pinterest',name:'Pinterest',home:'https://www.pinterest.com/'},
  {id:'huaban',name:'花瓣',home:'https://huaban.com/'},
  {id:'baidu',name:'百度识图',home:'https://graph.baidu.com/pcpage/index?tpl=pc'},
  {id:'google',name:'Google Lens',home:'https://www.google.com/imghp?hl=zh-CN'}
];
const PRIVATE_LAN_HOST=/^(?:localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
const GOOGLE_HOST=/(^|\.)google\.(com|com\.au|co\.uk|co\.jp|com\.hk|com\.tw|com\.sg|de|fr|ca)$/i;
const PINTEREST_HOST=native.pinterest;
const TEAM_HOST=/^(?:material-team--hl226-desktop-r4450nf\.uua2a\.ai|106-55-7-68\.sslip\.io)$/i;
export function studioURL(value){try{const u=new URL(value);if(u.username||u.password)return false;if(u.protocol==='https:'&&TEAM_HOST.test(u.hostname))return u.pathname==='/';return u.protocol==='http:'&&PRIVATE_LAN_HOST.test(u.hostname)&&(u.port==='4177'||u.port==='4191'||['4277','4280'].includes(u.port)&&['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname==='/'||u.port==='4180'&&u.pathname.startsWith('/s/material-atlas/'));}catch{return false;}}
export function providerPage(id,value){try{const u=new URL(value),host={zcool:/(^|\.)zcool\.com\.cn$/,pinterest:PINTEREST_HOST,huaban:/(^|\.)huaban\.com$/,baidu:/(^|\.)baidu\.com$/,google:GOOGLE_HOST}[id];return u.protocol==='https:'&&!u.username&&!u.password&&!!host?.test(u.hostname);}catch{return false;}}
export function imageResult(id,value){try{const u=new URL(value);if(!providerPage(id,value))return false;
  if(id==='baidu')return u.hostname==='graph.baidu.com'&&u.pathname==='/s';
  if(id==='google')return u.pathname==='/search'&&(['vsrid','lns_surface'].some(k=>u.searchParams.has(k))||u.searchParams.get('udm')==='26'||(u.searchParams.get('tbs')||'').startsWith('sbi:'));
  if(id==='zcool')return u.pathname==='/search/image'&&!!u.searchParams.get('album');
  if(native.only(id))return native.result(id,value);
}catch{}return false;}
export function publicThumbnail(value){try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password)return false;
  return /^(?:(?:mms\d+|t\d+|img\d+|gimg\d+|f\d+|pics\d+|imgsa|timgsa|imgsrc)\.baidu\.com|img\d*\.bdstatic\.com|himg\.bdimg\.com|(?:img|imgoss)\.zcool\.cn|(?:gd-)?hbimg(?:-edge)?\.huaban\.com|(?:gd-)?hbimg\d*\.huabanimg\.com|(?:i|s)\.pinimg\.com|encrypted-tbn\d+\.gstatic\.com|lh\d+\.googleusercontent\.com)$/.test(u.hostname);
}catch{return false;}}
export function resultState(p,signals){
  if(signals.blocked)return {state:'blocked',message:'平台要求本人验证。在 Chrome 原网页完成后，点击“验证完成，继续搜图”。'};
  if(signals.login)return {state:'login_required',message:'这个 Chrome 配置中的账号尚未登录或会话已过期。请在原网页登录后继续。'};
  if(native.only(p.id)&&p.mode==='keyword')return {state:'needs_upload',message:'请重新上传当前图片。'};
  if(p.mode==='keyword')return {state:'keyword',message:'关键词补充结果；没有使用局部图片。'};
  const hasResults=native.only(p.id)?signals.items?.some(item=>native.card(p.id,item)):p.id==='zcool'?(signals.items||[]).some(item=>{try{const u=new URL(item.url);return u.protocol==='https:'&&/(^|\.)zcool\.com\.cn$/.test(u.hostname)&&/^\/(?:work|community)\//.test(u.pathname);}catch{return false;}}):!!signals.items?.length;
  if(p.submitted&&imageResult(p.id,signals.url)&&hasResults)return {state:'ready',message:'已确认相似图结果 · 使用当前 Chrome 的会话。'};
  return {state:p.submitted?'unconfirmed':'needs_upload',message:p.submitted?'文件已选择，尚未确认相似图结果。请打开原网页检查。':'尚未提交选区图片。可在原网页检查上传入口，然后重试。'};
}
