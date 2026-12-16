export function externalSearchLink(provider, value) {
  const hosts={zcool:/(^|\.)zcool\.com\.cn$/i,pinterest:/(^|\.)pinterest\.(com|com\.au|co\.uk|ca|de|fr|jp)$/i,huaban:/(^|\.)huaban\.com$/,baidu:/(^|\.)baidu\.com$/,google:/(^|\.)google\.(com|com\.au|co\.uk|co\.jp|com\.hk|com\.tw|com\.sg|de|fr|ca)$/i};
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!hosts[provider]?.test(u.hostname)?u.href:null;}catch{return null;}
}
