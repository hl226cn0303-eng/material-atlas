import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {createSessionToken} from '../lib/saas-auth.mjs';
import {createSaasDb} from '../lib/saas-db.mjs';

const adminConnectionString=process.env.TEST_DATABASE_URL;
if(!adminConnectionString)throw new Error('TEST_DATABASE_URL 未配置，未执行真实 PostgreSQL RLS 集成测试。');

const qid=value=>`"${String(value).replaceAll('"','""')}"`;
const roleName=`ma_rls_test_${randomUUID().replaceAll('-','').slice(0,20)}`;
const rolePassword=randomBytes(24).toString('hex');

async function inContext(client,{userId='',workspaceId=''},fn){
  await client.query('BEGIN');
  try{
    await client.query('SELECT set_config($1,$2,true), set_config($3,$4,true)', ['app.user_id',userId,'app.workspace_id',workspaceId]);
    const result=await fn(client);
    await client.query('COMMIT');
    return result;
  }catch(error){
    await client.query('ROLLBACK');
    throw error;
  }
}

test('real PostgreSQL RLS, transaction context and pool isolation',async t=>{
  const adminPool=new pg.Pool({connectionString:adminConnectionString,max:4});
  let appPool;
  let db;
  const createdUsers=[];
  try{
    const admin=await adminPool.connect();
    let databaseName;
    try{
      databaseName=(await admin.query('SELECT current_database() AS name')).rows[0].name;
      const version=(await admin.query('SELECT version() AS value')).rows[0].value;
      t.diagnostic(JSON.stringify({database:databaseName,version,adminRole:'configured through TEST_DATABASE_URL',appRole:roleName,rlsRoleAttributes:'NOSUPERUSER NOBYPASSRLS'}));
      await admin.query(`CREATE ROLE ${qid(roleName)} LOGIN PASSWORD '${rolePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
      await admin.query(`GRANT CONNECT ON DATABASE ${qid(databaseName)} TO ${qid(roleName)}`);
      await admin.query(`GRANT USAGE ON SCHEMA public, app TO ${qid(roleName)}`);
      await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE users, workspaces, workspace_members, sessions, email_verification_tokens, password_reset_tokens TO ${qid(roleName)}`);
      await admin.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${qid(roleName)}`);
      await admin.query(`GRANT EXECUTE ON FUNCTION app.register_personal_user(citext, text, text, text), app.find_login_user(citext), app.find_user(uuid), app.create_session(uuid, uuid, text, timestamptz, text, text), app.find_session(text), app.revoke_session(uuid) TO ${qid(roleName)}`);
    }finally{admin.release();}

    const appUrl=new URL(adminConnectionString);
    appUrl.username=roleName;
    appUrl.password=rolePassword;
    appPool=new pg.Pool({connectionString:appUrl.toString(),max:4});

    const register=async email=>{
      const result=await appPool.query('SELECT app.register_personal_user($1,$2,$3,$4) AS value',[email,'test-only-password-hash','RLS Test','global']);
      const value=result.rows[0].value;
      createdUsers.push(value.user.id);
      return {userId:value.user.id,workspaceId:value.workspace.id};
    };

    const suffix=randomUUID().replaceAll('-','');
    const userA=await register(`rls-a-${suffix}@example.invalid`);
    const userB=await register(`rls-b-${suffix}@example.invalid`);

    const client=await appPool.connect();
    try{
      const visibleToA=await inContext(client,{userId:userA.userId,workspaceId:userA.workspaceId},async current=>{
        const own=await current.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId]);
        const other=await current.query('SELECT id FROM workspaces WHERE id=$1',[userB.workspaceId]);
        const ownUpdate=await current.query('UPDATE workspaces SET name=name WHERE id=$1',[userA.workspaceId]);
        const otherUpdate=await current.query('UPDATE workspaces SET name=name WHERE id=$1',[userB.workspaceId]);
        const otherMember=await current.query('SELECT workspace_id FROM workspace_members WHERE workspace_id=$1',[userB.workspaceId]);
        return {own:own.rowCount,other:other.rowCount,ownUpdate:ownUpdate.rowCount,otherUpdate:otherUpdate.rowCount,otherMember:otherMember.rowCount};
      });
      assert.deepEqual(visibleToA,{own:1,other:0,ownUpdate:1,otherUpdate:0,otherMember:0});

      const forgedWorkspaceContext=await inContext(client,{userId:userA.userId,workspaceId:userB.workspaceId},async current=>({
        workspace:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userB.workspaceId])).rowCount,
        member:(await current.query('SELECT workspace_id FROM workspace_members WHERE workspace_id=$1',[userB.workspaceId])).rowCount
      }));
      assert.deepEqual(forgedWorkspaceContext,{workspace:0,member:0});

      const noContext=await client.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId]);
      assert.equal(noContext.rowCount,0,'事务提交后不得残留 app.user_id');

      const visibleToB=await inContext(client,{userId:userB.userId,workspaceId:userB.workspaceId},async current=>({
        own:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userB.workspaceId])).rowCount,
        other:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId])).rowCount
      }));
      assert.deepEqual(visibleToB,{own:1,other:0});

      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.user_id',userA.userId]);
      assert.equal((await client.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId])).rowCount,1);
      await client.query('ROLLBACK');
      assert.equal((await client.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId])).rowCount,0,'回滚后不得残留用户上下文');
    }finally{client.release();}

    const [clientA,clientB]=await Promise.all([appPool.connect(),appPool.connect()]);
    try{
      const [parallelA,parallelB]=await Promise.all([
        inContext(clientA,{userId:userA.userId,workspaceId:userA.workspaceId},async current=>({
          own:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId])).rowCount,
          other:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userB.workspaceId])).rowCount
        })),
        inContext(clientB,{userId:userB.userId,workspaceId:userB.workspaceId},async current=>({
          own:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userB.workspaceId])).rowCount,
          other:(await current.query('SELECT id FROM workspaces WHERE id=$1',[userA.workspaceId])).rowCount
        }))
      ]);
      assert.deepEqual(parallelA,{own:1,other:0});
      assert.deepEqual(parallelB,{own:1,other:0});
    }finally{clientA.release();clientB.release();}

    const adminCheck=await adminPool.query('SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=$1',[roleName]);
    assert.equal(adminCheck.rowCount,1);
    assert.equal(adminCheck.rows[0].rolsuper,false);
    assert.equal(adminCheck.rows[0].rolbypassrls,false);

    db=createSaasDb({connectionString:appUrl.toString()});
    assert.equal((await db.listWorkspaces(userA.userId)).length,1,'repository 必须在事务内设置 RLS 上下文');
    assert.equal(await db.getWorkspaceMembership(userA.userId,userB.workspaceId),null);
    const token=createSessionToken();
    const session=await db.createSession({userId:userA.userId,activeWorkspaceId:userA.workspaceId,tokenHash:token.tokenHash,userAgent:'postgres-integration',ipHash:'test'});
    await assert.rejects(()=>db.setActiveWorkspace(session.id,userA.userId,userB.workspaceId),error=>error.code==='WORKSPACE_NOT_FOUND');
    await db.touchSession(session.id,userA.userId);
    assert.ok(await db.getSessionByToken(token.token));
    await db.revokeSession(session.id,userA.userId);
    assert.equal(await db.getSessionByToken(token.token),null);
  }finally{
    if(db)await db.close();
    if(appPool)await appPool.end();
    const cleanup=await adminPool.connect();
    try{
      if(createdUsers.length){
        await cleanup.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[createdUsers]);
        await cleanup.query('DELETE FROM workspace_members WHERE user_id=ANY($1::uuid[])',[createdUsers]);
        await cleanup.query('DELETE FROM workspaces WHERE owner_user_id=ANY($1::uuid[])',[createdUsers]);
        await cleanup.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[createdUsers]);
      }
      await cleanup.query(`DROP OWNED BY ${qid(roleName)}`);
    await cleanup.query(`DROP ROLE IF EXISTS ${qid(roleName)}`);
    }finally{cleanup.release();await adminPool.end();}
  }
});
