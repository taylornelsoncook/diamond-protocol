import Foundation

/// What the app and its notification extension share (an App Group). The extension runs on its own when a push
/// arrives, so it reads the server address, this phone's push token and its secret from here to fetch the words.
enum SharedStore {
    static let groupID = "group.com.diamondprotocol.app"
    static let productionServer = URL(string: "https://app.diamondprotocol.org")!
    static let stagingServer = URL(string: "https://diamond-protocol-staging.onrender.com")!

    private static var defaults: UserDefaults { UserDefaults(suiteName: groupID) ?? .standard }

    /// The server the app talks to. Production unless someone switched to staging on the testing screen.
    static var server: URL {
        get { defaults.string(forKey: "server").flatMap(URL.init(string:)) ?? productionServer }
        set { defaults.set(newValue.absoluteString, forKey: "server") }
    }
    static var pushToken: String? {
        get { defaults.string(forKey: "pushToken") }
        set { defaults.set(newValue, forKey: "pushToken") }
    }
    /// Answered by POST /portal/api/native/devices; the extension sends it back with the token.
    static var pushSecret: String? {
        get { defaults.string(forKey: "pushSecret") }
        set { defaults.set(newValue, forKey: "pushSecret") }
    }
}
