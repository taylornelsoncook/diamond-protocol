import SwiftUI
import UIKit

/// Diamond Protocol design tokens (the web design system's values).
enum Theme {
    static let ground = Color(red: 0x0B / 255, green: 0x0C / 255, blue: 0x0C / 255)
    static let surface = Color(red: 0x16 / 255, green: 0x18 / 255, blue: 0x17 / 255)
    static let line = Color(red: 0x2C / 255, green: 0x30 / 255, blue: 0x2E / 255)
    static let steel = Color(red: 0xE4 / 255, green: 0xE7 / 255, blue: 0xE5 / 255)
    static let muted = Color(red: 0x9A / 255, green: 0xA1 / 255, blue: 0x9D / 255)
    static let green = Color(red: 0x2F / 255, green: 0x6B / 255, blue: 0x34 / 255)
    static let greenBright = Color(red: 0x7D / 255, green: 0xBA / 255, blue: 0x70 / 255)
    static func display(_ size: CGFloat) -> Font { .system(size: size, weight: .bold).width(.condensed) }
}

struct PrimaryButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(Theme.green.opacity(configuration.isPressed ? 0.8 : 1))
            .foregroundStyle(.white)
            .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}
struct SecondaryButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(Theme.surface.opacity(configuration.isPressed ? 0.7 : 1))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line))
            .foregroundStyle(Theme.steel)
            .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}

enum Haptics {
    static func tap(_ style: String) {
        switch style {
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "heavy": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }
}

/// The page's alert(), confirm() and prompt() as native dialogs (a web view shows nothing for them on its own).
@MainActor
enum Dialogs {
    static var top: UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive } ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var vc = scene?.windows.first { $0.isKeyWindow }?.rootViewController ?? scene?.windows.first?.rootViewController
        while let next = vc?.presentedViewController { vc = next }
        return vc
    }
    static func alert(_ message: String) async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume() })
            guard let top else { return done.resume() }
            top.present(a, animated: true)
        }
    }
    static func confirm(_ message: String) async -> Bool {
        await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done.resume(returning: false) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: true) })
            guard let top else { return done.resume(returning: false) }
            top.present(a, animated: true)
        }
    }
    static func prompt(_ message: String, defaultText: String?) async -> String? {
        await withCheckedContinuation { (done: CheckedContinuation<String?, Never>) in
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addTextField { $0.text = defaultText }
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done.resume(returning: nil) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: a.textFields?.first?.text ?? "") })
            guard let top else { return done.resume(returning: nil) }
            top.present(a, animated: true)
        }
    }
    static func share(_ url: URL) {
        let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = vc.popoverPresentationController, let view = top?.view { pop.sourceView = view; pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0) }
        top?.present(vc, animated: true)
    }
}
