import SwiftUI
import PhotosUI

/// 参考搜图：选照片 → 压缩 → 提交四站搜图 → 轮询展示各平台结果。
/// 结果图统一走服务端代理路由（/api/search/runs/{run}/{pane}/image/{N}.jpg），不受平台防盗链影响。
struct SearchView: View {
    @State private var selectedItem: PhotosPickerItem?
    @State private var query = ""
    @State private var run: SearchRun?
    @State private var busy = false
    @State private var message = ""
    @State private var pollTask: Task<Void, Never>?

    /// pane 的终态集合：进入这些状态后不再等待该分区
    private static let terminalStates: Set<String> = ["ready", "keyword", "blocked", "login_required", "error"]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PhotosPicker(selection: $selectedItem, matching: .images) {
                        Label("选择空间参考照片", systemImage: "photo.on.rectangle")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 28)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                    }
                    TextField("例如：寻找墙面石材、木饰面与地面搭配", text: $query)
                        .textFieldStyle(.roundedBorder)
                    Button {
                        startSearch()
                    } label: {
                        if busy { ProgressView().frame(maxWidth: .infinity) }
                        else { Label("开始搜图", systemImage: "arrow.up.circle.fill").frame(maxWidth: .infinity) }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(selectedItem == nil || busy)

                    if let run {
                        ForEach(run.panes ?? [], id: \.id) { pane in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text(pane.name ?? pane.id).font(.headline)
                                    Spacer()
                                    if Self.terminalStates.contains(pane.state ?? "") {
                                        Image(systemName: pane.state == "ready" || pane.state == "keyword" ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                                            .foregroundStyle(pane.state == "ready" || pane.state == "keyword" ? .green : .orange)
                                    } else {
                                        ProgressView().controlSize(.small)
                                    }
                                }
                                Text(pane.message ?? pane.state ?? "")
                                    .font(.caption).foregroundStyle(.secondary)
                                if let link = pane.externalLink, !link.isEmpty,
                                   pane.state == "blocked" || pane.state == "login_required" {
                                    Link("到原站继续（复制链接到浏览器打开）", destination: URL(string: link) ?? URL(string: "https://example.com")!)
                                        .font(.caption)
                                }
                                if pane.items?.isEmpty == false {
                                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                                        ForEach(Array((pane.items ?? []).prefix(8).enumerated()), id: \.offset) { index, item in
                                            VStack(alignment: .leading, spacing: 4) {
                                                AsyncImage(url: APIClient.shared.paneImageURL(runID: run.id, paneID: pane.id, index: index)) { phase in
                                                    phase.image?.resizable().scaledToFill()
                                                }
                                                .frame(height: 120)
                                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                                Text(item.title ?? "").font(.caption2).lineLimit(2)
                                            }
                                        }
                                    }
                                }
                            }
                            .padding()
                            .background(.quaternary.opacity(0.4), in: RoundedRectangle(cornerRadius: 14))
                        }
                    }
                    if !message.isEmpty {
                        Text(message).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .padding()
            }
            .navigationTitle("参考搜图")
            .onDisappear { pollTask?.cancel() }
        }
    }

    private func startSearch() {
        guard let item = selectedItem else { return }
        busy = true
        message = "正在提交参考图…"
        pollTask?.cancel()
        Task {
            do {
                guard let data = await ImageCompressor.jpegData(from: item, maxSide: 1600, quality: 0.85) else {
                    throw APIClient.APIError(message: "图片读取失败，请换一张照片。")
                }
                let run = try await APIClient.shared.startSearchRun(imageData: data, query: query)
                self.run = run
                pollTask = Task { await poll(id: run.id) }
            } catch {
                message = error.localizedDescription
            }
            busy = false
        }
    }

    /// 轮询条件：所有分区进入终态，或 run.state == settled，或 150 秒超时。
    private func poll(id: String) async {
        let deadline = Date().addingTimeInterval(150)
        while !Task.isCancelled && Date() < deadline {
            try? await Task.sleep(for: .seconds(2))
            do {
                let latest = try await APIClient.shared.pollSearchRun(id: id)
                if Task.isCancelled { return }
                run = latest
                let panes = latest.panes ?? []
                let allTerminal = !panes.isEmpty && panes.allSatisfy { Self.terminalStates.contains($0.state ?? "") }
                if allTerminal || latest.state == "settled" {
                    let blocked = panes.filter { ["blocked", "login_required", "error"].contains($0.state ?? "") }
                    message = blocked.isEmpty
                        ? "搜图完成。"
                        : "搜图结束；\(blocked.map { $0.name ?? $0.id }.joined(separator: "、"))需要登录或验证，请在原站继续。"
                    return
                }
            } catch {
                if Task.isCancelled { return }
                message = error.localizedDescription
                return
            }
        }
        if !Task.isCancelled { message = "等待超时，部分平台仍在处理；可在网页端查看完整结果。" }
    }
}

extension String {
    func removingSuffix(_ suffix: String) -> String { hasSuffix(suffix) ? String(dropLast(suffix.count)) : self }
}
