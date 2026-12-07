import UIKit
import UserNotifications

/// Apple push for whoever is signed in. Asked once someone signs in (never at first launch, so the question makes sense),
/// then the token goes to our server with the portal's sign-in. Nothing personal travels through Apple: the server
/// pushes "You have a new notification" and the notification extension fetches the words.
@MainActor
final class PushManager: ObservableObject {
    static let shared = PushManager()
    @Published var status: UNAuthorizationStatus = .notDetermined

    func refreshStatus() async { status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }

    func signedIn() {
        Task {
            await refreshStatus()
            switch status {
            case .notDetermined:
                let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound])) ?? false
                await refreshStatus()
                if granted { UIApplication.shared.registerForRemoteNotifications() }
            case .authorized, .provisional, .ephemeral:
                UIApplication.shared.registerForRemoteNotifications()   // the token can change; the server keeps the newest
            default: break
            }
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
