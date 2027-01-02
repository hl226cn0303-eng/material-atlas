# SaaS 基础设施本地开发说明

本阶段使用 PostgreSQL 保存用户、个人工作空间、成员关系和会话。旧的本地 JSON、图片目录、搜图和改图功能继续保留。

## 配置

在运行环境中设置 `DATABASE_URL`。不要把连接串写入仓库、前端代码或日志。

启用 SaaS 访问控制时设置 `MATERIAL_ATLAS_SAAS_MODE=1`。只要配置了 `DATABASE_URL`，服务也会自动进入 SaaS 模式。该模式会保护 `/v1` 接口，并阻止尚未完成租户改造的旧 `/api` 业务接口对外提供服务。只有显式设置 `MATERIAL_ATLAS_SAAS_MODE=0` 才会关闭此保护，适合没有数据库的本地兼容运行。

## 迁移

```powershell
$env:DATABASE_URL = '由本地密钥管理器注入的连接串'
node db/migrate.mjs
```

迁移脚本按 `db/migrations/` 文件名顺序执行，并在 `schema_migrations` 中记录版本。重复执行不会重复应用已完成的迁移。

真实 PostgreSQL 验收使用独立测试数据库：

```powershell
$env:TEST_DATABASE_URL = '由本地密钥管理器注入的测试数据库连接串'
npm run test:postgres
```

该测试会创建临时非超级用户、验证 RLS 和连接池隔离，并在结束时删除测试用户和角色。没有 `TEST_DATABASE_URL` 时测试会直接失败，不会退化成模拟 RLS。

## RLS

PostgreSQL 行级安全通过 `app.user_id` 和 `app.workspace_id` 事务变量工作。应用访问层必须在同一个事务中调用 `withContext` 并执行受保护查询，不能把事务级变量设置在一个自动提交查询后再复用连接。RLS 是数据库层的第二道边界，应用层仍然必须检查角色、资源关系和操作权限。基础认证函数使用受限的 `SECURITY DEFINER` 完成注册和会话查找，因为首个用户尚未拥有可用于 RLS 的身份上下文。业务表迁移时应使用不拥有业务表且 `NOBYPASSRLS` 的独立应用角色，并评估是否启用 `FORCE ROW LEVEL SECURITY`。

登录和注册目前使用进程内限流。多实例部署前必须替换为共享限流存储，否则每个实例会分别计数。

生产环境应使用不拥有业务表的应用数据库角色，并只授予所需的表和函数权限。迁移角色与应用角色分开管理。

迁移完成后，需要把认证函数的执行权限授予应用数据库角色。迁移文件已经撤销了这些函数对 `PUBLIC` 的默认执行权限。授权应由数据库管理员在受控环境执行，函数包括 `app.register_personal_user`、`app.find_login_user`、`app.find_user`、`app.create_session`、`app.find_session` 和 `app.revoke_session`。`app.create_session` 还会在数据库层验证用户对活动工作空间拥有 active 成员关系。

## 旧业务接口

旧 `/api` 接口仍然读写本地 `data/` 文件，尚未完成 workspace 归属改造。开启 SaaS 模式后，这些接口会返回 `LEGACY_API_DISABLED`，直到后续阶段逐个迁移到 `/v1`。
