import SwiftUI
import UserNotifications

/// App settings: notifications, Face ID, the door scanner, terms and privacy, Delete account (Apple requires it inside
/// the app) and sign out. A hidden testing switch (tap the version 7 times) points a test build at staging.
struct SettingsView: View {
    @EnvironmentObject var web: WebController
    @EnvironmentObject var lock: AppLock
    @ObservedObject var push = PushManager.shared
    @Environment(\.dismiss) private var dismiss
    @State private var confirmDelete = false
    @State private var deleteNote = ""
    @State private var result: String?
    @State private var working = false
    @State private var versionTaps = 0
    @AppStorage("showTesting") private var showTesting = false

    var body: some View {
        NavigationStack {
            List {
                if let who = web.signedIn {
                    Section { VStack(alignment: .leading, spacing: 2) { Text(who.name).font(.headline); if let email = who.email { Text(email).font(.footnote).foregroundStyle(Theme.muted) } } }
                }
                Section {
                    notificationsRow
                    if lock.available {
                        Toggle(isOn: Binding(get: { lock.enabled }, set: { on in Task { await lock.setEnabled(on) } })) {
                            Label("Lock with \(lock.biometryName)", systemImage: "faceid")
                        }
                    }
                    Button { dismiss(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { Scanner.shared.isShowing = true } } label: { Label("Check in at the door", systemImage: "qrcode.viewfinder") }
                } header: { Text("This phone") } footer: {
                    Text("With the lock on, the app asks for \(lock.biometryName) when you open it and after 5 minutes away.")
                }
                Section("Help and policies") {
                    Button { open("/terms") } label: { Label("Terms of service", systemImage: "doc.text") }
                    Button { open("/privacy") } label: { Label("Privacy policy", systemImage: "hand.raised") }
                    Button { open("/start") } label: { Label("Contact us", systemImage: "envelope") }
                }
                if web.signedIn != nil {
                    Section {
                        Button("Sign out") { Task { await web.signOut(); dismiss() } }
                        Button("Delete my account", role: .destructive) { confirmDelete = true }
                    } footer: {
                        Text(web.signedIn?.kind == "athlete" ? "Deleting your account removes your training data. We'll email you when it's done." : "Deleting your account removes your family's personal information and every athlete's training data. Payment records the law makes us keep stay, without names. We'll email you when it's done.")
                    }
                }
                if showTesting { testingSection }
                Section {
                    Text("Version \(web.appVersion)").font(.footnote).foregroundStyle(Theme.muted)
                        .onTapGesture { versionTaps += 1; if versionTaps >= 7 { showTesting = true } }
                }
            }
            .navigationTitle("App settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task { await push.refreshStatus() }
            .alert("Delete your account?", isPresented: $confirmDelete) {
                TextField("Anything we should know? (optional)", text: $deleteNote)
                Button("Delete", role: .destructive) { Task { await requestDeletion() } }
                Button("Cancel", role: .cancel) {}
            } message: { Text("We'll delete your account and data and email you when it's done.") }
            .alert(result ?? "", isPresented: Binding(get: { result != nil }, set: { if !$0 { result = nil } })) { Button("OK") {} }
            .disabled(working)
        }
    }

    @ViewBuilder private var notificationsRow: some View {
        switch push.status {
        case .authorized, .provisional, .ephemeral:
            Label { HStack { Text("Notifications"); Spacer(); Text("On").foregroundStyle(Theme.muted) } } icon: { Image(systemName: "bell.badge") }
        case .denied:
            Button { push.openSystemSettings() } label: { Label { HStack { Text("Notifications are off"); Spacer(); Text("Turn on").foregroundStyle(Theme.greenBright) } } icon: { Image(systemName: "bell.slash") } }
        default:
            Button { push.requestNow() } label: { Label("Turn on notifications", systemImage: "bell") }.disabled(web.signedIn == nil)
        }
    }

    private var testingSection: some View {
        Section("Testing") {
            Picker("Server", selection: Binding(get: { SharedStore.server == SharedStore.stagingServer ? "staging" : "production" }, set: { v in
                SharedStore.server = v == "staging" ? SharedStore.stagingServer : SharedStore.productionServer
                SharedStore.pushSecret = nil
                web.signedIn = nil
                web.load(path: "/client")
            })) { Text("Live").tag("production"); Text("Staging").tag("staging") }
            Text(SharedStore.server.absoluteString).font(.footnote).foregroundStyle(Theme.muted)
            Button("Show the welcome screens again") { Onboarding.done = false }
            Button("Hide testing") { showTesting = false; versionTaps = 0 }
        }
    }

    private func open(_ path: String) {
        dismiss()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { web.load(path: path) }
    }
    private func requestDeletion() async {
        working = true; defer { working = false }
        let (status, text) = await web.call("POST", "/portal/api/account/delete", body: ["note": deleteNote])
        let message = text.flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            .flatMap { ($0["error"] as? [String: Any])?["message"] as? String }
        switch status {
        case 201: result = "Your request is with us. We'll email you when your account is deleted."
        case 401: result = "Sign in first, then delete your account."
        default: result = message ?? "That didn't go through. Check your connection and try again."
        }
    }
}
