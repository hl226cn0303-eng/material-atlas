import test from 'node:test';
import assert from 'node:assert/strict';
import {chromeLaunchURL,findChromeExecutable} from '../lib/chrome-launch.mjs';
const req={socket:{remoteAddress:'127.0.0.1'},headers:{origin:'http://localhost:4177',host:'localhost:4177'}};
test('search locates per-user Chrome and never silently falls back to Edge',async()=>{
  const checked=[];
  const executable=await findChromeExecutable({platform:'win32',home:'C:/Users/test',exists:async file=>{checked.push(file);if(!file.replaceAll('\\','/').includes('/Users/test/'))throw Error('missing');}});
  assert.match(executable.replaceAll('\\','/'),/Users\/test\/AppData\/Local\/Google\/Chrome\/Application\/chrome\.exe$/);
  assert.equal(checked.some(file=>/Edge|msedge/i.test(file)),false);
  await assert.rejects(findChromeExecutable({platform:'win32',exists:async()=>{throw Error('missing');}}),/未找到 Chrome/);
});
test('Chrome handoff only opens a fixed local website and validated board from same-origin loopback requests',()=>{
  const id='9eedc47f-a757-4040-9d8a-3284ea42e198';
  assert.equal(chromeLaunchURL(req,{board:id}),'http://localhost:4177/?board='+id);
  assert.equal(chromeLaunchURL(req,{url:'https://evil.test/'}),'http://localhost:4177/');
  for(const board of ['../private','--profile-directory=Other','https://evil.test/'])assert.throws(()=>chromeLaunchURL(req,{board}));
  for(const r of [{...req,socket:{remoteAddress:'192.168.3.22'}},{...req,headers:{...req.headers,origin:'https://evil.test'}},{...req,headers:{host:'localhost:4177'}},{...req,headers:{...req.headers,host:'evil.test'}}])assert.throws(()=>chromeLaunchURL(r,{}));
});
