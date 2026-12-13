# The iPhone apps

Two apps come out of this folder, from one Xcode project (`project.yml`):

| App | Who | What it is |
| --- | --- | --- |
| **Diamond Protocol-Athlete** (home screen "DP Athlete"; `DiamondProtocol/`, bundle `com.diamondprotocol.app`) | Parents and athletes | The portal at `/client` in a native shell, with Apple push notifications, Face ID lock, a door check-in scanner, welcome screens, an offline screen, downloads to the share sheet, and the camera for form checks and sprint clips. |
| **Diamond Protocol-Coach** (home screen "DP Coach"; `DiamondCoach/`, bundle `com.diamondprotocol.coach`) | Owner, coaches, front desk | Today and rosters, Charge with Tap to Pay, the Testing stopwatch, Clients, and the whole dashboard in a tab. |

Neither has been compiled yet (there's no Mac in the cloud). The first build on a Mac may need small Swift fixes; Xcode suggests them.

## Build them

You need a Mac with Xcode 16 or newer and your Apple Developer account.

1. Install XcodeGen: `brew install xcodegen`
2. In this `ios` folder, run `xcodegen`. It makes `DiamondProtocol.xcodeproj` (and fetches Stripe's Terminal SDK for the Coach app).
3. Open the project. For each of the three targets (DiamondProtocol, DiamondProtocolNotifications, DiamondCoach), under Signing & Capabilities pick your team. Xcode registers the bundle IDs, the App Group `group.com.diamondprotocol.app`, push notifications and the associated domain for you.
4. Run **DiamondProtocol** on your iPhone. A test build talks to the live server; tap the version number in App settings 7 times to switch it to staging.

## The family app, piece by piece

- **The portal** (`/client`) fills the screen. The app tells the server who it is (`DiamondProtocolApp/<version>` in the user agent) and puts `window.DPNative` on every page; `public/js/native-bridge.js` is the page side.
- **Notifications** (`PushManager.swift`, `NotificationService/`): asked right after someone signs in. The server (`src/services/native.js`) sends Apple only "You have a new notification" and the notice's id; the notification extension fetches the words from `/push/native/notice` with this phone's token and secret, so nothing personal goes through Apple. Parents get their athletes' notifications with the athlete's first name in front. Until the Apple key is in Render, pushes are simulated and the notices still show in the app's list.
- **Face ID** (`AppLock.swift`): off until the person turns it on in App settings; asks again after 5 minutes away and hides the screen in the app switcher.
- **Check in at the door** (`Scanner.swift`): App settings, or press and hold the app icon. Scans the door poster's QR code (`/here/<code>`). The iPhone Camera app opens the same code in the app once universal links are on (`APPLE_TEAM_ID` in Render).
- **Delete my account**: App settings (and the Family tab or the athlete's Family page). It files the request the owner reviews under Settings → Data requests, as Apple requires.
- **Digital sales**: programs, courses and plans marked *App only* are hidden in the app (Apple's in-app purchase rule). The owner can switch to a "Buy on our website" button under Settings → iPhone app, only if the app is offered on the United States App Store alone.
- **Pages from other sites** (Stripe's card page, videos) open in Safari inside the app; closing it reloads the page behind. Phone numbers, emails and calendar links open the phone's own apps.

## Diamond Protocol-Coach

Tap to Pay on iPhone needs Apple's approval (request it at developer.apple.com → Tap to Pay on iPhone). Until then the app builds without it: charges use Stripe's simulated reader (Settings → Use simulated reader, with Stripe test keys), the card on file or cash. Once approved, add `com.apple.developer.proximity-reader.payment.acceptance: true` under the DiamondCoach entitlements in `project.yml`, run `xcodegen` again and rebuild.

`test/ios-contract.test.js` checks every field the Coach app reads against the real server.

### Test without real money

- **Built-in test mode (no Stripe key):** charges show "Simulate approved tap" and "Simulate decline". Works in the Simulator.
- **Stripe test keys (`sk_test_...`):** turn on Settings → "Use simulated reader".
- **Real taps:** the Apple entitlement, an iPhone XS or newer, simulated reader off.

### Card processing fee

If the owner turns on the card fee for counter sales, `POST /v1/sales` answers `fee_cents`; show it before the tap so the payer sees the total first. Cash never carries it.

## Server settings for the apps (Render → Environment)

| Setting | What it is |
| --- | --- |
| `APNS_KEY` | The text of the `.p8` key from Apple Developer → Keys (Apple Push Notifications service). Paste it whole; line breaks may be written as `\n`. |
| `APNS_KEY_ID` | The key's 10-character Key ID. |
| `APNS_TEAM_ID` | Your 10-character Team ID (Apple Developer → Membership). Also turns on universal links. |
| `APNS_BUNDLE_ID` | Only if you changed it: defaults to `com.diamondprotocol.app`. |

Settings → iPhone app on the dashboard says whether push is ready and how many phones are registered.

## Submitting to the App Store

- **Reviewer sign-in:** give Apple a parent account on the live server with a sample athlete, and its password (set one on the Family tab → Your sign-in, so the reviewer doesn't need an emailed code).
- **Review notes** should name the native features: push notifications with server-fetched content, Face ID lock, the QR door check-in scanner, offline screen, camera uploads, downloads to the share sheet, in-app account deletion (App settings → Delete my account).
- **Privacy labels** (App Store Connect → App Privacy): contact info (name, email, phone), health and fitness (workouts, test results, wearable data), photos or videos (form checks and sprint clips), purchases; all linked to the user, none used for tracking.
