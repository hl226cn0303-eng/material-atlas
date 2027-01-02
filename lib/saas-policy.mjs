export const WORKSPACE_ROLES=Object.freeze(['owner','admin','editor','viewer']);
export const PROJECT_ROLES=Object.freeze(['owner','admin','editor','viewer','guest']);

export function normalizeWorkspaceRole(role){return WORKSPACE_ROLES.includes(role)?role:null;}
export function normalizeProjectRole(role){return PROJECT_ROLES.includes(role)?role:null;}

export function workspacePermission(role,action){
  if(role==='owner')return true;
  if(role==='admin')return !['workspace.delete','workspace.transfer_owner'].includes(action);
  if(role==='editor')return ['workspace.read','project.create','project.read'].includes(action);
  if(role==='viewer')return ['workspace.read','project.read'].includes(action);
  return false;
}

export function projectPermission({workspaceRole,projectRole},action){
  const effective=workspaceRole==='owner'||workspaceRole==='admin'?workspaceRole:projectRole;
  if(effective==='owner'||effective==='admin')return true;
  if(effective==='editor')return ['project.read','project.update','asset.read','asset.write','search.create','ai.create','comment.read','comment.write','project.export'].includes(action);
  if(effective==='viewer')return ['project.read','asset.read','comment.read','comment.write','project.export'].includes(action);
  if(effective==='guest')return ['project.read','comment.read','comment.write'].includes(action);
  return false;
}

export function assertWorkspaceAccess({userId,workspaceId,membership}){
  if(!userId)throw Object.assign(new Error('需要登录。'),{statusCode:401,code:'AUTH_REQUIRED'});
  if(!workspaceId||!membership||membership.user_id!==userId||membership.workspace_id!==workspaceId||membership.status!=='active')throw Object.assign(new Error('无权访问该工作空间。'),{statusCode:404,code:'WORKSPACE_NOT_FOUND'});
  return membership;
}

export function assertProjectAccess({userId,workspaceId,projectId,workspaceMembership,projectMembership}){
  assertWorkspaceAccess({userId,workspaceId,membership:workspaceMembership});
  if(!projectId||!projectMembership||projectMembership.project_id!==projectId||projectMembership.workspace_id!==workspaceId||projectMembership.status!=='active')throw Object.assign(new Error('无权访问该项目。'),{statusCode:404,code:'PROJECT_NOT_FOUND'});
  return projectMembership;
}
