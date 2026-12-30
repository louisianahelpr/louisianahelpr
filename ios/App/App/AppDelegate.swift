import UIKit
import Capacitor
import UserNotifications

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Registered at launch, not at permission-grant time: a notification
        // can be rendered by the system before any JS has run (a cold launch
        // from a push), and the category set must already be in place.
        registerNotificationCategories()
        return true
    }

    // MARK: - APNs action-button categories
    //
    // The server has been sending `aps.category` since the push function was
    // written, and until now NOTHING on this side registered a matching
    // UNNotificationCategory — so iOS dropped every identifier and not one
    // action button has ever rendered on a Louisiana Helpr push.
    //
    // The failure is silent by construction: APNs treats an unknown category
    // as "no category" and still delivers a plain tappable notification, so
    // there is no error, no log line, and nothing to see on the server. The
    // send looks perfect. `send-push-notification/category.ts` already carries
    // the note that this registration "does not exist anywhere in the iOS
    // project" and that its inference is "a precondition for that
    // registration, not a substitute for it". This is that registration.
    //
    // The identifiers below are a CONTRACT with category.ts — both sides must
    // agree on the spelling, and the categories there are the whole set:
    //   JOB_APPLY    → a job you could take   (/home)
    //   MESSAGE      → an incoming chat       (/messages)
    //   JOB_ACCEPTED → a job you are on       (/posts, /jobs, /jobs/:id)
    //
    // ── WHY EVERY ACTION IS `.foreground`, AND WHY THERE IS NO TEXT INPUT ────
    //
    // Capacitor forwards the tapped action to JS as `pushNotificationActionPerformed`
    // with `actionId` (PushNotificationsHandler.swift:63), and
    // `src/lib/nativePush.ts` routes on it. Every action below therefore
    // resolves to a real destination or a real write in the web layer.
    //
    // A `UNTextInputNotificationAction` for MESSAGE — the "Reply" box the
    // contract describes — is DELIBERATELY NOT REGISTERED. Capacitor does
    // deliver the typed string (`inputValue`, handler:74), but nothing in the
    // app sends it: there is no background message-send path, and a reply box
    // whose text is silently discarded is worse than no reply box at all.
    // "Reply" is a foreground action that opens the thread instead, which is
    // honest about what happens. Registering the text input is safe only once
    // a send path exists on the JS side.
    private func registerNotificationCategories() {
        let apply = UNNotificationAction(identifier: "APPLY", title: "Apply", options: [.foreground])
        let save = UNNotificationAction(identifier: "SAVE", title: "Save", options: [.foreground])
        let reply = UNNotificationAction(identifier: "REPLY", title: "Reply", options: [.foreground])
        let openThread = UNNotificationAction(identifier: "OPEN_THREAD", title: "Message", options: [.foreground])
        let view = UNNotificationAction(identifier: "VIEW", title: "View", options: [.foreground])

        let jobApply = UNNotificationCategory(
            identifier: "JOB_APPLY",
            actions: [apply, save],
            intentIdentifiers: [],
            options: []
        )
        let message = UNNotificationCategory(
            identifier: "MESSAGE",
            actions: [reply],
            intentIdentifiers: [],
            options: []
        )
        let jobAccepted = UNNotificationCategory(
            identifier: "JOB_ACCEPTED",
            actions: [openThread, view],
            intentIdentifiers: [],
            options: []
        )

        // setNotificationCategories REPLACES the whole set, so this must be
        // the only call in the app. It is safe to run before permission is
        // granted — the set is consulted at render time, not at registration.
        UNUserNotificationCenter.current().setNotificationCategories([jobApply, message, jobAccepted])
    }


    // MARK: - App-switcher privacy cover (OA-008)
    //
    // iOS snapshots the screen for the app switcher right after
    // willResignActive. Without a cover that snapshot is whatever was open: a
    // chat, a checkout, a payout account. The JS shield in AppLockGate runs on
    // the same event but only when App Lock is on, and it races the snapshot
    // through the WebView. This cover is native, synchronous and for EVERY
    // user (owner, 2026-09-27): the launch screen's own image and colour, laid
    // over the window before the snapshot and removed on becoming active.
    private var privacyCover: UIView?

    func applicationWillResignActive(_ application: UIApplication) {
        guard privacyCover == nil, let window = window else { return }
        let cover = UIImageView(frame: window.bounds)
        cover.image = UIImage(named: "Splash")
        cover.contentMode = .scaleAspectFill
        cover.clipsToBounds = true
        // White, or warm charcoal when the phone is dark, like the launch screen (FTU-1576).
        cover.backgroundColor = UIColor(named: "LaunchBackground")
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.isUserInteractionEnabled = false
        cover.accessibilityElementsHidden = true
        window.addSubview(cover)
        privacyCover = cover
    }

    // MARK: - Finishing a live update after the app is left
    //
    // A live update is about 1,000 files and takes 10 to 20 seconds. iOS stops
    // the app a few seconds after it is left, which drops the download, and
    // the updater plugin asks for more time only in its automatic mode, which
    // we do not use. So we ask here (iOS gives about 30 seconds), only while
    // src/lib/ota/otaUpdater.ts says files are coming (OTA_DOWNLOADING_KEY,
    // stored through Capacitor Preferences).
    private var updateDownloadTask: UIBackgroundTaskIdentifier = .invalid

    private func endUpdateDownloadTask() {
        guard updateDownloadTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(updateDownloadTask)
        updateDownloadTask = .invalid
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        guard updateDownloadTask == .invalid,
              UserDefaults.standard.string(forKey: "CapacitorStorage.helpr_ota_downloading") != nil else { return }
        updateDownloadTask = application.beginBackgroundTask(withName: "LiveUpdateDownload") { [weak self] in
            self?.endUpdateDownloadTask()
        }
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        endUpdateDownloadTask()
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        privacyCover?.removeFromSuperview()
        privacyCover = nil
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    // MARK: - Remote notifications (APNs)
    //
    // THESE TWO METHODS ARE NOT OPTIONAL AND THEY ARE NOT IN THE STOCK
    // CAPACITOR TEMPLATE. Without them push cannot work, at all, ever.
    //
    // How the plugin actually gets a device token:
    //   1. JS calls PushNotifications.register().
    //   2. PushNotificationsPlugin.register() calls
    //      UIApplication.shared.registerForRemoteNotifications().
    //   3. APNs answers by calling
    //      application(_:didRegisterForRemoteNotificationsWithDeviceToken:)
    //      on THIS AppDelegate.
    //   4. The plugin is listening on NotificationCenter for
    //      .capacitorDidRegisterForRemoteNotifications, and only then fires
    //      its JS "registration" event.
    //
    // Step 4 never happens unless step 3 forwards the token. Capacitor does
    // NOT swizzle or proxy these callbacks — grep the framework: it declares
    // Notification.Name.capacitorDidRegisterForRemoteNotifications in
    // CAPNotifications.swift and posts it from nowhere. The host app is the
    // only thing that can post it.
    //
    // This file did not post it. That is why `push_tokens` was empty for
    // every user in production on 2026-08-31 and `notification_logs` had
    // never recorded a single `channel='push'` row: iOS was handing the app
    // a perfectly good device token on every launch and the app was dropping
    // it on the floor. The JS side (nativePush.ts) had a correct
    // "registration" listener that could never be called.
    //
    // Ref: https://capacitorjs.com/docs/apis/push-notifications#ios
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(
            name: .capacitorDidRegisterForRemoteNotifications,
            object: deviceToken
        )
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(
            name: .capacitorDidFailToRegisterForRemoteNotifications,
            object: error
        )
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
