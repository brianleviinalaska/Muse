// Mac-and-chOSWindow — the native Mac-and-chOS app window.
//
// Brian asked for Mac-and-chOS to open as its own app rather than in
// Chrome. This small WKWebView wrapper is that window: it lives
// inside Mac-and-chOS.app (Contents/MacOS/Mac-and-chOSWindow), shows
// the desktop from the local server at 127.0.0.1:5181 with the
// Mac-and-chOS title and logo, gets its own Dock icon and running
// dot, and is a real resizable/fullscreen window — no browser tab,
// no address bar.
//
// The launcher script (Contents/MacOS/Mac-and-chOS) starts/attaches
// the local server exactly as before, then launches this wrapper.
// The wrapper is compiled on Brian's Mac on first launch with the
// install-free swiftc from Apple's Command Line Tools (the same
// pattern as the Bluetooth/window-capture helpers), so no prebuilt
// binary has to be trusted or notarized; if swiftc is missing the
// launcher says so and falls back to the browser for that launch.
//
// Behavior:
// - Single instance: launching again focuses the existing window.
// - External links (and window.open popups like Spotify sign-in)
//   open in the default browser; the desktop itself stays here.
// - Quit (Cmd-Q / close) closes the window and keeps the local
//   server running so reopening is instant, matching the old
//   browser behavior. "Quit and Stop Server" in the app menu also
//   stops the launch-agent server.
// - The window frame is remembered between launches.

import Cocoa
import Darwin
import WebKit

let desktopURL = URL(string: "http://127.0.0.1:5181/")!
let bundleID = "com.brianleviinalaska.mac-and-chos"
let serverLabel = "com.brianleviinalaska.mac-and-chos.server"
let focusNotification = Notification.Name(
    "com.brianleviinalaska.mac-and-chos.focus-window")

func pidFileURL() -> URL {
    let caches = FileManager.default.urls(
        for: .cachesDirectory, in: .userDomainMask).first
        ?? URL(fileURLWithPath: NSTemporaryDirectory())
    return caches
        .appendingPathComponent("Mac-and-chOS", isDirectory: true)
        .appendingPathComponent("window.pid")
}

final class AppDelegate: NSObject, NSApplicationDelegate,
    WKNavigationDelegate, WKUIDelegate {

    var window: NSWindow?
    var webView: WKWebView?
    var loadAttempts = 0

    // MARK: - Single instance

    func applicationWillFinishLaunching(_ notification: Notification) {
        // Another wrapper already open (same bundle, window binary)?
        let others = NSRunningApplication
            .runningApplications(withBundleIdentifier: bundleID)
            .filter {
                $0.processIdentifier != ProcessInfo.processInfo.processIdentifier
                    && $0.executableURL?.lastPathComponent == "Mac-and-chOSWindow"
            }
        if let other = others.first {
            focusExisting(other)
            exit(0)
        }
        // Fallback when this binary runs from Application Support
        // (bundle not writable): a pid file names the live window.
        if let text = try? String(contentsOf: pidFileURL(), encoding: .utf8),
           let pid = Int32(text.trimmingCharacters(in: .whitespacesAndNewlines)),
           pid != ProcessInfo.processInfo.processIdentifier,
           let other = NSRunningApplication(processIdentifier: pid),
           !other.isTerminated {
            focusExisting(other)
            exit(0)
        }
    }

    func focusExisting(_ other: NSRunningApplication) {
        DistributedNotificationCenter.default().postNotificationName(
            focusNotification, object: nil, userInfo: nil,
            deliverImmediately: true)
        other.activate(options: [.activateAllWindows])
    }

    @objc func focusWindow() {
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
    }

    func applicationShouldHandleReopen(
        _ sender: NSApplication, hasVisibleWindows flag: Bool
    ) -> Bool {
        focusWindow()
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(
        _ sender: NSApplication
    ) -> Bool {
        true
    }

    func applicationWillTerminate(_ notification: Notification) {
        try? FileManager.default.removeItem(at: pidFileURL())
    }

    // MARK: - Launch

    func applicationDidFinishLaunching(_ notification: Notification) {
        ProcessInfo.processInfo.processName = "Mac-and-chOS"
        installIcon()
        installMenus()
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(focusWindow),
            name: focusNotification, object: nil)

        let pidFile = pidFileURL()
        try? FileManager.default.createDirectory(
            at: pidFile.deletingLastPathComponent(),
            withIntermediateDirectories: true)
        try? "\(ProcessInfo.processInfo.processIdentifier)"
            .write(to: pidFile, atomically: true, encoding: .utf8)

        let config = WKWebViewConfiguration()
        // Persistent store: the desktop login/files survive relaunch,
        // in this app's own storage rather than Chrome's.
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsAirPlayForMediaPlayback = true
        config.applicationNameForUserAgent = "Mac-and-chOS/1.0"

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        self.webView = webView

        let visible = NSScreen.main?.visibleFrame
            ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(
            width: min(1440, visible.width * 0.94),
            height: min(900, visible.height * 0.94))
        let window = NSWindow(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Mac-and-chOS"
        window.minSize = NSSize(width: 860, height: 560)
        window.collectionBehavior = [.fullScreenPrimary]
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        if !window.setFrameUsingName("Mac-and-chOSWindow") {
            window.center()
        }
        window.setFrameAutosaveName("Mac-and-chOSWindow")
        window.contentView = webView
        webView.frame = window.contentView?.bounds ?? .zero
        webView.autoresizingMask = [.width, .height]
        self.window = window

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        loadDesktop()
    }

    func installIcon() {
        var candidates: [String] = []
        if let env = ProcessInfo.processInfo.environment["MAC_AND_CHOS_ICON"] {
            candidates.append(env)
        }
        if let bundled = Bundle.main.path(forResource: "AppIcon", ofType: "icns") {
            candidates.append(bundled)
        }
        // Executable in Contents/MacOS -> ../Resources/AppIcon.icns
        let exeDir = URL(fileURLWithPath: CommandLine.arguments[0])
            .deletingLastPathComponent()
        candidates.append(
            exeDir.deletingLastPathComponent()
                .appendingPathComponent("Resources/AppIcon.icns").path)
        candidates.append(
            NSHomeDirectory()
                + "/Library/Application Support/Mac-and-chOS/app/dist/mac-and-chos-logo-512.png")
        for path in candidates {
            if let image = NSImage(contentsOfFile: path) {
                NSApp.applicationIconImage = image
                return
            }
        }
    }

    // MARK: - Menus

    func item(
        _ title: String, _ action: Selector?, _ key: String,
        _ modifiers: NSEvent.ModifierFlags = [.command]
    ) -> NSMenuItem {
        let entry = NSMenuItem(title: title, action: action, keyEquivalent: key)
        entry.keyEquivalentModifierMask = modifiers
        return entry
    }

    func installMenus() {
        let mainMenu = NSMenu()

        let appMenu = NSMenu()
        appMenu.addItem(item(
            "About Mac-and-chOS",
            #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""))
        appMenu.addItem(.separator())
        appMenu.addItem(item(
            "Hide Mac-and-chOS", #selector(NSApplication.hide(_:)), "h"))
        appMenu.addItem(item(
            "Hide Others",
            #selector(NSApplication.hideOtherApplications(_:)), "h",
            [.command, .option]))
        appMenu.addItem(item(
            "Show All", #selector(NSApplication.unhideAllApplications(_:)), ""))
        appMenu.addItem(.separator())
        let quitAndStop = item(
            "Quit and Stop Server", #selector(quitAndStopServer), "")
        quitAndStop.target = self
        appMenu.addItem(quitAndStop)
        appMenu.addItem(item(
            "Quit Mac-and-chOS", #selector(NSApplication.terminate(_:)), "q"))
        let appItem = NSMenuItem()
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // Edit menu so Cmd-C/V/X/A and undo work in desktop fields.
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(item("Undo", Selector(("undo:")), "z"))
        editMenu.addItem(item(
            "Redo", Selector(("redo:")), "z", [.command, .shift]))
        editMenu.addItem(.separator())
        editMenu.addItem(item("Cut", Selector(("cut:")), "x"))
        editMenu.addItem(item("Copy", Selector(("copy:")), "c"))
        editMenu.addItem(item("Paste", Selector(("paste:")), "v"))
        editMenu.addItem(item("Select All", Selector(("selectAll:")), "a"))
        let editItem = NSMenuItem()
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        let viewMenu = NSMenu(title: "View")
        let reload = item("Reload Desktop", #selector(reloadDesktop), "r")
        reload.target = self
        viewMenu.addItem(reload)
        viewMenu.addItem(.separator())
        viewMenu.addItem(item(
            "Enter Full Screen",
            #selector(NSWindow.toggleFullScreen(_:)), "f",
            [.command, .control]))
        let viewItem = NSMenuItem()
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(item(
            "Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"))
        windowMenu.addItem(item(
            "Zoom", #selector(NSWindow.performZoom(_:)), ""))
        windowMenu.addItem(.separator())
        windowMenu.addItem(item(
            "Bring All to Front",
            #selector(NSApplication.arrangeInFront(_:)), ""))
        let windowItem = NSMenuItem()
        windowItem.submenu = windowMenu
        mainMenu.addItem(windowItem)
        NSApp.windowsMenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc func reloadDesktop() {
        loadAttempts = 0
        loadDesktop()
    }

    @objc func quitAndStopServer() {
        // Stop the launch-agent server, then quit the window. A
        // server started some other way (START.command) is left
        // alone — its Terminal window owns it.
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        task.arguments = [
            "bootout",
            "gui/\(getuid())/\(serverLabel)",
        ]
        try? task.run()
        task.waitUntilExit()
        NSApp.terminate(nil)
    }

    // MARK: - Loading the desktop

    func loadDesktop() {
        webView?.load(URLRequest(url: desktopURL))
    }

    func webView(
        _ webView: WKWebView, didFinish navigation: WKNavigation!
    ) {
        loadAttempts = 0
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        retryOrAlert(error)
    }

    func webView(
        _ webView: WKWebView, didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        retryOrAlert(error)
    }

    func retryOrAlert(_ error: Error) {
        // The launcher waits for the server before opening us, but a
        // slow first start can still race; retry for ~10 seconds.
        loadAttempts += 1
        if loadAttempts <= 20 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                [weak self] in
                self?.loadDesktop()
            }
            return
        }
        let alert = NSAlert()
        alert.messageText = "Mac-and-chOS could not reach its desktop"
        alert.informativeText =
            "The local Mac-and-chOS server at 127.0.0.1:5181 is not "
            + "answering (\(error.localizedDescription)). Click the "
            + "Mac-and-chOS Dock icon again to restart it, or check "
            + "~/Library/Logs/Mac-and-chOS.log."
        alert.addButton(withTitle: "Try Again")
        alert.addButton(withTitle: "Open in Browser")
        alert.addButton(withTitle: "Quit")
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            loadAttempts = 0
            loadDesktop()
        case .alertSecondButtonReturn:
            NSWorkspace.shared.open(desktopURL)
        default:
            NSApp.terminate(nil)
        }
    }

    // MARK: - Navigation policy

    func isDesktopURL(_ url: URL) -> Bool {
        url.host == "127.0.0.1" || url.host == "localhost"
            || url.scheme == "about" || url.scheme == "data"
            || url.scheme == "blob"
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        if isDesktopURL(url) {
            decisionHandler(.allow)
            return
        }
        // A top-level jump away from the desktop (a real external
        // link) belongs in the default browser, not trapped in the
        // app window. Subframes (the desktop's own Safari app) load
        // in place, as they did in Chrome.
        if navigationAction.targetFrame?.isMainFrame == true {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // window.open: desktop pages load here; external popups
        // (Spotify sign-in and friends) go to the default browser,
        // whose redirect back to 127.0.0.1 still reaches the server.
        if let url = navigationAction.request.url {
            if isDesktopURL(url) {
                webView.load(URLRequest(url: url))
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
