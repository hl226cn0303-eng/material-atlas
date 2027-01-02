import {createSessionToken,hashPassword,normalizeEmail,readBearerToken,sessionCookie,verifyPassword} from './saas-auth.mjs';

function publicUser(user){
  if(!user)return null;
  return {id:user.id,email:user.email,displayName:user.display_name,status:user.status,region:user.region,emailVerifiedAt:user.email_verified_at||null};
}

function publicWorkspace(workspace){
  if(!workspace)return null;
  return {id:workspace.id,ownerUserId:workspace.owner_user_id,name:workspace.name,slug:workspace.slug,kind:workspace.kind,region:workspace.region,status:workspace.status,role:workspace.role||'owner'};
}

export function createSaasAuthService({db,now=()=>Date.now()}={}){
  if(!db)throw new Error('SaaS 数据库未配置。');
  return {
    async register({email,password,displayName='',region='global',userAgent='',ip=''}){
      const normalized=normalizeEmail(email);
      if(!['cn','global'].includes(region))throw Object.assign(new Error('区域参数无效。'),{statusCode:400,code:'INVALID_REGION'});
      const passwordHash=await hashPassword(password);
      let created;
      try{created=await db.registerPersonalUser({email:normalized,passwordHash,displayName,region});}
      catch(error){if(error.code==='23505')throw Object.assign(new Error('该邮箱已注册。'),{statusCode:409,code:'EMAIL_EXISTS'});throw error;}
      const sessionToken=createSessionToken();
      const session=await db.createSession({userId:created.user.id,activeWorkspaceId:created.workspace.id,tokenHash:sessionToken.tokenHash,userAgent,ipHash:db.hashIp(ip)});
      return {user:publicUser(created.user),workspace:publicWorkspace(created.workspace),session,token:sessionToken.token};
    },
    async login({email,password,userAgent='',ip=''}){
      const user=await db.findUserByEmail(email);
      if(!user||!(await verifyPassword(password,user.password_hash))||['suspended','deleted'].includes(user.status))throw Object.assign(new Error('邮箱或密码错误。'),{statusCode:401,code:'INVALID_CREDENTIALS'});
      const workspaces=await db.listWorkspaces(user.id);
      const workspace=workspaces[0];
      if(!workspace)throw Object.assign(new Error('账号没有可用工作空间。'),{statusCode:403,code:'NO_WORKSPACE'});
      const sessionToken=createSessionToken();
      const session=await db.createSession({userId:user.id,activeWorkspaceId:workspace.id,tokenHash:sessionToken.tokenHash,userAgent,ipHash:db.hashIp(ip)});
      return {user:publicUser(user),workspace:publicWorkspace(workspace),session,token:sessionToken.token};
    },
    async authenticate(req){
      const token=readBearerToken(req);
      if(!token)throw Object.assign(new Error('需要登录。'),{statusCode:401,code:'AUTH_REQUIRED'});
      const session=await db.getSessionByToken(token);
      if(!session)throw Object.assign(new Error('登录状态已过期或已撤销。'),{statusCode:401,code:'SESSION_INVALID'});
      await db.touchSession(session.id,session.user_id);
      return {session,user:{id:session.user_id,email:session.email,display_name:session.display_name,status:session.status,region:session.region},token};
    },
    async logout(req){
      const token=readBearerToken(req);
      if(token){const session=await db.getSessionByToken(token);if(session)await db.revokeSession(session.id,session.user_id);}
    },
    async listWorkspaces(req){const auth=await this.authenticate(req);return {auth,items:(await db.listWorkspaces(auth.user.id)).map(publicWorkspace)};},
    async switchWorkspace(req,workspaceId){const auth=await this.authenticate(req);const membership=await db.setActiveWorkspace(auth.session.id,auth.user.id,workspaceId);return {auth,workspace:publicWorkspace(membership)};}
  };
}
