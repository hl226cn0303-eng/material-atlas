import SwiftUI

@main
struct MagicMirrorApp: App {
    var body: some Scene {
        WindowGroup {
            TabView {
                SearchView()
                    .tabItem { Label("搜图", systemImage: "magnifyingglass") }
                BoardsView()
                    .tabItem { Label("看板", systemImage: "square.grid.2x2") }
                EditView()
                    .tabItem { Label("改图", systemImage: "wand.and.stars") }
                SettingsView()
                    .tabItem { Label("设置", systemImage: "gearshape") }
            }
        }
    }
}
