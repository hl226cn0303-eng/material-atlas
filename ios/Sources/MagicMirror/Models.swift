import Foundation

// 服务器返回结构的最小 Codable 模型；字段全部可选，解析失败不崩溃。
struct ServiceStatus: Codable {
    var caseCount: Int?
    var materials: [Material]?
    var scenes: [Option]?
    var styles: [Option]?
    struct Material: Codable { var id: String; var name: String }
    struct Option: Codable { var id: String; var name: String }
}

struct SearchRun: Codable {
    var id: String
    var state: String?
    var panes: [Pane]?
    struct Pane: Codable {
        var id: String
        var name: String?
        var state: String?
        var message: String?
        var imageSubmitted: Bool?
        var url: String?
        var items: [Item]?
        struct Item: Codable {
            var title: String?
            var url: String?
            var image: String?   // 相对路径 /api/search/runs/.../image/N.jpg
        }
    }
}

struct BoardSummary: Codable {
    var id: String
    var title: String
    var updatedAt: String
    var regionCount: Int?
    var caseCount: Int?
}

struct BoardDetail: Codable {
    var id: String
    var title: String
    var updatedAt: String
    var brief: String?
    var image: String?
    var regions: [Region]?
    struct Region: Codable {
        var id: String
        var name: String?
        var materialId: String?
        var image: String?
        var note: String?
        var confirmed: Bool?
    }
}

struct EditTask: Codable {
    var id: String
    var state: String?
    var message: String?
    var assets: [String: String]?
}

// MARK: - 请求体

struct SearchRunRequest: Encodable {
    var image: String   // data:image/jpeg;base64,...
    var query: String
}

struct EditTaskRequest: Encodable {
    var title: String
    var request: String
    var preserve: String
    var target: String
    var reference: String?
    var annotation: String?
}
