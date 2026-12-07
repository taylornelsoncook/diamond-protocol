import SwiftUI
import WebKit
import SafariServices
import UIKit
import UserNotifications

/// Owns the one web view the app is built around: the family portal at /client (parents, athletes, everyone who signs
/// in), with everything around it that makes it an iPhone app rather than a website: a bridge the pages talk to
/// (window.webkit.messageHandlers.dp), Apple push registration once someone is signed in, links that leave our site
/// opening in Safari, alerts and confirms as native dialogs, file downloads to the share sheet, pull to refresh, swipe
/// back, the camera and microphone for form checks and sprint clips, and an offline screen when there's no signal.
@MainActor
final class WebController: NSObject, ObservableObject {
    static let shared = WebController()

    @Published var isOffline = false
    @Published var isLoading = true
    @Published var signedIn: SessionInfo?
    @Published var external: URL?          // an outside page shown in Safari inside the app (Stripe's card page, a video)
    @Published var showSettings = false
    @Published var tabs: [PortalTab] = []  // the portal's tabs, drawn as a native bar at the bottom
    @Published var currentTab: String?

    struct PortalTab: Equatable, Identifiable { let key: String; let label: String; var id: String { key } }
    struct SessionInfo: Equatable { let kind: String; let name: String; let email: String? }

    let webView: WKWebView
    private var refresh = UIRefreshControl()
    private var lastRequested: URL?
    private var registeredFor: String?
    private var downloads: [WKDownload: URL] = [:]
    var appVersion: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0" }

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()                       // the portal's sign-in cookie lasts across launches
        config.allowsInlineMediaPlayback = true                    // exercise demos play in the card, muted and looping
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "DiamondProtocolApp/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")"
        let content = WKUserContentController()
        config.userContentController = content
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        content.add(WeakHandler(self), name: "dp")
        installBridgeScript()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }   // Safari's Web Inspector on a test build
        #endif
        refresh.tintColor = UIColor(Theme.greenBright)
        refresh.addTarget(self, action: #selector(pulled), for: .valueChanged)
        webView.scrollView.refreshControl = refresh
    }

    var server: URL { SharedStore.server }
    func isOurs(_ url: URL?) -> Bool { url?.host?.lowercased() == server.host?.lowercased() }

    /// window.DPNative on every page and frame: the pages use it to show "App settings", hide what Apple doesn't allow
    /// and stop the phone's notifications at sign-out (pushToken).
    func installBridgeScript() {
        let token = SharedStore.pushToken.map { "'\($0)'" } ?? "null"
        let js = "window.DPNative = { platform: 'ios', version: '\(appVersion)', pushToken: \(token) };"
        webView.configuration.userContentController.removeAllUserScripts()
        webView.configuration.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    }

    // MARK: Loading
    func start() { if webView.url == nil { load(path: "/client") } }
    func load(path: String) {
        guard let url = URL(string: path, relativeTo: server)?.absoluteURL else { return }
        load(url)
    }
    func load(_ url: URL) {
        lastRequested = url
        isLoading = true
        webView.load(URLRequest(url: url))
    }
    /// A tap on a notification, a universal link (/client, /app, /here/<code>), or a scanned door code.
    func open(_ url: URL) {
        if isOurs(url) { load(url) } else if url.scheme == "https" { external = url }
    }
    func retry() {
        isOffline = false
        if let url = lastRequested ?? webView.url { load(url) } else { start() }
    }
    func reload() { if webView.url == nil { start() } else { webView.reload() } }
    @objc private func pulled() { webView.reload(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { self.refresh.endRefreshing() } }

    // MARK: Signed in? (asked after each page loads; registering for push follows the person)
    func checkSession() async {
        guard isOurs(webView.url) else { return }
        let js = "const r = await fetch('/portal/api/session', { credentials: 'same-origin' }); return r.ok ? await r.text() : null;"
        let text = try? await webView.callAsyncJavaScript(js, contentWorld: .page) as? String
        guard let text, let data = text.data(using: .utf8), let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            if signedIn != nil { signedIn = nil; registeredFor = nil }
            return
        }
        let info = SessionInfo(kind: json["kind"] as? String ?? "parent", name: json["name"] as? String ?? "", email: json["email"] as? String)
        if signedIn != info { signedIn = info }
        Onboarding.done = true
        if registeredFor != info.email { PushManager.shared.signedIn() }
    }

    /// Sends this phone's Apple token to the server as the signed-in person (the portal cookie signs the request).
    func registerPush(token: String) async {
        guard signedIn != nil else { return }
        #if DEBUG
        let environment = "sandbox"
        #else
        let environment = "production"
        #endif
        let js = """
        const r = await fetch('/portal/api/native/devices', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, environment, device_name: name }) });
        return r.ok ? await r.text() : null;
        """
        let args: [String: Any] = ["token": token, "environment": environment, "name": UIDevice.current.model]
        if let text = try? await webView.callAsyncJavaScript(js, arguments: args, contentWorld: .page) as? String,
           let data = text.data(using: .utf8), let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let secret = json["secret"] as? String {
            SharedStore.pushSecret = secret
            registeredFor = signedIn?.email
            installBridgeScript()
            _ = try? await webView.evaluateJavaScript("window.DPNative && (window.DPNative.pushToken = '\(token)'); true")
        }
    }

    /// One call to our API with the page's own sign-in; answers the status and the body's text.
    func call(_ method: String, _ path: String, body: [String: Any]? = nil) async -> (Int, String?) {
        let js = """
        const r = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
        return [r.status, await r.text()];
        """
        let args: [String: Any] = ["method": method, "path": path, "body": body ?? NSNull()]
        guard let out = try? await webView.callAsyncJavaScript(js, arguments: args, contentWorld: .page) as? [Any] else { return (0, nil) }
        return ((out.first as? NSNumber)?.intValue ?? 0, out.last as? String)
    }

    func signOut() async {
        if let token = SharedStore.pushToken { _ = await call("DELETE", "/portal/api/native/devices", body: ["token": token]) }
        _ = await call("POST", "/portal/api/logout", body: [:])
        signedIn = nil; registeredFor = nil
        load(path: "/client")
    }

    /// A tap on the native bar: the page switches tab itself (window.dpTab), so the address and history stay the page's.
    func selectTab(_ key: String) {
        guard key.allSatisfy({ $0.isLetter }) else { return }
        currentTab = key
        Haptics.tap("light")
        webView.evaluateJavaScript("window.dpTab && window.dpTab('\(key)')", completionHandler: nil)
    }

    // MARK: The bridge
    fileprivate func received(_ message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "openSettings": showSettings = true
        case "openExternal": if let s = body["url"] as? String, let url = URL(string: s), url.scheme == "https" { UIApplication.shared.open(url) }
        case "haptic": Haptics.tap(body["style"] as? String ?? "light")
        case "signedOut": signedIn = nil; registeredFor = nil; tabs = []; UNUserNotificationCenter.current().setBadgeCount(0) { _ in }
        case "tabs":
            let list = (body["tabs"] as? [[String: Any]] ?? []).compactMap { t -> PortalTab? in
                guard let k = t["key"] as? String, let l = t["label"] as? String else { return nil }
                return PortalTab(key: k, label: l)
            }
            tabs = list
            currentTab = body["current"] as? String
        default: break
        }
    }
}

/// Avoids a retain cycle between the web view's content controller and the controller.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WebController?
    init(_ target: WebController) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        MainActor.assumeIsolated { target?.received(message) }
    }
}

// MARK: - Navigation
extension WebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        switch url.scheme?.lowercased() {
        case "about", "blob", "data": return decisionHandler(.allow)
        case "tel", "mailto", "sms", "webcal", "maps":
            UIApplication.shared.open(url); return decisionHandler(.cancel)
        case "http", "https": break
        default: return decisionHandler(.cancel)
        }
        if isOurs(url) { return decisionHandler(.allow) }
        // Someone else's page: frames inside our pages (a YouTube demo) load in place; a page of its own opens in Safari
        // inside the app (Stripe's card page), and the page behind reloads when it's closed.
        if action.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        external = url
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if !response.canShowMIMEType { return decisionHandler(.download) }
        if let http = response.response as? HTTPURLResponse, let disposition = http.value(forHTTPHeaderField: "Content-Disposition"), disposition.lowercased().hasPrefix("attachment") { return decisionHandler(.download) }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isLoading = false; isOffline = false
        if webView.url?.path.hasPrefix("/client") != true { tabs = [] }   // /join, /start, /app: no portal tabs
        Task { await checkSession() }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    private func failed(_ error: Error) {
        isLoading = false
        let code = (error as NSError).code
        if code == NSURLErrorCancelled { return }
        if [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorTimedOut, NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed, NSURLErrorDataNotAllowed].contains(code) { isOffline = true }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }   // memory pressure: come back where we were
}

// MARK: - Dialogs, new windows, camera and microphone
extension WebController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // target="_blank": our pages open here (terms, privacy, a receipt); anyone else's in Safari.
        if let url = action.request.url { if isOurs(url) { load(url) } else { external = url } }
        return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        Task { await Dialogs.alert(message); completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        Task { completionHandler(await Dialogs.confirm(message)) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        Task { completionHandler(await Dialogs.prompt(prompt, defaultText: defaultText)) }
    }
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(origin.host.lowercased() == server.host?.lowercased() ? .prompt : .deny)   // iOS still asks the person the first time
    }
}

// MARK: - Downloads (Download my data, receipts, program exports): saved, then the share sheet
extension WebController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(suggestedFilename.isEmpty ? "download" : suggestedFilename)
        downloads[download] = url
        completionHandler(url)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: download) else { return }
        Dialogs.share(url)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: download)
        Task { await Dialogs.alert("The download didn't finish. Try again.") }
    }
}

/// Safari inside the app for someone else's page (Stripe's card page, a video link). Closing it reloads ours, so a card
/// saved on Stripe's page shows at once.
struct SafariSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let vc = SFSafariViewController(url: url)
        vc.preferredControlTintColor = UIColor(Theme.greenBright)
        vc.preferredBarTintColor = .black
        vc.dismissButtonStyle = .done
        return vc
    }
    func updateUIViewController(_ vc: SFSafariViewController, context: Context) {}
}

struct WebShell: UIViewRepresentable {
    @ObservedObject var web: WebController
    func makeUIView(context: Context) -> WKWebView { web.webView }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
