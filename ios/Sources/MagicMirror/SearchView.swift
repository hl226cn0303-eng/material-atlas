import SwiftUI
import PhotosUI

/// 参考搜图：选照片 → 压缩 → 提交四站搜图 → 轮询展示各平台结果。
struct SearchView: View {
    @State private var selectedItem: PhotosPickerItem?
    @State private var query = ""
    @State private var run: SearchRun?
    @State private var busy = false
    @State private var message = ""
    @State private var pollTask: Task<Void, Never>?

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
                                    if pane.imageSubmitted == true {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                                    }
                                }
                                Text(pane.message ?? pane.state ?? "")
                                    .font(.caption).foregroundStyle(.secondary)
                                ForEach(Array((pane.items ?? []).prefix(6).enumerated()), id: \.offset) { index, item in
                                    VStack(alignment: .leading, spacing: 4) {
                                        AsyncImage(url: paneImageURL(pane, index: index)) { phase in
                                            phase.image?.resizable().scaledToFill()
                                        }
                                        .frame(height: 140)
                                        .clipShape(RoundedRectangle(cornerRadius: 10))
                                        Text(item.title ?? "").font(.caption).lineLimit(2)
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
        }
    }

    private func paneImageURL(_ pane: SearchRun.Pane, index: Int) -> URL? {
        guard let base = APIClient.shared.baseURL.absoluteString.removingSuffix("/"),
              let path = pane.items?[safe: index]?.image else { return nil }
        return URL(string: base + path)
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

    private func poll(id: String) async {
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(2))
            do {
                let latest = try await APIClient.shared.pollSearchRun(id: id)
                if Task.isCancelled { return }
                run = latest
                let states = (latest.panes ?? []).map(\.state ?? "")
                if states.allSatisfy({ ["complete", "blocked", "error", "handoff"].contains($0) }) {
                    message = "搜图完成；需要登录或验证的平台请在原站继续。"
                    return
                }
            } catch {
                message = error.localizedDescription
                return
            }
        }
    }
}

extension Collection {
    subscript(safe index: Index) -> Element? { indices.contains(index) ? self[index] : nil }
}

extension String {
    func removingSuffix(_ suffix: String) -> String { hasSuffix(suffix) ? String(dropLast(suffix.count)) : self }
}
