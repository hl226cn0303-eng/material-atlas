import Foundation

// 服务器返回结构的最小 Codable 模型；未列出的字段会被忽略，字段全部可选，解析失败不崩溃。
// 字段名与服务端逐一对齐（server.mjs / lib/search-browser.mjs / lib/image-edits.mjs）。

struct ServiceStatus: Codable {
    var caseCount: Int?
    var materials: [Material]?
    var scenes: [Option]?
    var styles: [Option]?
    struct Material: Codable { var id: String; var name: String }
    struct Option: Codable { var id: String; var name: String }
}

/// GET /api/search/runs/{id} 返回（getRun）：{id, createdAt, state, panes:[publicPane]}
struct SearchRun: Codable {
    var id: String
    var createdAt: Double?
    var state: String?          // run 级：running / settled
    var panes: [Pane]?
    struct Pane: Codable {
        var id: String          // 平台 id：pinterest / huaban / baidu / google
        var name: String?
        var state: String?      // queued/opening/searching/ready/keyword/blocked/login_required/needs_upload/unconfirmed/error
        var message: String?
        var imageSubmitted: Bool?
        var resultConfirmed: Bool?
        var externalLink: String?
        var url: String?
        var items: [Item]?
        struct Item: Codable {
            var title: String?
            var url: String?
            var image: String?  // 平台抓到的绝对 https 地址或 data: URI；iOS 统一走服务端代理路由取图
        }
    }
}

/// GET /api/boards 返回 {items:[...]}，每项为看板摘要
struct BoardSummary: Codable {
    var id: String
    var title: String
    var updatedAt: String
    var regionCount: Int?
    var caseCount: Int?
}

/// GET /api/boards/{id} 返回看板全量 JSON（safeBoard 产物）
struct BoardDetail: Codable {
    var id: String
    var title: String
    var updatedAt: String?
    var brief: String?
    var image: String?          // data:image/... 或 null
    var regions: [Region]?
    struct Region: Codable {
        var id: String
        var name: String?
        var materialId: String?
        var image: String?      // data:image/... 或 null
        var note: String?
        var confirmed: Bool?
    }
}

/// POST /api/image-edits 与 task.json 返回 publicTask：{id, status, title, inputs, assets, resultUrl, attempt}
struct EditTask: Codable {
    var id: String
    var status: String?         // prepared / generating / generated / failed
    var title: String?
    var resultUrl: String?      // 出图成功后的相对路径 /api/image-edits/{id}/result.jpg
    var assets: [String: String]?   // key 为输入角色：target / reference / annotation
    var attempt: Attempt?
    struct Attempt: Codable {
        var state: String?      // running / complete / failed
        var message: String?
        var model: String?
    }
}

// MARK: - 请求体

struct SearchRunRequest: Encodable {
    var image: String   // data:image/jpeg;base64,...
    var query: String
}

/// 服务端要求 reference 与 target 同时提供（lib/image-edits.mjs create 校验）
struct EditTaskRequest: Encodable {
    var title: String
    var request: String
    var preserve: String
    var target: String      // data:image/jpeg;base64,...
    var reference: String   // data:image/jpeg;base64,...（必填）
    var annotation: String?
}

/// POST /api/image-edits/{id}/generate 请求体；background:true 时立即返回 202 并轮询
struct EditGenerateRequest: Encodable {
    var background: Bool
}
