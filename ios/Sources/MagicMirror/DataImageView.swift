import SwiftUI

/// 渲染 data:image/... URI（看板的整板图与区域图都是这种格式，AsyncImage 无法加载 data: scheme）。
struct DataImageView: View {
    let dataURI: String?
    var targetHeight: CGFloat

    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                ZStack {
                    Color(.systemGray5)
                    Image(systemName: "photo").foregroundStyle(.tertiary)
                }
            }
        }
        .frame(height: targetHeight)
        .frame(maxWidth: .infinity)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .task(id: dataURI) {
            guard let dataURI, dataURI.hasPrefix("data:image/"),
                  let comma = dataURI.firstIndex(of: ","),
                  let data = Data(base64Encoded: String(dataURI[dataURI.index(after: comma)...])) else {
                image = nil
                return
            }
            image = UIImage(data: data)
        }
    }
}
