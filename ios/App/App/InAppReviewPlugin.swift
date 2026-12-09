import Capacitor
import StoreKit
import UIKit

/**
 The App Store "rate this app" sheet (JOB-380, audit 12-03).

 src/lib/inAppReview.ts used to import "@capacitor-community/in-app-review" at
 runtime, a package that was never installed, so the sheet was never shown.
 This plugin is compiled into the App target and registered by
 HelprBridgeViewController, so it needs no npm package and no `cap sync`.

 StoreKit decides whether the sheet actually appears (Apple shows it at most a
 few times a year per person and never in TestFlight), so `requestReview`
 resolves once the request is handed to StoreKit, not when a sheet is seen.
 The 90 day cooldown lives on the web side.
 */
@objc(InAppReviewPlugin)
public class InAppReviewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "InAppReviewPlugin"
    public let jsName = "InAppReview"
    public let pluginMethods: [CAPPluginMethod] = [
        .init(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let scene = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first { $0.activationState == .foregroundActive }
            guard let scene else {
                call.reject("No active window to show the review sheet in", "NO_SCENE")
                return
            }
            SKStoreReviewController.requestReview(in: scene)
            call.resolve()
        }
    }
}
