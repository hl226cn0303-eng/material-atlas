# 材境 SketchUp 一键建模桥接插件

## 安装

1. 下载 `material_atlas_bridge.rb`。
2. 将文件复制到 SketchUp 2020 插件目录：
   `C:\Users\你的用户名\AppData\Roaming\SketchUp\SketchUp 2020\SketchUp\Plugins`
3. 重启 SketchUp。

## 使用

打开材境本机网页，在“参考改图”中打开已有改图任务，进入“生成可编辑构件”，填写构件尺寸并勾选“已人工确认”，点击“直接生成 SketchUp 模型 →”。

插件会在本机临时目录监听材境请求，自动新建 SketchUp 文档并将 `.skp` 保存到桌面。当前打开的模型不会被清空。

## 说明

插件只接受本机材境服务写入的建模请求，不上传图片、模型或 API Key。
