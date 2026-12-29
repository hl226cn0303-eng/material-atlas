// Shared by the dashboard, its service and the Chrome extension.
(()=>{
  const only=id=>id==='pinterest'||id==='huaban';
  const pinterest=/(^|\.)pinterest\.(com|com\.au|co\.uk|ca|de|fr|jp|es|it|co\.kr|nl|pt|at|ch|se|ie|nz|ph|cl|com\.mx|co\.in|com\.br)$/i;
  const secure=u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.port;
  function result(id,value){
    try{
      const u=new URL(value);
      if(!secure(u)||u.searchParams.has('q')||u.searchParams.has('query'))return false;
      if(id==='pinterest')return pinterest.test(u.hostname)&&/^\/(?:lens-search|visual-search)\/?$/i.test(u.pathname);
      if(id==='huaban')return /(^|\.)huaban\.com$/.test(u.hostname)&&
        ((/^\/similar\/?$/.test(u.pathname)&&!!u.searchParams.get('bucket')&&!!u.searchParams.get('key'))||/^\/search\/image\/?$/.test(u.pathname));
    }catch{}
    return false;
  }
  function card(id,item){
    try{
      const link=new URL(item.url),img=new URL(item.image);
      if(!secure(link)||!secure(img))return false;
      if(id==='pinterest')return pinterest.test(link.hostname)&&/^\/pin\/\d+\/?$/.test(link.pathname)&&img.hostname==='i.pinimg.com';
      if(id==='huaban')return /(^|\.)huaban\.com$/.test(link.hostname)&&/^\/pins\/\d+\/?$/.test(link.pathname)&&/^(?:gd-)?hbimg(?:-edge\.huaban|\.huaban|\d*\.huabanimg)\.com$/.test(img.hostname);
    }catch{}
    return false;
  }
  globalThis.MaterialNative=Object.freeze({only,result,card,pinterest});
})();
