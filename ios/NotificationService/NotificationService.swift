import UserNotifications

/// Apple's push only says "You have a new notification" and carries the notice's id (nothing personal goes through
/// Apple). Before it shows, this asks our server for the real words with this phone's token and secret, and puts
/// where a tap should go in userInfo["url"]. If the server can't be reached in time, the plain line shows.
final class NotificationService: UNNotificationServiceExtension {
    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var best: UNMutableNotificationContent?
    private var task: URLSessionDataTask?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        self.contentHandler = contentHandler
        let content = (request.content.mutableCopy() as? UNMutableNotificationContent) ?? UNMutableNotificationContent()
        best = content
        guard let id = request.content.userInfo["nid"] as? String, let token = SharedStore.pushToken, let secret = SharedStore.pushSecret else {
            return contentHandler(content)
        }
        var req = URLRequest(url: SharedStore.server.appendingPathComponent("push/native/notice"), timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["token": token, "secret": secret, "id": id])
        task = URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            guard let self, let content = self.best else { return }
            if (response as? HTTPURLResponse)?.statusCode == 200, let data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                if let title = json["title"] as? String, !title.isEmpty { content.title = title }
                if let body = json["body"] as? String { content.body = body }
                if let badge = json["badge"] as? Int { content.badge = NSNumber(value: badge) }
                var info = content.userInfo
                info["url"] = json["url"] as? String ?? "/client"
                content.userInfo = info
            }
            self.contentHandler?(content)
            self.contentHandler = nil
        }
        task?.resume()
    }

    override func serviceExtensionTimeWillExpire() {
        task?.cancel()
        if let handler = contentHandler, let content = best { handler(content) }
        contentHandler = nil
    }
}
