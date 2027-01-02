import SwiftUI
import PhotosUI
import UIKit

/// 从 PhotosPickerItem 读取并压缩为 JPEG；最长边不超过 maxSide，保证小于服务端 8MB 限制。
enum ImageCompressor {
    static func jpegData(from item: PhotosPickerItem, maxSide: CGFloat, quality: CGFloat) async -> Data? {
        guard let data = try? await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data) else { return nil }
        let scale = min(1, maxSide / max(image.size.width, image.size.height))
        let resized = UIGraphicsImageRenderer(size: CGSize(width: image.size.width * scale,
                                                           height: image.size.height * scale)).image { _ in
            image.draw(in: CGRect(origin: .zero, size: CGSize(width: image.size.width * scale,
                                                              height: image.size.height * scale)))
        }
        return resized.jpegData(compressionQuality: quality)
    }
}
