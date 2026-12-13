import SwiftUI
import WebKit
import SafariServices

/// The whole coach dashboard (Schedule, Programs, the builder, Sprint, Leads...) inside the app, already signed in with
/// the app's own sign-in, so a coach has everything on the phone: the native tabs for the quick jobs at the counter and
/// on the floor, this one for the rest.
struct DashboardView: View {
    @State private var external: URL?
    var body: some View {
        NavigationStack {
            DashboardWeb(external: $external)
                .ignoresSafeArea(edges: .bottom)
                .background(Color.black)
                .navigationTitle("Dashboard").navigationBarTitleDisplayMode(.inline)
                .sheet(item: Binding(get: { external.map(Page.init) }, set: { if $0 == nil { external = nil } })) { SafariView(url: $0.url).ignoresSafeArea() }
        }
    }
    private struct Page: Identifiable { let url: URL; var id: String { url.absoluteString } }
}

private struct DashboardWeb: UIViewRepresentable {
    @Binding var external: URL?
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "DiamondCoachApp/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")"
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false; web.backgroundColor = .black
        let base = API.shared.baseURL
        // The app's bearer token is a dashboard session too: hand it to the web view as the dashboard's cookie.
        if let token = API.shared.token, let host = base.host,
           let cookie = HTTPCookie(properties: [.name: "dp_session", .value: token, .domain: host, .path: "/", .secure: base.scheme == "https" ? "TRUE" : "FALSE", .init("HttpOnly"): "TRUE", .expires: Date().addingTimeInterval(90 * 86400)]) {
            config.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(URLRequest(url: base)) }
        } else { web.load(URLRequest(url: base)) }
        return web
    }
    func updateUIView(_ view: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let parent: DashboardWeb
        init(_ parent: DashboardWeb) { self.parent = parent }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if ["tel", "mailto", "sms"].contains(url.scheme ?? "") { UIApplication.shared.open(url); return decisionHandler(.cancel) }
            if url.host == API.shared.baseURL.host || action.targetFrame?.isMainFrame == false || url.scheme == "about" || url.scheme == "blob" { return decisionHandler(.allow) }
            parent.external = url
            decisionHandler(.cancel)
        }
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { if url.host == API.shared.baseURL.host { webView.load(URLRequest(url: url)) } else { parent.external = url } }
            return nil
        }
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            present(message, actions: [("OK", .default, completionHandler)], cancel: completionHandler)
        }
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            present(message, actions: [("Cancel", .cancel, { completionHandler(false) }), ("OK", .default, { completionHandler(true) })], cancel: { completionHandler(false) })
        }
        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            a.addTextField { $0.text = defaultText }
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text ?? "") })
            guard let top = Self.top() else { return completionHandler(nil) }
            top.present(a, animated: true)
        }
        private func present(_ message: String, actions: [(String, UIAlertAction.Style, () -> Void)], cancel: @escaping () -> Void) {
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            for (title, style, run) in actions { a.addAction(UIAlertAction(title: title, style: style) { _ in run() }) }
            guard let top = Self.top() else { return cancel() }
            top.present(a, animated: true)
        }
        static func top() -> UIViewController? {
            var vc = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first?.windows.first { $0.isKeyWindow }?.rootViewController
            while let next = vc?.presentedViewController { vc = next }
            return vc
        }
    }
}

private struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ vc: SFSafariViewController, context: Context) {}
}
