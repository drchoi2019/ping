import AppKit
import CryptoKit
import WebKit

struct Version: Decodable {
    let version: String
    let build: Int
    let files: [String: String] // name: SHA-256

    static func read(_ folder: URL) -> Version? {
        guard let data = try? Data(contentsOf: folder.appendingPathComponent("version.json")) else { return nil }
        return try? JSONDecoder().decode(Version.self, from: data)
    }
}

// The app ships with the game and replaces it with newer versions published on GitHub Pages.
enum Updater {
    static let source = URL(string: "https://drchoi2019.github.io/ping/")!
    static let bundled = Bundle.main.resourceURL!.appendingPathComponent("web")
    static let downloads = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("PinG/web")

    /// The newest complete version on this Mac.
    static func newest() -> URL {
        let folders = (try? FileManager.default.contentsOfDirectory(at: downloads, includingPropertiesForKeys: nil)) ?? []
        return ([bundled] + folders.filter { Int($0.lastPathComponent) != nil }).max { (Version.read($0)?.build ?? 0) < (Version.read($1)?.build ?? 0) }!
    }

    /// Downloads a newer version. Returns nil if there is none.
    static func fetch() async throws -> Version? {
        func get(_ name: String, _ build: String) async throws -> Data {
            let url = URL(string: "\(name)?b=\(build)", relativeTo: source)!
            let (data, reply) = try await URLSession.shared.data(for: URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
            guard (reply as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            return data
        }
        let list = try await get("version.json", String(Int(Date().timeIntervalSince1970)))
        let new = try JSONDecoder().decode(Version.self, from: list)
        guard new.build > Version.read(newest())?.build ?? 0 else { return nil }

        let files = FileManager.default, work = downloads.appendingPathComponent("part"), done = downloads.appendingPathComponent(String(new.build))
        try? files.removeItem(at: work)
        try files.createDirectory(at: work, withIntermediateDirectories: true)
        for (name, hash) in new.files {
            guard name.range(of: #"^[A-Za-z0-9_-]+\.[a-z0-9]+$"#, options: .regularExpression) != nil else { throw URLError(.badURL) }
            let data = try await get(name, String(new.build))
            guard SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == hash else { throw URLError(.cannotDecodeContentData) }
            try data.write(to: work.appendingPathComponent(name))
        }
        try list.write(to: work.appendingPathComponent("version.json"))
        try? files.removeItem(at: done)
        try files.moveItem(at: work, to: done)
        return new
    }
}

// Serves the game from a fixed origin (ping://game), so saved settings keep working after updates.
final class Files: NSObject, WKURLSchemeHandler {
    var folder = Updater.newest()
    let types = ["html": "text/html", "js": "text/javascript", "png": "image/png"]
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let name = url.lastPathComponent
        let file = folder.appendingPathComponent(name)
        guard let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let type = types[file.pathExtension] ?? "application/octet-stream"
        task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: data.count, textEncodingName: type.hasPrefix("text") ? "utf-8" : nil))
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// No system beep for keys the game does not use.
final class GameWindow: NSWindow {
    override func noResponder(for eventSelector: Selector) {
        if eventSelector != #selector(keyDown(with:)) { super.noResponder(for: eventSelector) }
    }
}

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    let files = Files()
    let pads = Pads()
    var ready: Version? // downloaded, but not running yet

    func applicationDidFinishLaunching(_ note: Notification) {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(files, forURLScheme: "ping")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "update")
        config.userContentController.addUserScript(WKUserScript(source: "window.nativePad = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self

        window = GameWindow(contentRect: NSRect(x: 0, y: 0, width: 620, height: 800),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "PinG"
        window.contentMinSize = NSSize(width: 420, height: 600)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("PinG")
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        web.load(URLRequest(url: URL(string: "ping://game/index.html")!))
        NSApp.activate()
        pads.onPress = { [weak self] name, age in
            guard NSApp.isActive else { return }
            self?.web.evaluateJavaScript("padDown('\(name)', performance.now() - \(age))")
        }
        pads.onRelease = { [weak self] name, age in
            self?.web.evaluateJavaScript("padUp('\(name)', performance.now() - \(age))")
        }
        pads.onChange = { [weak self] _ in self?.showPads() }
        pads.start()
        Task { ready = try? await Updater.fetch(); offer() }
    }

    func showPads() { web.callAsyncJavaScript("padsConnected(names)", arguments: ["names": pads.connected], in: nil, in: .page) }
    func offer() {
        if let ready { web.callAsyncJavaScript("updateReady(version)", arguments: ["version": ready.version], in: nil, in: .page) }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { offer(); showPads() }

    // The UPDATE button in the game
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        ready = nil
        files.folder = Updater.newest()
        web.reload()
    }

    @objc func checkForUpdates(_ sender: Any?) {
        Task {
            let alert = NSAlert()
            do {
                if let new = try await Updater.fetch() { ready = new }
                if let ready {
                    alert.messageText = "PinG \(ready.version) is ready"
                    alert.informativeText = "The game restarts with the new version."
                    alert.addButton(withTitle: "Update")
                    alert.addButton(withTitle: "Later")
                } else {
                    alert.messageText = "PinG is up to date"
                    alert.informativeText = "Version \(Version.read(files.folder)?.version ?? "?")"
                }
            } catch {
                alert.messageText = "Could not check for updates"
                alert.informativeText = error.localizedDescription
            }
            let answer = await alert.beginSheetModal(for: window)
            guard ready != nil else { return }
            if answer == .alertFirstButtonReturn { ready = nil; files.folder = Updater.newest(); web.reload() } else { offer() }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // File chooser for custom music
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.audio]
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }
}

func menu(_ title: String, _ items: [(String, Selector, String)]) -> NSMenuItem {
    let top = NSMenuItem(), sub = NSMenu(title: title)
    for (name, action, key) in items { sub.addItem(withTitle: name, action: action, keyEquivalent: key) }
    top.submenu = sub
    return top
}

let app = NSApplication.shared
let delegate = App()
let bar = NSMenu()
bar.addItem(menu("PinG", [("About PinG", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
                          ("Check for Updates...", #selector(App.checkForUpdates(_:)), ""),
                          ("Hide PinG", #selector(NSApplication.hide(_:)), "h"),
                          ("Quit PinG", #selector(NSApplication.terminate(_:)), "q")]))
bar.addItem(menu("Edit", [("Cut", #selector(NSText.cut(_:)), "x"), ("Copy", #selector(NSText.copy(_:)), "c"),
                          ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")]))
bar.addItem(menu("Window", [("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), ("Close", #selector(NSWindow.performClose(_:)), "w"),
                            ("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f")]))
app.mainMenu = bar
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
