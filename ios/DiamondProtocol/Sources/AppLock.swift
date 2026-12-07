import SwiftUI
import LocalAuthentication

/// Face ID (or Touch ID, or the phone's passcode) before the app opens, when the person turns it on in App settings.
/// It asks again after the app has been away for 5 minutes, and hides the screen in the app switcher meanwhile.
@MainActor
final class AppLock: ObservableObject {
    static let shared = AppLock()
    @Published var locked: Bool
    @Published var covered = false
    var enabled: Bool {
        get { UserDefaults.standard.bool(forKey: "faceIDLock") }
        set { objectWillChange.send(); UserDefaults.standard.set(newValue, forKey: "faceIDLock") }
    }
    private var leftAt: Date?
    private let grace: TimeInterval = 300

    init() { locked = UserDefaults.standard.bool(forKey: "faceIDLock") }

    var biometryName: String {
        let ctx = LAContext()
        _ = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch ctx.biometryType { case .faceID: return "Face ID"; case .touchID: return "Touch ID"; case .opticID: return "Optic ID"; default: return "your passcode" }
    }
    var available: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

    func phaseChanged(_ phase: ScenePhase) {
        guard enabled else { covered = false; locked = false; return }
        switch phase {
        case .background: leftAt = leftAt ?? Date(); covered = true
        case .inactive: covered = true
        case .active:
            if let leftAt, Date().timeIntervalSince(leftAt) > grace { locked = true }
            leftAt = nil
            covered = false
            if locked { Task { await unlock() } }
        @unknown default: break
        }
    }
    func unlock() async {
        let ctx = LAContext()
        ctx.localizedCancelTitle = "Not now"
        do {
            if try await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Diamond Protocol") { locked = false }
        } catch { /* stays locked; the lock screen has a button to try again */ }
    }
    /// Turning it on checks it works first, so nobody locks themselves out.
    func setEnabled(_ on: Bool) async {
        if !on { enabled = false; locked = false; return }
        let ctx = LAContext()
        if (try? await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Turn on the lock for Diamond Protocol")) == true { enabled = true }
    }
}

struct LockView: View {
    @EnvironmentObject var lock: AppLock
    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            Image("Mark").resizable().scaledToFit().frame(width: 84, height: 84)
            Text("Diamond Protocol is locked").font(Theme.display(26)).foregroundStyle(Theme.steel)
            Button { Task { await lock.unlock() } } label: { Label("Unlock with \(lock.biometryName)", systemImage: "faceid") }
                .buttonStyle(PrimaryButton()).padding(.horizontal, 32)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
    }
}
