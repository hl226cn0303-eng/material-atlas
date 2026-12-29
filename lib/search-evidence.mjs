import '../chrome-extension/native.js';
export const nativeCard=globalThis.MaterialNative.card;
// Selecting a file alone does not prove that a platform returned image-search results.
export const GOOGLE_HOST_PATTERN=/(^|\.)google\.(com|com\.au|co\.uk|co\.jp|com\.hk|com\.tw|com\.sg|de|fr|ca)$/i;
export const PINTEREST_HOST_PATTERN=globalThis.MaterialNative.pinterest;
export function isSearchQueryPreview(provider,value){
  try{
    const u=new URL(value);
    return provider==='baidu'&&/^shitu-query[^.]*\./i.test(u.hostname)
      ||provider==='google'&&u.hostname==='lens.usercontent.google.com'&&u.pathname==='/image';
  }catch{return false;}
}

export function imageResultLocation(provider,value){
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password)return false;
    if(provider==='baidu')return u.hostname==='graph.baidu.com'&&u.pathname==='/s';
    if(provider==='google')return GOOGLE_HOST_PATTERN.test(u.hostname)&&u.pathname==='/search'&&(['vsrid','lns_surface'].some(k=>u.searchParams.has(k))||u.searchParams.get('udm')==='26'||(u.searchParams.get('tbs')||'').startsWith('sbi:'));
    if(globalThis.MaterialNative.only(provider))return globalThis.MaterialNative.result(provider,value);
    if(provider==='zcool')return /(^|\.)zcool\.com\.cn$/.test(u.hostname)&&u.pathname==='/search/image'&&!!u.searchParams.get('album');

  }catch{}
  return false;
}
