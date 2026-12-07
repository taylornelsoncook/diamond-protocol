import SwiftUI
import VisionKit

/// Check in at the door: point the camera at the QR code on the door poster (/here/<code>) and the check-in page opens
/// in the app, signed in. Also from the home-screen quick action. Any other code is refused in plain words.
@MainActor
final class Scanner: ObservableObject {
    static let shared = Scanner()
    @Published var isShowing = false
    var supported: Bool { DataScannerViewController.isSupported && DataScannerViewController.isAvailable }
}

struct ScannerSheet: View {
    @EnvironmentObject var web: WebController
    @ObservedObject var scanner = Scanner.shared
    @State private var message = "Point the camera at the QR code on the door."

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                if scanner.supported {
                    DataScanner { text in found(text) }.ignoresSafeArea()
                } else {
                    Color.black.ignoresSafeArea()
                }
                Text(scanner.supported ? message : "This iPhone can't scan codes in the app. Use the Camera app instead: point it at the code on the door and tap the link.")
                    .font(.callout).multilineTextAlignment(.center).padding(14)
                    .frame(maxWidth: .infinity).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 12)).padding()
            }
            .navigationTitle("Check in").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { scanner.isShowing = false } } }
        }
    }
    private func found(_ text: String) {
        guard let url = URL(string: text), web.isOurs(url), url.path.hasPrefix("/here/") else {
            message = "That isn't our door code. Look for the Diamond Protocol check-in poster."
            Haptics.tap("warning")
            return
        }
        Haptics.tap("success")
        scanner.isShowing = false
        web.open(url)
    }
}

private struct DataScanner: UIViewControllerRepresentable {
    let onCode: (String) -> Void
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let vc = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], qualityLevel: .balanced, recognizesMultipleItems: false, isHighFrameRateTrackingEnabled: false, isHighlightingEnabled: true)
        vc.delegate = context.coordinator
        try? vc.startScanning()
        return vc
    }
    func updateUIViewController(_ vc: DataScannerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onCode) }
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onCode: (String) -> Void
        init(_ onCode: @escaping (String) -> Void) { self.onCode = onCode }
        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for item in items { if case .barcode(let code) = item, let text = code.payloadStringValue { onCode(text); return } }
        }
        func dataScanner(_ scanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            if case .barcode(let code) = item, let text = code.payloadStringValue { onCode(text) }
        }
    }
}
