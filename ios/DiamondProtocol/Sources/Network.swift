import Foundation
import Network

extension Notification.Name { static let networkBack = Notification.Name("dp.networkBack") }

/// Watches the connection: when it comes back, the offline screen retries on its own.
final class NetworkWatch {
    static let shared = NetworkWatch()
    private let monitor = NWPathMonitor()
    private var wasDown = false
    func start() {
        monitor.pathUpdateHandler = { [weak self] path in
            guard let self else { return }
            if path.status == .satisfied, self.wasDown { DispatchQueue.main.async { NotificationCenter.default.post(name: .networkBack, object: nil) } }
            self.wasDown = path.status != .satisfied
        }
        monitor.start(queue: DispatchQueue(label: "dp.network"))
    }
}
