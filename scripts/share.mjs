import {createShareServer} from '../lib/share-site.mjs';
const arg=(name,fallback)=>process.argv.find(value=>value.startsWith('--'+name+'='))?.split('=').slice(1).join('=')??fallback;
const port=Number(arg('port','4180')),host=arg('host','0.0.0.0'),upstream=arg('upstream','http://127.0.0.1:4177'),basePath=arg('base-path','/s/material-atlas');
const server=createShareServer({upstream,basePath});
server.requestTimeout=330000;
server.listen(port,host,()=>console.log(JSON.stringify({message:'材境分享入口已就绪',host,local:'http://127.0.0.1:'+port+basePath+'/',note:'局域网访客可以访问分享入口；管理员配置仍在主机本地。'})));
