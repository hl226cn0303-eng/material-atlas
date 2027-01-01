# 魔镜 iOS 版（MVP 脚手架）

对应扩展规划里的 iOS MVP 范围：**参考搜图 / 团队看板浏览 / 参考改图（含个人 API Key）/ 服务连接设置**。不含算价编辑、离线模式与推送。

## 目录

```
ios/
├── project.yml                    # XcodeGen 工程定义（iOS 17+，SwiftUI）
└── Sources/MagicMirror/
    ├── MagicMirrorApp.swift       # 入口 + 四个 Tab
    ├── APIClient.swift            # 网络层（含系统 Keychain 封装）
    ├── Models.swift               # 服务端返回的最小 Codable 模型
    ├── SearchView.swift           # 搜图：选照片 → 提交 → 轮询四站结果
    ├── BoardsView.swift           # 看板列表 + 详情
    ├── EditView.swift             # 改图：目标图/参考图 + 要求 → 出图
    ├── SettingsView.swift         # 服务器地址 + 个人 API Key（Keychain）
    └── ImageCompressor.swift      # 照片压缩到 ≤1600px / 8MB 内
```

## 构建步骤（需在 Mac 上）

1. 安装 [XcodeGen](https://github.com/yonaskolb/XcodeGen)：`brew install xcodegen`
2. 进入 `ios/` 目录生成工程：`xcodegen generate`
3. 打开 `MagicMirror.xcodeproj`，选真机或模拟器，Cmd+R 运行
4. 首次启动进入「设置」页填写服务器地址（如 `http://192.168.x.x:4177`），点「测试连接」

## 与服务端的约定

- 写入类接口要求同源；App 直接以原生请求访问，不受浏览器跨站限制
- 访客出图时，`POST /api/image-edits/{id}/generate` 自动携带 `x-personal-image-key` 请求头
- 看板保存当前为只读浏览；如需手机端写回，后续版本接入 `updatedAt` 乐观锁（服务端已支持，冲突返回 409）
- 搜图轮询结束条件：所有 pane 状态进入 complete/blocked/error/handoff

## 已知边界

- 搜图平台要求登录时，结果 pane 会显示 blocked 提示，与网页端行为一致
- 出图依赖服务端已配置的模型（gpt-image-2 / HY Image / Qwen），个人 Key 在 Keychain 中保存，可随时在设置页清空
