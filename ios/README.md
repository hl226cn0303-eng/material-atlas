# 魔镜 iOS 版（MVP）

对应扩展规划里的 iOS MVP 范围：**参考搜图 / 团队看板浏览 / 参考改图（含个人 API Key）/ 服务连接设置**。不含算价编辑、离线模式、看板写回与推送。

> Windows 上无法编译 iOS；推送到 main 后由 GitHub Actions（`ios-build.yml`，macOS 机器）自动用 XcodeGen + xcodebuild 验证编译，并在 Actions 产物里给出未签名的 `MagicMirror.app`。有 Mac 时按下面步骤本地构建即可。

## 目录

```
ios/
├── project.yml                    # XcodeGen 工程定义（iOS 17+，SwiftUI，零第三方依赖）
└── Sources/MagicMirror/
    ├── MagicMirrorApp.swift       # 入口 + 四个 Tab（搜图/看板/改图/设置）
    ├── APIClient.swift            # 网络层（系统 Keychain 封装 + 搜图图片代理 URL）
    ├── Models.swift               # 服务端返回的最小 Codable 模型（字段与 server.mjs 逐一对齐）
    ├── SearchView.swift           # 搜图：选照片 → 提交 → 轮询四站结果（代理取图）
    ├── BoardsView.swift           # 看板列表 + 详情（data: URI 图片解码）
    ├── EditView.swift             # 改图：原图+参考图（均必填）→ 后台出图 → 轮询结果
    ├── SettingsView.swift         # 服务器地址 + 个人 API Key（Keychain）
    ├── DataImageView.swift        # data:image/... URI 的 SwiftUI 渲染组件
    └── ImageCompressor.swift      # 照片压缩到 ≤1600px / 8MB 内
```

## 本机构建（需 Mac）

1. 安装 XcodeGen：`brew install xcodegen`
2. 进入 `ios/` 生成工程：`xcodegen generate`
3. 打开 `MagicMirror.xcodeproj`，选真机或模拟器，Cmd+R 运行
4. 首次启动进入「设置」页填写服务器地址（如 `http://192.168.3.171:4277`，即电脑上「启动手机版.cmd」给出的局域网地址），点「测试连接」

## 与服务端的约定（已按 server.mjs 逐条核对）

| 事项 | 约定 |
|---|---|
| 健康检查 | `GET /api/health` 返回 `{status:'ready'}` |
| 搜图提交 | `POST /api/search/runs` 202 返回 run `{id,state,panes}` |
| 搜图轮询 | `GET /api/search/runs/{id}`；分区终态：ready/keyword/blocked/login_required/error |
| 搜图结果图 | **统一走代理** `GET /api/search/runs/{runId}/{paneId}/image/{N}.jpg`（item.image 是平台绝对地址，直接加载会被防盗链拦） |
| 看板列表 | `GET /api/boards` 返回 `{items:[{id,title,updatedAt,regionCount,caseCount}]}` |
| 看板详情 | `GET /api/boards/{id}`；整板图与区域图均为 `data:image/...` URI |
| 改图创建 | `POST /api/image-edits`，**target 与 reference 均必填**（服务端校验） |
| 改图出图 | `POST /api/image-edits/{id}/generate` 带 `background:true`，202 后轮询 `task.json`；访客自动携带 `x-personal-image-key` 请求头 |
| 出图结果 | task 的 `resultUrl`（相对路径 `/api/image-edits/{id}/result.jpg`），不是 assets；assets 的 key 是 target/reference/annotation |

## 已知边界

- 搜图平台要求登录时，分区显示 blocked 提示和原站链接，与网页端行为一致
- 看板为只读浏览；写回需接入 `updatedAt` 乐观锁（服务端已支持 409 冲突），属下一版本
- 出图依赖服务端已配置的模型（gpt-image-2 / HY Image / Qwen），个人 Key 只存 iOS Keychain
- 真机调试时 App 按传输安全默认禁 HTTP，需要 `NSAppTransportSecurity` 例外（局域网 HTTP 调试用）；见 project.yml 中的 ATS 配置

> CI 状态：iOS Build 每次推送 ios/** 自动编译并产出未签名 IPA（Actions 产物页下载）。
2027-01-02 21:18 CI retrigger
