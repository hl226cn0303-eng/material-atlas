import pg from 'pg';
import {createHash} from 'node:crypto';
import {hashToken,normalizeEmail,sessionExpiresIn} from './saas-auth.mjs';

export function createSaasDb({connectionString=process.env.DATABASE_URL,pool}={}){
  const clientPool=pool||new pg.Pool({connectionString,max:10,idleTimeoutMillis:30000});
  return {
    pool:clientPool,
    async close(){if(!pool)await clientPool.end();},
    async withTransaction(fn){
      const client=await clientPool.connect();
      try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}
      catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    },
    async withUserContext({userId='',workspaceId=''},fn){
      const client=await clientPool.connect();
      try{
        await client.query('BEGIN');
        // Keep identity variables transaction-local and run the protected query in the same transaction.
        await this.withContext(client,{userId,workspaceId});
        const result=await fn(client);
        await client.query('COMMIT');
        return result;
      }catch(error){
        await client.query('ROLLBACK');
        throw error;
      }finally{client.release();}
    },
    async withContext(client,{userId='',workspaceId=''}){
      await client.query('SELECT set_config($1,$2,true), set_config($3,$4,true)', ['app.user_id',userId||'','app.workspace_id',workspaceId||'']);
    },
    async registerPersonalUser({email,passwordHash,displayName='',region='global'}){
      const normalized=normalizeEmail(email);
      const result=await clientPool.query('SELECT app.register_personal_user($1,$2,$3,$4) AS value',[normalized,passwordHash,String(displayName).trim().slice(0,120),region]);
      return result.rows[0].value;
    },
    async findUserByEmail(email){const result=await clientPool.query('SELECT * FROM app.find_login_user($1)',[normalizeEmail(email)]);return result.rows[0]||null;},
    async getUserById(id){const result=await clientPool.query('SELECT * FROM app.find_user($1)',[id]);return result.rows[0]||null;},
    async createSession({userId,activeWorkspaceId,tokenHash,userAgent='',ipHash='',days=30}){const result=await clientPool.query('SELECT * FROM app.create_session($1,$2,$3,$4,$5,$6)',[userId,activeWorkspaceId,tokenHash,sessionExpiresIn(days),String(userAgent).slice(0,500),String(ipHash).slice(0,128)]);return result.rows[0];},
    async getSessionByToken(token){const tokenHash=hashToken(token);const result=await clientPool.query('SELECT * FROM app.find_session($1)',[tokenHash]);return result.rows[0]||null;},
    async touchSession(id,userId){
      return this.withUserContext({userId},async client=>{
        await client.query('UPDATE sessions SET last_seen_at=now() WHERE id=$1 AND user_id=$2',[id,userId]);
      });
    },
    async revokeSession(id,userId){
      return this.withUserContext({userId},async client=>{
        await client.query('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL',[id,userId]);
      });
    },
    async listWorkspaces(userId){
      return this.withUserContext({userId},async client=>{
        const result=await client.query(`SELECT w.id,w.owner_user_id,w.name,w.slug,w.kind,w.region,w.status,wm.role,wm.status AS member_status FROM workspaces w JOIN workspace_members wm ON wm.workspace_id=w.id WHERE wm.user_id=$1 AND wm.status='active' AND w.status='active' ORDER BY w.created_at`,[userId]);
        return result.rows;
      });
    },
    async getWorkspaceMembership(userId,workspaceId){
      return this.withUserContext({userId,workspaceId},async client=>{
        const result=await client.query('SELECT workspace_id,user_id,role,status FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',[workspaceId,userId]);
        return result.rows[0]||null;
      });
    },
    async setActiveWorkspace(sessionId,userId,workspaceId){
      return this.withUserContext({userId,workspaceId},async client=>{
        const membershipResult=await client.query('SELECT workspace_id,user_id,role,status FROM workspace_members WHERE workspace_id=$1 AND user_id=$2 AND status=\'active\'',[workspaceId,userId]);
        const membership=membershipResult.rows[0];
        if(!membership)throw Object.assign(new Error('无权切换到该工作空间。'),{statusCode:404,code:'WORKSPACE_NOT_FOUND'});
        const sessionResult=await client.query('UPDATE sessions SET active_workspace_id=$1,last_seen_at=now() WHERE id=$2 AND user_id=$3 AND revoked_at IS NULL RETURNING id',[workspaceId,sessionId,userId]);
        if(!sessionResult.rowCount)throw Object.assign(new Error('登录状态已失效。'),{statusCode:401,code:'SESSION_INVALID'});
        return membership;
      });
    },
    hashIp(ip){return createHash('sha256').update(String(ip||''),'utf8').digest('hex');}
  };
}
