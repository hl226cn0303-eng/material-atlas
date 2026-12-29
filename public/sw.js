const root=new URL(self.registration.scope);
const prefix='material-team-'+root.pathname+'-';
const version=prefix+'20261229-preview-fix1';
const files=new Set(['atlas.js','atlas.css','native.js','studio.css','studio.js','pwa.js','cost.css','cost-engine.js','cost-ui.js','quote-ui.js','edit.css','edit-ui.js','chrome.js','chrome-ui.js','runtime-health.js','share-runtime.js','icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png','favicon.png','demo-room.jpg','manifest.json']);
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==version)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(()=>new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>魔镜 · AI方案比选与协同平台 · 团队版</title><body style="background:#f4f3f1;padding:12vh 8vw;font:17px/1.8 sans-serif;color:#1d2d27"><h1>魔镜</h1><p>暂时连不上团队服务。请检查网络，联网后重新打开。</p><a href="./" style="color:#145b45">重新连接 ↗</a></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
    return;
  }
  if(!files.has(url.pathname.slice(root.pathname.length)))return;
  event.respondWith((async()=>{
    let result;
    try{result=await fetch(req);}catch{const cached=await caches.match(req,{cacheName:version});return cached||Response.error();}
    if(result.status>=500){const cached=await caches.match(req,{cacheName:version});if(cached)return cached;}
    if(result.status===200&&!result.redirected&&!/html/i.test(result.headers.get('Content-Type')||'')){
      try{await (await caches.open(version)).put(req,result.clone());}catch{}
    }
    return result;
  })());
});
