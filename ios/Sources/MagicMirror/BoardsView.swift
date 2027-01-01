import SwiftUI

/// 团队看板：列出共享看板，点开查看概要与区域材料方向。
struct BoardsView: View {
    @State private var boards: [BoardSummary] = []
    @State private var message = ""

    var body: some View {
        NavigationStack {
            List {
                if !message.isEmpty { Text(message).font(.footnote).foregroundStyle(.secondary) }
                ForEach(boards, id: \.id) { board in
                    NavigationLink(value: board.id) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(board.title).font(.headline)
                            Text("\(board.regionCount ?? 0) 项材料方向 · \(board.caseCount ?? 0) 张案例")
                                .font(.caption).foregroundStyle(.secondary)
                            Text(board.updatedAt).font(.caption2).foregroundStyle(.tertiary)
                        }
                    }
                }
            }
            .navigationTitle("项目看板")
            .navigationDestination(for: String.self) { id in
                BoardDetailView(boardID: id)
            }
            .task { await reload() }
            .refreshable { await reload() }
        }
    }

    private func reload() async {
        do { boards = try await APIClient.shared.boards() }
        catch { message = error.localizedDescription }
    }
}

struct BoardDetailView: View {
    let boardID: String
    @State private var board: BoardDetail?
    @State private var message = ""

    var body: some View {
        ScrollView {
            if let board {
                VStack(alignment: .leading, spacing: 16) {
                    Text(board.brief ?? "").font(.callout).foregroundStyle(.secondary)
                    ForEach(board.regions ?? [], id: \.id) { region in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(region.name ?? "未命名区域").font(.headline)
                                Spacer()
                                if region.confirmed == true {
                                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                                }
                            }
                            if let image = region.image, let base = APIClient.shared.baseURL.absoluteString.removingSuffix("/") {
                                AsyncImage(url: URL(string: base + image)) { phase in
                                    phase.image?.resizable().scaledToFill()
                                }
                                .frame(height: 160).clipShape(RoundedRectangle(cornerRadius: 12))
                            }
                            Text(region.note ?? "").font(.caption).foregroundStyle(.secondary)
                        }
                        .padding()
                        .background(.quaternary.opacity(0.4), in: RoundedRectangle(cornerRadius: 14))
                    }
                }
                .padding()
            } else if !message.isEmpty {
                Text(message).padding()
            } else {
                ProgressView().padding()
            }
        }
        .navigationTitle(board?.title ?? "看板")
        .task { await load() }
    }

    private func load() async {
        do { board = try await APIClient.shared.board(id: boardID) }
        catch { message = error.localizedDescription }
    }
}
