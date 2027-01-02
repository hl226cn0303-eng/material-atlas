import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createSaasAuthService} from '../lib/saas-auth-service.mjs';
import {hashPassword,normalizeEmail,readBearerToken,sessionCookie,verifyPassword} from '../lib/saas-auth.mjs';
import {projectPermission,workspacePermission} from '../lib/saas-policy.mjs';
import {createRateLimiter} from '../lib/saas-rate-limit.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function fakeDb(){
  const users=new Map(),workspaces=new Map(),memberships=new Map(),sessions=new Map();
  let sequence=0;
  const id=prefix=>`${prefix}-${++sequence}`;
  return {
    hashIp(value){return `ip:${value}`;},
    async registerPersonalUser({email,passwordHash,displayName,region}){
      if(users.has(email))throw Object.assign(new Error('duplicate'),{code:'23505'});
      const user={id:id('user'),email,password_hash:passwordHash,display_name:displayName,status:'pending_email',region,email_verified_at:null};
      const workspace={id:id('workspace'),owner_user_id:user.id,name:`${displayName} 的工作空间`,slug:`${user.id}-personal`,kind:'personal',region,status:'active'};
      users.set(email,user);workspaces.set(workspace.id,workspace);memberships.set(`${workspace.id}:${user.id}`,{workspace_id:workspace.id,user_id:user.id,role:'owner',status:'active'});
      return {user,workspace};
    },
    async findUserByEmail(email){return users.get(email)||null;},
    async listWorkspaces(userId){return [...workspaces.values()].filter(w=>memberships.get(`${w.id}:${userId}`)?.status==='active').map(w=>({...w,...memberships.get(`${w.id}:${userId}`)}));},
    async createSession({userId,activeWorkspaceId,tokenHash}){const session={id:id('session'),user_id:userId,active_workspace_id:activeWorkspaceId,token_hash:tokenHash,expires_at:new Date(Date.now()+86400000),revoked_at:null};sessions.set(tokenHash,session);return session;},
    async getSessionByToken(token){const hash=(await import('node:crypto')).createHash('sha256').update(token).digest('hex');const session=[...sessions.values()].find(item=>item.token_hash===hash);if(!session||session.revoked_at||session.expires_at<=new Date())return null;const user=[...users.values()].find(item=>item.id===session.user_id);return {...session,email:user.email,display_name:user.display_name,status:user.status,region:user.region};},
    async touchSession(){},
    async revokeSession(idValue){const session=[...sessions.values()].find(item=>item.id===idValue);if(session)session.revoked_at=new Date();},
    async getWorkspaceMembership(userId,workspaceId){return memberships.get(`${workspaceId}:${userId}`)||null;},
    async setActiveWorkspace(sessionId,userId,workspaceId){const membership=await this.getWorkspaceMembership(userId,workspaceId);if(!membership)throw Object.assign(new Error('no access'),{statusCode:404,code:'WORKSPACE_NOT_FOUND'});const session=[...sessions.values()].find(item=>item.id===sessionId);session.active_workspace_id=workspaceId;return membership;},
    expireToken(token){const hash=createHash('sha256').update(token).digest('hex');const session=[...sessions.values()].find(item=>item.token_hash===hash);if(session)session.expires_at=new Date(Date.now()-1000);},
    revokeToken(token){const hash=createHash('sha256').update(token).digest('hex');const session=[...sessions.values()].find(item=>item.token_hash===hash);if(session)session.revoked_at=new Date();}
  };
}

test('passwords use scrypt hashes and reject wrong passwords',async()=>{
  const encoded=await hashPassword('correct horse battery staple');
  assert.match(encoded,/^scrypt\$/);
  assert.equal(await verifyPassword('correct horse battery staple',encoded),true);
  assert.equal(await verifyPassword('wrong password',encoded),false);
  assert.equal(encoded.includes('correct horse'),false);
});

test('authentication input errors are classified and malformed cookies are ignored',async()=>{
  assert.throws(()=>normalizeEmail('invalid'),error=>error.statusCode===400&&error.code==='INVALID_EMAIL');
  assert.equal(readBearerToken({headers:{cookie:'ma_session=%E0%A4%A'}}),'');
});

test('registration and login rate limiter rejects bursts and expires buckets',async()=>{
  let now=0;
  const limiter=createRateLimiter({now:()=>now,windowMs:1000,maxEntries:2});
  limiter.check('ip',2);
  limiter.check('ip',2);
  assert.throws(()=>limiter.check('ip',2),error=>error.statusCode===429&&error.code==='RATE_LIMITED'&&error.retryAfter===1);
  now=1000;
  limiter.check('ip',2);
});

test('session cookie uses HttpOnly and SameSite protections',()=>{
  const cookie=sessionCookie('a'.repeat(43),60,{secure:true});
  assert.match(cookie,/HttpOnly/);
  assert.match(cookie,/SameSite=Lax/);
  assert.match(cookie,/Secure/);
  assert.match(cookie,/Path=\//);
});

test('user A and user B receive separate personal workspaces',async()=>{
  const db=fakeDb(),auth=createSaasAuthService({db});
  const a=await auth.register({email:'a@example.com',password:'password-a',displayName:'A',region:'global'});
  const b=await auth.register({email:'b@example.com',password:'password-b',displayName:'B',region:'cn'});
  assert.notEqual(a.workspace.id,b.workspace.id);
  const aWorkspaces=await db.listWorkspaces(a.user.id);
  assert.deepEqual(aWorkspaces.map(item=>item.id),[a.workspace.id]);
  assert.deepEqual((await db.listWorkspaces(a.user.id)).map(item=>item.id).includes(b.workspace.id),false);
});

test('unauthenticated, expired and revoked sessions are rejected',async()=>{
  const db=fakeDb(),auth=createSaasAuthService({db});
  const result=await auth.register({email:'session@example.com',password:'password-a',displayName:'Session',region:'global'});
  await assert.rejects(()=>auth.authenticate({headers:{}}),error=>error.code==='AUTH_REQUIRED'&&error.statusCode===401);
  await auth.authenticate({headers:{cookie:`ma_session=${encodeURIComponent(result.token)}`}});
  db.expireToken(result.token);
  await assert.rejects(()=>auth.authenticate({headers:{cookie:`ma_session=${encodeURIComponent(result.token)}`}}),error=>error.code==='SESSION_INVALID'&&error.statusCode===401);
  const fresh=await auth.login({email:'session@example.com',password:'password-a'});
  db.revokeToken(fresh.token);
  await assert.rejects(()=>auth.authenticate({headers:{authorization:`Bearer ${fresh.token}`}}),error=>error.code==='SESSION_INVALID'&&error.statusCode===401);
});

test('workspace switching requires membership and ignores forged workspace ids',async()=>{
  const db=fakeDb(),auth=createSaasAuthService({db});
  const a=await auth.register({email:'owner@example.com',password:'password-a',displayName:'Owner',region:'global'});
  const b=await auth.register({email:'other@example.com',password:'password-b',displayName:'Other',region:'global'});
  const session={headers:{cookie:`ma_session=${encodeURIComponent(a.token)}`}};
  await assert.rejects(()=>auth.switchWorkspace(session,b.workspace.id),error=>error.code==='WORKSPACE_NOT_FOUND'&&error.statusCode===404);
  const listed=await auth.listWorkspaces(session);
  assert.deepEqual(listed.items.map(item=>item.id),[a.workspace.id]);
});

test('workspace and project roles keep their scopes',()=>{
  assert.equal(workspacePermission('owner','workspace.delete'),true);
  assert.equal(workspacePermission('admin','workspace.delete'),false);
  assert.equal(workspacePermission('editor','project.create'),true);
  assert.equal(workspacePermission('viewer','project.create'),false);
  assert.equal(projectPermission({workspaceRole:'viewer',projectRole:'guest'},'ai.create'),false);
  assert.equal(projectPermission({workspaceRole:'viewer',projectRole:'guest'},'project.read'),true);
  assert.equal(projectPermission({workspaceRole:'editor',projectRole:'editor'},'ai.create'),true);
});

test('RLS migration contains the same user and workspace boundary used by the application',async()=>{
  const sql=await readFile(path.join(root,'db','migrations','001_saas_foundation.sql'),'utf8');
  assert.match(sql,/ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/CREATE POLICY workspaces_member_read/);
  assert.match(sql,/app\.current_user_id\(\)/);
  assert.match(sql,/CREATE POLICY workspace_members_manager_write/);
  assert.match(sql,/CREATE OR REPLACE FUNCTION app\.register_personal_user/);
  assert.match(sql,/REVOKE ALL ON FUNCTION app\.register_personal_user\(citext, text, text, text\) FROM PUBLIC/);
  assert.match(sql,/active workspace membership required/);
});

test('migration CLI runs on Windows and reports missing configuration',async()=>{
  const child=spawn(process.execPath,['db/migrate.mjs'],{cwd:root,env:{...process.env,DATABASE_URL:''},stdio:['ignore','pipe','pipe']});
  let stderr='';
  child.stderr.on('data',chunk=>{stderr+=chunk.toString();});
  const exitCode=await new Promise(resolve=>child.once('exit',resolve));
  assert.equal(exitCode,1);
  assert.match(stderr,/DATABASE_URL/);
});

test('SaaS mode blocks unscoped legacy APIs when PostgreSQL is not configured',async()=>{
  const data=await mkdtemp(path.join(os.tmpdir(),'material-atlas-saas-mode-'));
  const port=4387+Math.floor(Math.random()*200);
  const child=spawn(process.execPath,['server.mjs','--port='+port,'--data='+data,'--image-auth=manual'],{cwd:root,env:{...process.env,MATERIAL_ATLAS_SAAS_MODE:'1',DATABASE_URL:''},stdio:'ignore'});
  const base='http://127.0.0.1:'+port;
  try{
    for(let i=0;i<50;i++){try{if((await fetch(base+'/api/health')).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));if(i===49)assert.fail('SaaS mode server did not start');}
    const protectedResponse=await fetch(base+'/v1/auth/me');
    assert.equal(protectedResponse.status,503);
    assert.equal((await protectedResponse.json()).code,'SAAS_NOT_CONFIGURED');
    const legacyResponse=await fetch(base+'/api/cases');
    assert.equal(legacyResponse.status,503);
    assert.equal((await legacyResponse.json()).code,'LEGACY_API_DISABLED');
  }finally{child.kill();await new Promise(resolve=>child.once('exit',resolve));await rm(data,{recursive:true,force:true});}
});
