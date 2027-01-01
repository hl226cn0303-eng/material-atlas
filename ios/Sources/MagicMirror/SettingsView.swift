import SwiftUI

/// 设置：服务器地址与个人出图 API Key。
struct SettingsView: View {
    @ObservedObject private var client = APIClient.shared
    @State private var healthMessage = ""

    var body: some View {
        Form {
            Section("服务器地址") {
                TextField("例如 http://192.168.1.100:4177", text: Binding(
                    get: { client.baseURL.absoluteString },
                    set: { if let url = URL(string: $0.trimmingCharacters(in: .whitespaces)) { client.baseURL = url } }
                ))
                .keyboardType(.URL).autocorrectionDisabled().textInputAutocapitalization(.never)
                Button("测试连接") {
                    Task {
                        healthMessage = (try await client.health())
                            ? "已连接：魔镜服务运行中 ✓"
                            : "服务已响应，但状态异常。"
                    }
                }
                if !healthMessage.isEmpty {
                    Text(healthMessage).font(.footnote).foregroundStyle(.secondary)
                }
            }
            Section {
                SecureField("gpt-image-2 / HY Image 等 API Key", text: $client.personalImageKey)
            } header: {
                Text("个人出图 API Key（可选）")
            } footer: {
                Text("仅在本机 Keychain 保存，随请求头发给魔镜服务，不经过其他第三方。")
            }
            Section("说明") {
                Text("手机与电脑需在同一网络；HTTPS 部署版可直接外网访问。搜图类平台（Pinterest/花瓣等）若要求登录，请在原站完成后在网页端继续。")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        .navigationTitle("设置")
    }
}
