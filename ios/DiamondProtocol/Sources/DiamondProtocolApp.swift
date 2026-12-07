import SwiftUI
import UserNotifications

/// Diamond Protocol for families: parents and athletes sign in once and have everything (workouts, booking, progress,
/// payments, the team feed) with notifications, Face ID, a door check-in scanner and an offline screen around it.
@main
struct DiamondProtocolApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var web = WebController.shared
    @StateObject private var lock = AppLock.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(web)
                .environmentObject(lock)
                .preferredColorScheme(.dark)
                .tint(Theme.greenBright)
                .onOpenURL { web.open($0) }   // universal links: /client, /app, /here/<code>
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in if let url = activity.webpageURL { web.open(url) } }
        }
        .onChange(of: phase) { _, now in
            lock.phaseChanged(now)
            if now == .active { UNUserNotificationCenter.current().setBadgeCount(0) { _ in } }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        NetworkWatch.shared.start()
        // Home-screen quick action (press and hold the icon).
        application.shortcutItems = [UIApplicationShortcutItem(type: "checkin", localizedTitle: "Check in at the door", localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: "qrcode.viewfinder"))]
        return true
    }
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        if let item = options.shortcutItem { Task { @MainActor in Shortcuts.handle(item) } }
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in await PushManager.shared.gotToken(token) }
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("Push registration failed: \(error.localizedDescription)")
    }
    // A notification while the app is open: show it as a banner anyway.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound, .badge])
    }
    // A tap: open where it points (the extension put the address in userInfo["url"]).
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let path = response.notification.request.content.userInfo["url"] as? String ?? "/client"
        Task { @MainActor in
            if let url = URL(string: path, relativeTo: SharedStore.server)?.absoluteURL { WebController.shared.open(url) }
            completionHandler()
        }
    }
}

final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        Task { @MainActor in Shortcuts.handle(shortcutItem); completionHandler(true) }
    }
}

@MainActor
enum Shortcuts {
    static func handle(_ item: UIApplicationShortcutItem) {
        if item.type == "checkin" { Scanner.shared.isShowing = true }
    }
}
