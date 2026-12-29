// Classify access barriers without reading input values or authentication data.
export function searchBarrier({provider,url,text='',passwordVisible=false,loginPopup=false,httpStatus=200}={}){
  let pathname='';try{pathname=new URL(url).pathname;}catch{}
  const name={google:'Google Lens',huaban:'花瓣',pinterest:'Pinterest',baidu:'百度识图'}[provider]||'此平台';
  if(pathname.startsWith('/sorry/')||/405：异常访问|访问被阻止|请求有异常行为|异常流量|正在验证连接安全性|验证完成后，您将被重定向|人机身份验证|Access Denied|verify you are human|unusual traffic|验证码|安全验证|完成验证|机器人验证/i.test(text)||[403,405,429].includes(httpStatus)){
    return {state:'blocked',message:name+'限制了后台访问'+(httpStatus>=400?'（HTTP '+httpStatus+'）':'')+'。请在自己的浏览器原站完成验证，再返回材境点击“继续搜图”。'};
  }
  if(loginPopup||passwordVisible||/^(?:\/login|\/signin)(?:\/|$)/.test(pathname)||/登录后(?:即可|可)?(?:使用|上传)|Log in to (?:see|continue)|登录或注册/.test(text)){
    return {state:'login_required',message:name+'要求登录。请打开原站窗口自行登录，完成后返回材境点击“继续搜图”。'};
  }
  return null;
}

export function searchLoginPopup(provider,value){
  try{
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return false;
    if(provider==='huaban'&&u.hostname==='auth.gaoding.com'&&/^\/login(?:\/|$)/.test(u.pathname))return true;
    const hosts={huaban:/(^|\.)huaban\.com$/,pinterest:/(^|\.)pinterest\.(com|com\.au|co\.uk|ca|de|fr|jp)$/,google:/(^|\.)google\.com$/,baidu:/(^|\.)baidu\.com$/};
    return !!hosts[provider]?.test(u.hostname)&&/^\/(login|signin)(\/|$)/.test(u.pathname);
  }catch{return false;}
}
