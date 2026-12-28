# App Store Review Submission

**Releasing now? Follow "Releasing a version" below.** Everything after "Build 18" is a dated record of one 2026 submission.

## Releasing a version

Every step runs in GitHub Actions, because the App Store Connect key exists only as a repository secret.

1. **Version.** An approved version is closed, so new store text, pictures or age rating need a new version, and Apple
   takes a version only with a build of that same version. Set `marketing_version` in `fastlane/ios_app_metadata.yml`, run
   `npm run sync:ios-metadata`, set the number in `scripts/verify-ios-metadata.sh`, and land it.
2. **Pictures.** `bash scripts/appstore-shots.sh` makes all of them from today's app with sample data. Look at every one.
3. **Listing.** `gh workflow run ios-metadata.yml` creates the version on App Store Connect and uploads the words,
   pictures and review notes. It submits nothing.
4. **Age rating.** `gh workflow run asc-iap.yml -f mode=release-age-rating` (dry run), then again with `-f apply=true`.
5. **Build.** `node scripts/release-gate.mjs origin/main --dispatch`, wait for green, then `gh workflow run ios-beta.yml`.
   The run's log says "Using build number N".
6. **Submit.** `gh workflow run asc-iap.yml -f mode=release-submit -f build=N` (dry run: read it), then again with
   `-f apply=true`. It refuses unless the rating is 18+ with every question answered and the uploaded pictures are the
   ones in `fastlane/screenshots`. It sets `releaseType` to AFTER_APPROVAL: **the version goes live by itself when Apple
   approves.** Set `frozen`, `version`, `build`, `buildSha` and `since` in `release/app-review-freeze.json` the same day,
   and `frozen` back to false once Apple decides.

`gh workflow run asc-iap.yml -f mode=release-status` shows where everything stands; it changes nothing.

## Age rating

**18+.** Members must be 18 or older, and Apple requires the override when an app's terms set a higher age than the
questions work out to (they work out to 4+ here). The answers, and why each is true, are `AGE_RATING` in
`scripts/asc/release-lib.mjs`. A new rating needs a version in preparation and shows when that version is released.
In Australia, Brazil and Singapore Apple lets only confirmed adults download an 18+ app.

# Build 18 (CFBundleVersion 2030), record

Ready-to-paste copy for App Store Connect when submitting build 18 for App Store review. Submission gated on TestFlight smoke-test passing (Apple+Google native sign-in, push token registration, session survival across relaunch via the @capacitor/preferences mirror).

## What's New in This Version

```
Native Sign in with Apple and Google — tap the buttons in the sign-in screen and you'll get the system-native sheet (Face ID / Google account picker) instead of a Safari hand-off. Faster, fewer taps.

Push notifications — we now register your device for push on first sign-in. You'll get notified when a job offer lands, when a payout clears, and when an admin needs your attention.

Logins survive low-memory iOS conditions — sessions are now mirrored to iOS native storage, so you stay logged in even after iOS reclaims memory or you offload the app and reinstall later.

Location pre-prompt — we now explain why we ask for location before iOS shows the system permission dialog.
```

## Reviewer Notes (App Information → Notes)

The text actually uploaded to App Store Connect is `fastlane/metadata/review_information/notes.txt` (ios-metadata.yml). The block below is the older draft; keep the two in agreement.

```
Louisiana Helpr is a service marketplace for southern Louisiana. Every account can both POST jobs (as a customer) and APPLY to jobs (as a helper) — there is no separate role or account switch. The demo account below can exercise both sides.

Demo account credentials are set in App Store Connect → App Information → Sign-In Information.

The demo account's identity/verification is pre-approved so it can post and apply immediately. It does not have any jobs already posted or applied to — to see the full flow, post a job (bottom nav → Post) and separately apply to one of the open jobs already visible in Browse. Stripe is LIVE on prod (since 2026-09-27): the reviewer must not complete a payment.

Notes for the reviewer:
- Location and push notifications are optional (Apple guideline 5.1.1); never call them required.
- Sign in with Apple and Google both work natively. The demo email/password also works.
- After signing in, the home screen shows nearby open jobs — no separate mode or role switch is needed to apply to one.
```

## Age Rating

18+ (owner, 2026-12-27). See "Age rating" above. This record used to say "4+ confirmed" and that posts are reviewed before they are published; neither is true: members must be 18 or older, and posts go live at once, with reports and automatic checks after.

## Screenshots

Reuse 1.0.4 (17) screenshots unless they no longer reflect the UI. Reshoot #4 (Sign in screen) to show the new native Apple/Google buttons.

1. Home — nearby open jobs map view
2. Job details
3. Apply flow
4. Sign in (NEW for build 18, native buttons visible)
5. Earnings dashboard

## Export Compliance

Standard iOS APIs only (HTTPS, Keychain Services, Security framework). Already attested via Info.plist (`ITSAppUsesNonExemptEncryption=false`).

## Submission Checklist

- [ ] TestFlight smoke-test of build 18 passes
- [ ] Demo account creds confirmed in ASC
- [ ] Screenshot #4 reshot (native buttons visible)
- [ ] What's New copy pasted
- [ ] Reviewer Notes pasted
- [ ] Manual release toggle set (do not auto-release)
- [ ] Click Submit to App Review
