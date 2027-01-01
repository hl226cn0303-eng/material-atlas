import SwiftUI
import PhotosUI

/// 参考改图：选目标图（可选参考图）→ 填写要求 → 创建任务并发起出图 → 展示结果。
struct EditView: View {
    @State private var targetItem: PhotosPickerItem?
    @State private var referenceItem: PhotosPickerItem?
    @State private var brief = ""
    @State private var busy = false
    @State private var resultURL: URL?
    @State private var message = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PhotosPicker(selection: $targetItem, matching: .images) {
                        Label("选择要修改的图片", systemImage: "photo.badge.plus")
                            .frame(maxWidth: .infinity).padding(.vertical, 22)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                    }
                    PhotosPicker(selection: $referenceItem, matching: .images) {
                        Label("选择参考图（可选）", systemImage: "photo.on.rectangle.angled")
                            .frame(maxWidth: .infinity).padding(.vertical, 16)
                            .background(.quaternary.opacity(0.6), in: RoundedRectangle(cornerRadius: 14))
                    }
                    TextField("例如：把电视背景墙改成参考图的洞石质感", text: $brief, axis: .vertical)
                        .lineLimit(3...6).textFieldStyle(.roundedBorder)
                    Button {
                        generate()
                    } label: {
                        if busy { ProgressView().frame(maxWidth: .infinity) }
                        else { Label("开始修改成图", systemImage: "wand.and.stars").frame(maxWidth: .infinity) }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(targetItem == nil || brief.trimmingCharacters(in: .whitespaces).isEmpty || busy)

                    if let resultURL {
                        AsyncImage(url: resultURL) { phase in
                            phase.image?.resizable().scaledToFit()
                        }
                        .frame(maxHeight: 420).clipShape(RoundedRectangle(cornerRadius: 14))
                        ShareLink(item: resultURL, preview: SharePreview("改图结果"))
                    }
                    if !message.isEmpty {
                        Text(message).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .padding()
            }
            .navigationTitle("参考改图")
        }
    }

    private func generate() {
        guard let targetItem else { return }
        busy = true
        message = "正在提交改图任务…"
        resultURL = nil
        Task {
            do {
                guard let target = await ImageCompressor.jpegData(from: targetItem, maxSide: 1600, quality: 0.85) else {
                    throw APIClient.APIError(message: "目标图片读取失败。")
                }
                let reference = try? await ImageCompressor.jpegData(from: referenceItem, maxSide: 1600, quality: 0.85)
                let task = try await APIClient.shared.createEditAndGenerate(
                    target: target, reference: reference, annotation: nil, brief: brief)
                if let resultPath = task.assets?["result"], let base = APIClient.shared.baseURL.absoluteString.removingSuffix("/") {
                    resultURL = URL(string: base + resultPath)
                    message = "出图完成。"
                } else {
                    message = task.message ?? "任务已提交；出图较慢时可在网页端查看进度。"
                }
            } catch {
                message = error.localizedDescription
            }
            busy = false
        }
    }
}
