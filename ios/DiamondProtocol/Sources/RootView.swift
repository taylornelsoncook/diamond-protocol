import SwiftUI

/// The first screen someone sees once (what the app does, sign in or create a family account), then the portal itself
/// with the offline screen, the lock, App settings and the door scanner around it.
struct RootView: View {
    @EnvironmentObject var web: WebController
    @EnvironmentObject var lock: AppLock
    @ObservedObject var scanner = Scanner.shared
    @ObservedObject var push = PushManager.shared
    @State private var welcome = !Onboarding.done

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                WebShell(web: web)
                if !web.tabs.isEmpty && !web.isOffline { NativeTabBar(tabs: web.tabs, current: web.currentTab) { web.selectTab($0) } }
            }
            .opacity(web.isLoading && web.webView.url == nil ? 0 : 1)
            if web.isLoading && web.webView.url == nil { Splash() }
            if web.isOffline { OfflineView() }
            if welcome { WelcomeView(done: { path in Onboarding.done = true; welcome = false; web.load(path: path) }).transition(.opacity) }
            if lock.enabled && (lock.locked || lock.covered) { LockView().transition(.opacity) }
        }
        .animation(.easeInOut(duration: 0.2), value: welcome)
        .onAppear { web.start() }
        .alert("Turn on notifications?", isPresented: $push.askReason) {
            Button("Turn on") { push.requestNow() }
            Button("Not now", role: .cancel) {}
        } message: {
            Text("Session reminders, schedule changes, waitlist spots and messages from your coach come through notifications. We don't send ads. You can change this any time in App settings.")
        }
        .sheet(isPresented: $web.showSettings) { SettingsView().environmentObject(web).environmentObject(lock) }
        .sheet(isPresented: $scanner.isShowing) { ScannerSheet().environmentObject(web) }
        .sheet(item: Binding(get: { web.external.map(ExternalPage.init) }, set: { if $0 == nil { web.external = nil; web.reload() } })) { page in
            SafariSheet(url: page.url).ignoresSafeArea()
        }
        .overlay(alignment: .topTrailing) {
            // Before anyone signs in, App settings sit in the corner (the testing server switch, Face ID). Once signed in
            // they're on the Family tab (parents) or the Profile tab (athletes), where they don't cover the page.
            if !welcome && web.signedIn == nil && !web.isLoading && !(lock.enabled && lock.locked) {
                Button { web.showSettings = true } label: {
                    Image(systemName: "gearshape.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.muted)
                        .frame(width: 34, height: 34).background(Theme.surface.opacity(0.9), in: Circle())
                }
                .accessibilityLabel("App settings")
                .padding(.trailing, 10).padding(.top, 4)
            }
        }
    }
}

/// The portal's own tabs (Home, Book, Progress, Programs, Family), drawn natively at the bottom so the app feels like
/// an iPhone app; the page hides its web tab bar inside the app (html.dp-native) and switches when a tab is tapped.
private struct NativeTabBar: View {
    let tabs: [WebController.PortalTab]
    let current: String?
    let pick: (String) -> Void

    static func symbol(_ key: String) -> String {
        switch key {
        case "home": return "house.fill"
        case "book": return "calendar"
        case "progress": return "chart.line.uptrend.xyaxis"
        case "programs": return "list.bullet.rectangle"
        case "family": return "person.2.fill"
        case "profile": return "person.crop.circle"
        default: return "circle.grid.2x2"
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            Rectangle().fill(Theme.line).frame(height: 0.5)
            HStack(spacing: 0) {
                ForEach(tabs) { tab in
                    let on = tab.key == current
                    Button { pick(tab.key) } label: {
                        VStack(spacing: 3) {
                            Image(systemName: Self.symbol(tab.key)).font(.system(size: 19, weight: .semibold))
                            Text(tab.label).font(.system(size: 10, weight: .medium)).lineLimit(1)
                        }
                        .frame(maxWidth: .infinity).padding(.top, 7).padding(.bottom, 3)
                        .foregroundStyle(on ? Theme.greenBright : Theme.muted)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(tab.label)
                    .accessibilityAddTraits(on ? [.isSelected] : [])
                }
            }
        }
        .background(Theme.ground.ignoresSafeArea(edges: .bottom))
    }
}

private struct ExternalPage: Identifiable { let url: URL; var id: String { url.absoluteString } }

enum Onboarding {
    static var done: Bool {
        get { UserDefaults.standard.bool(forKey: "onboarded") }
        set { UserDefaults.standard.set(newValue, forKey: "onboarded") }
    }
}

private struct Splash: View {
    var body: some View {
        VStack(spacing: 18) {
            Image("Mark").resizable().scaledToFit().frame(width: 96, height: 96)
            ProgressView().tint(Theme.greenBright)
        }
    }
}

struct OfflineView: View {
    @EnvironmentObject var web: WebController
    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            Image(systemName: "wifi.slash").font(.system(size: 44)).foregroundStyle(Theme.muted)
            Text("You're offline").font(Theme.display(28)).foregroundStyle(Theme.steel)
            Text("Sets you already logged are saved on this phone and send on their own once you're back online.")
                .font(.callout).foregroundStyle(Theme.muted).multilineTextAlignment(.center).padding(.horizontal, 32)
            Button("Try again") { web.retry() }.buttonStyle(PrimaryButton()).padding(.horizontal, 32)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
        .onReceive(NotificationCenter.default.publisher(for: .networkBack)) { _ in web.retry() }
    }
}

private struct WelcomeView: View {
    let done: (String) -> Void
    @State private var page = 0
    private let pages: [(String, String, String)] = [
        ("figure.strengthtraining.traditional", "Your training, in your pocket", "Today's workout with demos and your coach's cues. Log every set in a tap, even with no signal."),
        ("calendar.badge.checkmark", "Book, check in, done", "Book classes and sessions, scan the code at the door to check in, and see what's coming up."),
        ("chart.line.uptrend.xyaxis", "See the progress", "Test results, maxes, sprint reps and your coach's notes. Parents see every athlete in the family.")
    ]
    var body: some View {
        VStack(spacing: 0) {
            Image("Mark").resizable().scaledToFit().frame(width: 64, height: 64).padding(.top, 28)
            TabView(selection: $page) {
                ForEach(pages.indices, id: \.self) { i in
                    VStack(spacing: 16) {
                        Image(systemName: pages[i].0).font(.system(size: 64)).foregroundStyle(Theme.greenBright)
                        Text(pages[i].1).font(Theme.display(30)).foregroundStyle(Theme.steel).multilineTextAlignment(.center)
                        Text(pages[i].2).font(.body).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    }
                    .padding(.horizontal, 32).tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .always))
            VStack(spacing: 12) {
                Button("Sign in") { done("/client") }.buttonStyle(PrimaryButton())
                Button("Create a family account") { done("/join") }.buttonStyle(SecondaryButton())
                Button("New here? Ask about training") { done("/start") }.font(.subheadline).foregroundStyle(Theme.greenBright).padding(.top, 4)
            }
            .padding(.horizontal, 24).padding(.bottom, 28)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
    }
}
