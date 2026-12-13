import UIKit
import UserNotifications

/// Apple push for whoever is signed in. Asked once someone signs in (never at first launch, so the question makes sense),
/// then the token goes to our server with the portal's sign-in. Nothing personal travels through Apple: the server
/// pushes "You have a new notification" and the notification extension fetches the words.
@MainActor
final class PushManager: ObservableObject {
    static let shared = PushManager()
    @Published var status: UNAuthorizationStatus = .notDetermined
    /// A plain reason shown once before iOS asks (Apple 4.5.4): "Not now" never blocks anything, and App settings keep
    /// a Turn on notifications row for later.
    @Published var askReason = false
    private var asked = false

    func refreshStatus() async { status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }

    func signedIn() {
        Task {
            await refreshStatus()
            switch status {
            case .notDetermined:
                if !asked { asked = true; askReason = true }
            case .authorized, .provisional, .ephemeral:
                UIApplication.shared.registerForRemoteNotifications()   // the token can change; the server keeps the newest
            default: break
            }
        }
    }
    /// "Turn on" on the reason, or the Turn on notifications row in App settings: now iOS asks.
    func requestNow() {
        askReason = false
        Task {
            let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])) ?? false
            await refreshStatus()
            if granted { UIApplication.shared.registerForRemoteNotifications() }
        }
    }
    func gotToken(_ token: String) async {
        SharedStore.pushToken = token
        await WebController.shared.registerPush(token: token)
    }
    /// Notifications were turned off in iOS Settings: only iOS Settings can turn them back on.
    func openSystemSettings() {
        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
    }
}
