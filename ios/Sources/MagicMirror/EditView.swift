import SwiftUI
import PhotosUI

/// 参考改图：目标图 + 参考图（服务端均要求必填）→ 创建任务 → 后台出图 → 轮询展示结果。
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
                        Label(targetItem == nil ? "① 选择要修改的原图" : "① 已选择原图（点按可更换）", systemImage: "photo.badge.plus")
                            .frame(maxWidth: .infinity).padding(.vertical, 22)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                    }
                    PhotosPicker(selection: $referenceItem, matching: .images) {
                        Label(referenceItem == nil ? "② 选择参考案例图（必选）" : "② 已选择参考图（点按可更换）", systemImage: "photo.on.rectangle.angled")
                            .frame(maxWidth: .infinity).padding(.vertical, 22)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 14))
                    }
                    TextField("例如：把电视背景墙改成参考图的洞石质感", text: $brief, axis: .vertical)
                        .lineLimit(3...6).textFieldStyle(.roundedBorder)
                    Button {
                        generate()
                    } label: {
                        if busy { Label("正在出图，通常需要 1-2 分钟…", systemImage: "hourglass").frame(maxWidth: .infinity) }
                        else { Label("开始修改成图", systemImage: "wand.and.stars").frame(maxWidth: .infinity) }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(targetItem == nil || referenceItem == nil || brief.trimmingCharacters(in: .whitespaces).isEmpty || busy)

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
        guard let targetItem, let referenceItem else { return }
        busy = true
        message = "正在提交改图任务…"
        resultURL = nil
        Task {
            do {
                guard let target = await ImageCompressor.jpegData(from: targetItem, maxSide: 1600, quality: 0.85) else {
                    throw APIClient.APIError(message: "原图读取失败，请换一张照片。")
                }
                guard let reference = await ImageCompressor.jpegData(from: referenceItem, maxSide: 1600, quality: 0.85) else {
                    throw APIClient.APIError(message: "参考图读取失败，请换一张照片。")
                }
                let client = APIClient.shared
                let task = try await client.createEditTask(target: target, reference: reference, annotation: nil, brief: brief)
                message = "任务已创建，开始出图…"
                _ = try await client.startEditGeneration(id: task.id)
                let finished = try await pollResult(id: task.id)
                if let path = finished.resultUrl {
                    resultURL = client.editAssetURL(path)
                    message = "出图完成。"
                } else {
                    message = finished.attempt?.message ?? "出图未完成，可在网页端查看任务进度。"
                }
            } catch {
                message = error.localizedDescription
            }
            busy = false
        }
    }

    /// 轮询 task.json：出图成功时 resultUrl 非空；attempt.state == failed 时终止。
    private func pollResult(id: String) async throws -> EditTask {
        let deadline = Date().addingTimeInterval(240)
        var last: EditTask?
        while Date() < deadline {
            try? await Task.sleep(for: .seconds(3))
            let task = try await APIClient.shared.editTask(id: id)
            last = task
            if task.resultUrl != nil { return task }
            if task.attempt?.state == "failed" { return task }
        }
        return last ?? EditTask(id: id, status: nil, title: nil, resultUrl: nil, assets: nil, attempt: nil)
    }
}
