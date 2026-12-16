import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createShareServer,shareBase} from '../lib/share-site.mjs';

test('sharing paths and upstreams are restricted to the local website',()=>{
  assert.equal(shareBase('/s/material-atlas/'),'/s/material-atlas');
  for(const value of ['//example.com','/s/../../x','/s/A<script>'])assert.throws(()=>shareBase(value));
  assert.throws(()=>createShareServer({upstream:'https://example.com'}));
});

test('sharing keeps owner actions local and supports prefixed assets, task recovery and board writes',async()=>{
  const requests=[];
  const backend=http.createServer(async(req,res)=>{
    requests.push(req.url);res.setHeader('Content-Type','application/json');
    if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<html><head><script defer src="/studio.js"></script></head><body><a href="/">Home</a></body></html>');}
    if(req.url==='/api/image-edits/status')return res.end(JSON.stringify({available:true,canConfigure:true}));
    if(req.url==='/api/status')return res.end(JSON.stringify({addresses:['http://192.168.1.2:4177'],extensionPath:'private/local/extension'}));
    if(req.url==='/api/image-edits/task')return res.end(JSON.stringify({id:'task',taskPath:'private-folder/task.json',inputs:{target:{path:'private-folder/target.jpg',file:'target.jpg'}},resultUrl:'/api/image-edits/task/result.jpg'}));
    let body='';for await(const chunk of req)body+=chunk;
    res.end(JSON.stringify({url:req.url,origin:req.headers.origin,body}));
  });
  backend.listen(0,'127.0.0.1');await once(backend,'listening');
  const upstream='http://127.0.0.1:'+backend.address().port;
  const gateway=createShareServer({upstream,basePath:'/s/material-atlas'});gateway.listen(0,'127.0.0.1');await once(gateway,'listening');
  const host='http://127.0.0.1:'+gateway.address().port,site=host+'/s/material-atlas';
  try{
    const html=await (await fetch(site+'/')).text();assert.match(html,/src="\/s\/material-atlas\/studio.js/);assert.match(html,/share-runtime.js/);
    assert.equal((await fetch(site+'/share-runtime.js')).status,200);
    for(const route of ['/api/image-edits/configure','/api/chrome/open','/api/search/runs/abc/baidu/connect','/api/chrome/relay/register','/api/chrome/relay/reply'])assert.equal((await fetch(site+route,{method:'POST'})).status,403);
    assert.equal((await fetch(site+'/api/chrome/relay/status')).status,200);
    assert.equal((await fetch(site+'/api/chrome/relay/call',{method:'POST',headers:{Origin:host,'Content-Type':'application/json'},body:'{}'})).status,200);
    assert.equal((await fetch(site+'/api/chrome/relay/call',{method:'POST',headers:{Origin:'https://unrelated.example'},body:'{}'})).status,403);
    assert.equal(requests.some(route=>/\/relay\/(register|reply|take)$/.test(route)),false);
    assert.equal(requests.some(route=>route.endsWith('/configure')),false);
    assert.equal((await (await fetch(site+'/api/image-edits/status')).json()).canConfigure,false);
    const status=await (await fetch(site+'/api/status')).json();assert.deepEqual(status.addresses,[]);assert.equal(status.shared,true);assert.equal(status.extensionPath,undefined);
    const task=await (await fetch(site+'/api/image-edits/task')).json();assert.equal(task.taskPath,undefined);assert.equal(task.inputs.target.path,undefined);assert.equal(task.inputs.target.file,'target.jpg');
    const saved=await fetch(site+'/api/boards',{method:'POST',headers:{Origin:host,'Content-Type':'application/json'},body:'{"title":"shared board"}'});
    assert.equal(saved.status,200);assert.equal((await saved.json()).origin,upstream);
    assert.equal((await fetch(site+'/api/boards',{method:'POST',headers:{Origin:'https://unrelated.example'},body:'{}'})).status,403);
    const forwarded=await fetch(site+'/api/boards',{method:'POST',headers:{Origin:'https://invited.example','X-Forwarded-Host':'invited.example','Content-Type':'application/json'},body:'{}'});assert.equal(forwarded.status,200);
  }finally{await Promise.all([new Promise(resolve=>gateway.close(resolve)),new Promise(resolve=>backend.close(resolve))]);}
});
