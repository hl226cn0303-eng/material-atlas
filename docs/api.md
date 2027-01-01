# 魔镜 API 文档（iOS / 外部客户端对接）

运行中的服务端随时输出最新接口清单：`GET /api/openapi`（OpenAPI 3.0 风格 JSON，权威来源）。本文件是对它的中文速览。

## 基础约定

- 同源部署；浏览器端写入请求需携带同源 `Origin`，原生 App 不受限
- JSON 请求体上限：普通接口 ≤13MB，改图创建 ≤48MB（含 base64 图片）
- 图片统一为 `data:image/jpeg;base64,...`，服务端会压缩到 1600px / JPEG q88

## 核心接口

| 接口 | 方法 | 用途 |
|---|---|---|
| `/api/health` | GET | 健康检查 |
| `/api/status` | GET | 模型/平台状态，材料、风格、空间枚举 |
| `/api/search/runs` | POST | 提交图片发起四站搜图（202 异步） |
| `/api/search/runs/{id}` | GET / DELETE | 轮询 / 结束搜图 |
| `/api/analyze` | POST | 本机视觉模型识别材料（202，配合 `/api/jobs/{id}` 轮询） |
| `/api/cases` | GET / POST | 案例库列表 / 收集案例 |
| `/api/cases/search` | POST | 图片+关键词混合检索案例 |
| `/api/boards` | GET / POST | 看板列表 / 保存看板 |
| `/api/boards/{id}` | GET | 读取看板全量数据 |
| `/api/image-edits` | GET / POST | 改图任务列表 / 创建任务 |
| `/api/image-edits/{id}/generate` | POST | 发起出图 |
| `/api/image-edits/{id}/task.json` | GET | 任务详情（含 assets 结果路径） |
| `/api/material-products` | GET / POST | 材料价格库 |
| `/api/material-quotes/search` | POST | 在线询价 |
| `/api/cost/estimate` | POST | 按产品与实测数据估算造价区间 |
| `/api/model-projects` | GET / POST | 建模项目 |

## 看板乐观锁（iOS 写回可用）

`POST /api/boards` 支持两种方式声明基线版本：

- 请求体带顶层 `updatedAt`（上次 GET 到的值）
- 或 HTTP 头 `If-Match: <updatedAt>`

服务端发现版本不一致时返回 `409`，响应体含 `conflict: { updatedAt, title, url }`；不带基线字段则保持原行为（直接覆盖保存）。

## 访客出图

`POST /api/image-edits/{id}/generate` 时，非本机来源必须携带 `x-personal-image-key` 请求头（或在请求体 `personalCredential` 字段），Key 长度 16–4096。服务端不落盘访客 Key；本机来源可走 `/api/image-edits/configure` 持久记忆。
