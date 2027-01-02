import Foundation
import Security

/// 系统 Keychain 的最小读写封装；只用于保存个人出图 API Key，不落盘到普通存储。
enum Keychain {
    private static let service = "com.materialatlas.magicmirror"

    static subscript(key: String) -> String? {
        get {
            var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                        kSecAttrService as String: service,
                                        kSecAttrAccount as String: key,
                                        kSecReturnData as String: true,
                                        kSecMatchLimit as String: kSecMatchLimitOne]
            var result: AnyObject?
            guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
                  let data = result as? Data else { return nil }
            return String(data: data, encoding: .utf8)
        }
        set {
            SecItemDelete([kSecClass as String: kSecClassGenericPassword,
                           kSecAttrService as String: service,
                           kSecAttrAccount as String: key] as CFDictionary)
            guard let value = newValue, let data = value.data(using: .utf8) else { return }
            let add: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                      kSecAttrService as String: service,
                                      kSecAttrAccount as String: key,
                                      kSecValueData as String: data,
                                      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
            SecItemAdd(add as CFDictionary, nil)
        }
    }
}

/// 魔镜 APIClient：覆盖 iOS MVP 所需的搜图 / 看板 / 改图 / 状态接口。
/// 服务器地址在设置页填写，保存在 UserDefaults；个人出图 API Key 保存在 Keychain，不落盘到普通存储。
final class APIClient: ObservableObject {
    static let shared = APIClient()

    @Published var baseURL: URL {
        didSet { UserDefaults.standard.set(baseURL.absoluteString, forKey: "server.baseURL") }
    }
    @Published var personalImageKey: String = "" {
        didSet {
            if personalImageKey.isEmpty { Keychain["personal.image.key"] = nil }
            else { Keychain["personal.image.key"] = personalImageKey }
        }
    }

    private let session: URLSession

    init() {
        let stored = UserDefaults.standard.string(forKey: "server.baseURL") ?? ""
        baseURL = URL(string: stored) ?? URL(string: "http://192.168.1.100:4277")!
        personalImageKey = Keychain["personal.image.key"] ?? ""
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        config.waitsForConnectivity = false
        session = URLSession(configuration: config)
    }

    // MARK: - 基础请求

    struct APIError: Error, LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    private func url(_ path: String) -> URL { baseURL.appendingPathComponent(path) }

    func get<T: Decodable>(_ path: String) async throws -> T {
        let (data, response) = try await session.data(from: url(path))
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw apiError(data) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    @discardableResult
    func post<T: Decodable>(_ path: String, body: some Encodable, personalKey: Bool = false) async throws -> T {
        var request = URLRequest(url: url(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if personalKey, !personalImageKey.isEmpty {
            request.setValue(personalImageKey, forHTTPHeaderField: "x-personal-image-key")
        }
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(status) else { throw apiError(data) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func apiError(_ data: Data) -> APIError {
        let message = (try? JSONDecoder().decode([String: String].self, from: data))?["error"] ?? "请求失败，请确认手机与电脑在同一网络。"
        return APIError(message: message)
    }

    // MARK: - 业务接口

    func health() async throws -> Bool {
        struct Health: Decodable { let status: String }
        let health: Health = try await get("api/health")
        return health.status == "ready"
    }

    func status() async throws -> ServiceStatus { try await get("api/status") }

    /// 提交搜图（202 异步返回 run），随后用 pollSearchRun 轮询。
    func startSearchRun(imageData: Data, query: String) async throws -> SearchRun {
        let body = SearchRunRequest(image: "data:image/jpeg;base64," + imageData.base64EncodedString(), query: query)
        return try await post("api/search/runs", body: body)
    }

    func pollSearchRun(id: String) async throws -> SearchRun { try await get("api/search/runs/\(id)") }

    /// 搜图结果图统一走服务端代理：GET /api/search/runs/{runId}/{paneId}/image/{index}.jpg
    /// 服务端会抓取平台图片并转成 jpeg（含 data: URI 场景），避免平台防盗链导致 iOS 直接加载失败。
    func paneImageURL(runID: String, paneID: String, index: Int) -> URL? {
        url("api/search/runs/\(runID)/\(paneID)/image/\(index).jpg")
    }

    func boards() async throws -> [BoardSummary] {
        struct Response: Decodable { let items: [BoardSummary] }
        let response: Response = try await get("api/boards")
        return response.items
    }

    func board(id: String) async throws -> BoardDetail { try await get("api/boards/\(id)") }

    /// 创建改图任务（reference 与 target 服务端均要求必填）。
    func createEditTask(target: Data, reference: Data, annotation: Data?, brief: String) async throws -> EditTask {
        func dataURL(_ data: Data) -> String {
            "data:image/jpeg;base64," + data.base64EncodedString()
        }
        let body = EditTaskRequest(
            title: "iOS 改图任务",
            request: brief,
            preserve: "保留原图视角、空间结构与未被要求修改的部分。",
            target: dataURL(target),
            reference: dataURL(reference),
            annotation: annotation.map(dataURL)
        )
        return try await post("api/image-edits", body: body)
    }

    /// 发起后台出图（background:true 立即返回 202）；随后用 editTask(id:) 轮询 resultUrl。
    @discardableResult
    func startEditGeneration(id: String) async throws -> EditTask {
        try await post("api/image-edits/\(id)/generate", body: EditGenerateRequest(background: true), personalKey: true)
    }

    func editTask(id: String) async throws -> EditTask { try await get("api/image-edits/\(id)/task.json") }

    /// 改图结果图（相对路径 /api/image-edits/{id}/result.jpg）
    func editAssetURL(_ relativePath: String) -> URL? {
        guard relativePath.hasPrefix("/") else { return nil }
        return URL(string: baseURL.absoluteString.removingSuffix("/") + relativePath)
    }
}
