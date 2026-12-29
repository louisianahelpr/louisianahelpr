/**
 * Native push notifications (deep links: src/lib/deepLinkRouter.ts).
 *
 * Wires APNs/FCM via @capacitor/push-notifications. On the web this is
 * a no-op — web push lives in src/lib/webPush.ts (push_subscriptions).
 *
 * Flow:
 *   1. App boots → useNativePushSetup() runs once.
 *   2. We DO NOT request permission yet (Apple frowns on cold prompts).
 *   3. Call requestPushPermission() from a clear UX moment (e.g. after the
 *      first job is posted) and pre-flight with usePermissionRationale.
 *   4. On grant, the device token is saved to push_tokens.
 *   5. Tapping a push notification opens the app and routes to the link
 *      embedded in the notification's data payload.
 */
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { isNativePlatform } from "@/lib/nativeInit";
import { supabase } from "@/integrations/supabase/client";
import { track, AhaEvent } from "@/lib/analytics";
import { report } from "@/lib/errorLogger";
import { loadModule } from "@/lib/loadModule";
import { sendersOwnWords } from "../../supabase/functions/_shared/messageAlert";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { usePermissionRationale } from "@/hooks/usePermissionRationale";
import {
  isPushSupported,
  requestPushPermission as requestWebPushPermission,
  setNativePushPermission,
} from "@/lib/pushNotifications";
import { currentWebPushEndpointOnUse, removeWebPushSubscriptionOnUse, subscribeWebPushOnUse } from "@/lib/webPushSupport";
import { claimDeepLinkLaunch } from "@/lib/nativeLaunchMutex";
import { startDeepLinkRouting } from "@/lib/deepLinkRouter";
import { whenAppUncovered } from "@/lib/appLockCover";
import { captureJobRef } from "@/lib/jobLinkRef";
import { rememberPendingSave } from "@/lib/jobIntent";

/**
 * The job id a notification is about, or null.
 *
 * Reads the three shapes the product actually emits, in precedence order:
 * `?quickApply=<id>` (the most common notification link there is — see
 * QuickApplyHandler.tsx:31), `?job=<id>` (the guest browse walls), and the
 * `/jobs/<id>` detail route. Anything else — `/messages`, `/earnings`,
 * `/admin` — has no job and returns null, which every caller treats as
 * "fall back to plain navigation".
 */
function jobIdFromLink(link: string): string | null {
  // A relative link needs a base to parse; the origin is thrown away.
  let url: URL;
  try {
    url = new URL(link, "https://app.invalid");
  } catch {
    // Silent by design: an unparseable link simply carries no job id, and
    // every caller treats null as "fall back to plain navigation" (see the
    // doc comment above). Notification links come from our own senders.
    return null;
  }
  const param = url.searchParams.get("quickApply") || url.searchParams.get("job");
  if (param) return param;
  const match = url.pathname.match(/^\/jobs\/([^/]+)$/);
  return match ? match[1] : null;
}

let listenersAttached = false;

/**
 * DEC-476: a push carries its notices row id (fan_out_push_on_notification -> send-push-notification
 * `notification_id`). Tapping it marks that row read; the bell's realtime UPDATE handler (notificationFeed.ts) then
 * drops it from the count. supabase-js waits for the restored session before the request, so a cold-launch tap
 * still writes as the member. Zero rows is legitimate here (the notice was retired or deleted after the push went
 * out, or another account is signed in now), so only an error is reported; the tap still navigates either way.
 */
export async function markPushNoticeRead(id: unknown): Promise<void> {
  if (typeof id !== "string" || id.length === 0) return;
  const { error } = await supabase.from("notifications").update({ read: true }).eq("id", id).select("id");
  if (error) report(error, { tags: { source: "nativePush.markPushNoticeRead" }, context: { notificationId: id } });
}

// Pending token captured before supabase.auth has restored the session
// from local storage. APNs sometimes delivers the device token in
// <100ms of register() — faster than supabase-js's session hydration —
// so getUser() returns null and we'd lose the token. Buffer it here
// and flush on the next SIGNED_IN auth event.
let pendingToken: { token: string; platform: "ios" | "android" } | null = null;
let authListenerAttached = false;

// The token APNs/FCM handed THIS device in this app session — remembered so
// sign-out can delete just this device's row instead of nuking the user's
// tokens on every other device they're signed in on.
let currentDeviceToken: string | null = null;
let currentDevicePlatform: "ios" | "android" | null = null;

/**
 * Translate Capacitor's `PermissionState` ("granted" | "denied" | "prompt" |
 * "prompt-with-rationale") into the web vocabulary `getPushPermission()`
 * speaks, and cache it there.
 *
 * `getPushPermission()` has to stay synchronous (NotificationPanel calls it
 * from a `useEffect` and from a realtime handler) but the native permission
 * check is async, so the native answer is pushed to it from here instead of
 * pulled.
 */
function publishNativePermission(receive: string, source: "boot" | "request" | "resume" | "signin"): void {
  // NB-018: the OS answer is otherwise recorded nowhere, so "0 push_tokens"
  // could not tell "never asked" from "said no" from "said yes, token lost".
  track("push_permission_state", { state: receive, source });
  lastPublishedPermission = receive;
  if (receive === "granted") setNativePushPermission("granted");
  else if (receive === "denied") setNativePushPermission("denied");
  else setNativePushPermission("default"); // "prompt" | "prompt-with-rationale"
}

// App version is exposed on `window.HELPR_BUILD` from main.tsx (commit@built-at, set at
// bundle time). This avoids the previous hardcoded "1.0.4" which would
// silently lie after every iOS rebuild. Falls back to "unknown" if the
// global is missing (e.g. in SSR or pre-hydration test contexts).
function currentAppVersion(): string {
  if (typeof window === "undefined") return "unknown";
  return (window as { HELPR_BUILD?: string }).HELPR_BUILD ?? "unknown";
}

async function persistPushToken(userId: string, token: string, platform: "ios" | "android") {
  try {
    const { error } = await supabase.from("push_tokens").upsert(
      {
        user_id: userId,
        token,
        platform,
        device_id: platform + "-" + token.slice(0, 8),
        app_version: currentAppVersion(),
      },
      { onConflict: "user_id,token" },
    );
    if (error) {
      report(error, { tags: { source: "persistPushToken.upsert" }, context: { userId } });
      track("push_token_save_failed", { platform, code: error.code ?? null });
      return;
    }
    // The only positive signal that a device became reachable. analytics_events
    // keeps it after the push_tokens row itself is gone (sign-out, APNs
    // rejection), which is what lets the Q82 monitor tell "never registered"
    // from "registered, then removed".
    track("push_token_saved", { platform });
  } catch (err) {
    report(err, { tags: { source: "persistPushToken" }, context: { userId } });
    track("push_token_save_failed", { platform, code: "exception" });
  }
}

// The last OS permission answer published, so a resume only records a CHANGE
// (the person flipped the switch in iOS Settings) rather than one analytics
// row per foreground.
let lastPublishedPermission: string | null = null;

/**
 * Ask the OS for the push permission and, when it is granted, call register()
 * so APNs/FCM hands the token over again (the "registration" listener then
 * saves it). Run at boot, on every return to the foreground and on every
 * sign-in that has no token in hand (Q1475).
 *
 * WHY ALL THREE. Measured 2026-10-25 on prod: push_tokens 0 rows, the one
 * device that ever held one lost it at a Log Out on 2026-10-09, and every iOS
 * boot after that was signed out. Boot alone re-registers only on a COLD
 * launch, so a person who signs back in on a warm app, or who turns
 * notifications on in iOS Settings and comes back, stayed unreachable until
 * iOS happened to kill the app. register() is idempotent and never prompts.
 */
async function syncNativeRegistration(source: "boot" | "resume" | "signin"): Promise<void> {
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const status = await PushNotifications.checkPermissions();
    // Publish the native state to the synchronous accessor in
    // pushNotifications.ts. `getPushPermission()` cannot await Capacitor, and
    // NotificationPanel calls it inside a useEffect — without this prime it
    // would report "default" forever on native and keep offering "Turn on
    // notifications" to users who already granted it.
    if (source === "boot" || status.receive !== lastPublishedPermission) {
      publishNativePermission(status.receive, source);
    }
    if (status.receive === "granted") {
      await PushNotifications.register();
    }
  } catch (regErr) {
    report(regErr, { tags: { source: source === "boot" ? "push.autoRegister" : `push.reRegister.${source}` } });
  }
}

function attachAuthListenerOnce() {
  if (authListenerAttached) return;
  authListenerAttached = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (!session?.user) return;
    if ((event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") && pendingToken) {
      const { token, platform } = pendingToken;
      pendingToken = null;
      void persistPushToken(session.user.id, token, platform);
      return;
    }
    // SIGN-OUT THEN SIGN-IN WITHOUT A COLD LAUNCH. unregisterPushOnSignOut
    // deleted this device's row, and APNs does not hand the token over again
    // until the next register() — i.e. the next cold launch. The token is
    // still in hand, so save it for whoever just signed in; otherwise the
    // device is unreachable for the rest of the session (Q82). The upsert on
    // (user_id, token) is idempotent, so a repeated SIGNED_IN costs one no-op
    // write.
    if (event === "SIGNED_IN" && currentDeviceToken && currentDevicePlatform) {
      void persistPushToken(session.user.id, currentDeviceToken, currentDevicePlatform);
      return;
    }
    // SIGNED IN WITH NO TOKEN IN HAND: the boot register() never answered,
    // or permission was granted after boot. Ask again; the registration
    // listener saves what comes back for this (now signed-in) user.
    if (event === "SIGNED_IN") void syncNativeRegistration("signin");
  });
}

async function savePushToken(token: string, platform: "ios" | "android") {
  currentDeviceToken = token;
  currentDevicePlatform = platform;
  // From the moment a token exists, every later sign-in must be able to save
  // it — not only the case where it had to be buffered (see SIGNED_IN above).
  attachAuthListenerOnce();
  try {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    // A getUser() ERROR is not the "session still hydrating" case the buffer
    // below exists for: report it, so a device whose auth keeps failing can't
    // stop registering in silence (Q82 review). Still buffer — a later auth
    // event may succeed.
    // A GUEST is not an error: supabase-js answers "nobody is signed in" with AuthSessionMissingError. Measured
    // 11-01 on prod: all 4 savePushToken.getUser rows since 10-20 were exactly that, on guest boots (/browse,
    // /signup, /login), each one buffered as designed; reporting them only made noise in error_logs (sentry.ts
    // already drops the class).
    if (userError && (userError as { name?: string }).name !== "AuthSessionMissingError") {
      report(userError, { severity: "warning", tags: { source: "savePushToken.getUser" } });
    }
    if (user) {
      await persistPushToken(user.id, token, platform);
      return;
    }
    // Session not yet restored, or nobody is signed in — buffer the token and
    // flush on the next auth event. Recorded, so "permission granted, 0
    // push_tokens" can be told apart from "token never arrived" (Q82).
    pendingToken = { token, platform };
    track("push_token_buffered", { platform });
    attachAuthListenerOnce();
  } catch (err) {
    report(err, { tags: { source: "savePushToken" } });
  }
}

/**
 * Append a `?ref=<token>` param to an internal path (e.g. "/home?job=abc").
 * Preserves any existing query params; does NOT override an existing `ref` so
 * a notification that itself carries a ref (e.g. a shared link forwarded via
 * push) keeps the more-specific attribution.
 */
export function appendRef(path: string, ref: string): string {
  try {
    // Use a dummy base so URL can parse relative paths.
    const url = new URL(path, "https://x");
    if (!url.searchParams.has("ref")) {
      url.searchParams.set("ref", ref);
    }
    // Return just path+search+hash (strip the dummy base). DEC-048 (fix queue 1203): keep the hash, so a question
    // notice's #declutter-questions still scrolls to the question after a push tap.
    return url.pathname + (url.search || "") + (url.hash || "");
  } catch {
    // Malformed path — return as-is rather than breaking navigation.
    return path;
  }
}

/**
 * Mount once at the app root. Sets up listeners but does NOT request
 * permission. Call requestPushPermission() from a UX-appropriate moment.
 */
export function useNativePushSetup() {
  const navigate = useNavigate();
  // NAVIGATE_REF. `navigate` changes identity on EVERY pathname change in
  // react-router 7 (locationPathname is in useNavigate's useCallback deps).
  // This effect used to list it as a dependency, so a native cold launch —
  // which starts at "/" and is redirected at once by NativeLaunchRouter — ran
  // the cleanup (cancelled = true) while the setup below was still awaiting
  // the plugin import. The re-run was blocked by the module-level
  // `listenersAttached`, and the in-flight setup returned BEFORE
  // checkPermissions()/register() and BEFORE App.addListener("appUrlOpen").
  // For that whole session: no push token requested, no Universal Link or
  // helpr:/// Stripe return handled. No error, no log (docs/OPEN.md Q82;
  // src/lib/nativePush.bootRegister.test.tsx). The setup is a once-per-process
  // singleton, so it runs once, to completion, and reads the CURRENT navigate
  // through this ref.
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    if (!isNativePlatform || listenersAttached) return;
    listenersAttached = true;
    const navigate = (to: string) => navigateRef.current(to);

    // Deep links FIRST, on their own chain (NB-017). They used to be attached
    // at the end of the push chain below, so any throw in push setup left the
    // app with no Universal Links and no Stripe hand-back for the whole
    // process. src/lib/deepLinkRouter.ts owns both entry points
    // (App.getLaunchUrl() and appUrlOpen) and routes them through one function.
    void startDeepLinkRouting(navigate);

    (async () => {
      try {
        const { PushNotifications } = await import("@capacitor/push-notifications");

        // Token registration succeeded.
        await PushNotifications.addListener("registration", async (token) => {
          // Defensive narrow: getPlatform can technically return 'web',
          // but registration fires only on native — anything other than
          // 'android' falls back to 'ios' (the dominant platform) so we
          // never write platform='web' into push_tokens (which has no
          // sender backend wired).
          const raw = (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
          const platform: "ios" | "android" = raw === "android" ? "android" : "ios";
          await savePushToken(token.value, platform);
        });

        // Token registration failed.
        await PushNotifications.addListener("registrationError", (err) => {
          report(err, { tags: { source: "push.registrationError" } });
        });

        // Foreground notification received. iOS suppresses the system banner
        // while the app is in the foreground, so surface an in-app toast —
        // otherwise an actively-browsing user gets no signal on a new
        // message / job match. Tapping routes to the link in the payload.
        await PushNotifications.addListener("pushNotificationReceived", async (notification) => {
          track(AhaEvent.PushReceivedForeground, {
            title: notification.title,
            data: notification.data,
          });
          const link = notification.data?.link;
          const hasInternalLink = typeof link === "string" && link.startsWith("/");
          // MNO-27 (messages audit 12-27): the message is already on screen in the chat being read, so a pop-up over that
          // chat only covers it. The website's toast asks the same question (arrivalGate.ts).
          if (hasInternalLink && (link as string).startsWith("/messages?")) {
            const gate = await loadModule(() => import("@/components/notificationPanel/arrivalGate"));
            if (gate?.isOpenChatLink(link as string)) return;
          }
          // Append ?ref=notif so we can attribute sessions that open a job
          // from a foreground-toast "View" tap (same attribution path as a
          // background-tap open). captureJobRef validates the token before
          // persisting — "notif" is always valid.
          const linkWithRef = hasInternalLink
            ? appendRef(link as string, "notif")
            : link;
          const { toast } = await import("sonner");
          // F260q (owner 11-11): the in-app toast in the reader's language; the notice's known shapes via noticeEs.ts.
          const [{ t, getLang }, { noticeInSpanish }] = await Promise.all([
            import("@/lib/i18n/language"), import("@/lib/i18n/noticeEs"), import("@/lib/i18n/enNotifications"),
          ]);
          // The notice's own type (send-push-notification puts it in aps thread-id) says whether a person wrote it, as on the
          // website. The app's notices open a chat too ("New message about your home"), and a chat link alone kept those in English.
          const kind = (notification.data?.aps as Record<string, unknown> | undefined)?.["thread-id"];
          const fromPerson = typeof kind === "string" ? kind === "message" : hasInternalLink && (link as string).startsWith("/messages?");
          const theirs = sendersOwnWords(fromPerson, notification.title);
          const say = (text: string | undefined) => (text && getLang() === "es" ? noticeInSpanish(text, theirs) : text);
          // IPH-08: with the Face ID lock up it waits, and shows once the app is open again.
          whenAppUncovered(() => {
            toast(say(notification.title) || t("notif.toastNew"), {
              description: say(notification.body) || undefined,
              action: hasInternalLink
                ? { label: t("notif.view"), onClick: () => navigate(linkWithRef as string) }
                : undefined,
            });
          });
        });

        // User tapped a notification while app was in background/closed.
        await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
          track(AhaEvent.AppOpenedFromPush, { action: action.actionId });
          const link = action.notification?.data?.link;
          // `actionId` is "tap" for the notification body, "dismiss" for a
          // swipe-away, or one of the identifiers AppDelegate.swift registers
          // on the JOB_APPLY / MESSAGE / JOB_ACCEPTED categories. Those
          // buttons only started existing when that registration landed — iOS
          // had been dropping every unregistered category silently — so every
          // branch below is reachable only on a build that carries it. An
          // unknown id falls through to plain navigation, which is what a
          // server-side category added ahead of an app release should do.
          const actionId = action.actionId;
          if (actionId === "dismiss") return;
          // DEC-476: the member opened this notice from the push, so the bell and app icon stop counting it.
          void markPushNoticeRead(action.notification?.data?.notification_id);
          if (typeof link === "string" && link.startsWith("/")) {
            // Tag the navigation with ?ref=notif so the receiving page can
            // capture the attribution source via useJobRef().
            captureJobRef("notif");
            // CLAIM THE LAUNCH FIRST. A tap on a push notification while the
            // app is CLOSED is a cold launch: the app boots at "/",
            // NativeLaunchRouter resolves the default post-auth route async,
            // and — unless somebody claimed the launch — navigates there with
            // `replace: true`, throwing this link away. That is precisely the
            // race nativeLaunchMutex exists for, and the Universal-Link path
            // already claims it (routeIncomingUrl, deepLinkRouter.ts); the push-tap
            // path was the one participant that never did, so a tap from a
            // closed app landed on the default screen rather than on the thing
            // the notification was about.
            //
            // Claiming when the app was merely BACKGROUNDED is harmless:
            // NativeLaunchRouter only ever acts once, on its own mount, and
            // only when the initial path is "/".
            claimDeepLinkLaunch();

            const jobId = jobIdFromLink(link);

            // "Save" — the bookmark, not the application. Reuses the guest
            // save hook rather than writing here: rememberPendingSave stashes
            // the id in a tracked key and usePendingSaveConsumer upserts it
            // and toasts "Job saved" on the next Dashboard or JobDetail mount.
            // That matters because this handler can run during a COLD launch,
            // before a session exists — a write issued here would race
            // supabase-js's session hydration and fail as an anonymous
            // insert, which is the same class of loss the pending-token
            // buffer above exists to prevent. The consumer is gated on a real
            // user id, so the save lands once the session does. Navigating to
            // the job detail route both shows what was saved and guarantees a
            // consumer is mounted; without an id there is nothing to save, so
            // fall through to the link.
            if (actionId === "SAVE" && jobId) {
              rememberPendingSave(jobId);
              navigate(appendRef(`/jobs/${jobId}`, "notif"));
              return;
            }

            // "Apply" — open the apply sheet directly rather than dropping the
            // user on a feed to find the job again. `?quickApply=` is the
            // established param (jobIntent.postAuthDestination builds the same
            // URL for a guest returning from signup).
            if (actionId === "APPLY" && jobId) {
              navigate(appendRef(`/home?quickApply=${encodeURIComponent(jobId)}`, "notif"));
              return;
            }

            // "Reply" (MESSAGE) and "Message" (JOB_ACCEPTED) both mean: take
            // me to the conversation. When the notification is already a
            // message push its own link is the thread, so prefer it and only
            // fall back to the inbox.
            if (actionId === "REPLY" || actionId === "OPEN_THREAD") {
              const dest = link.startsWith("/messages") ? link : "/messages";
              navigate(appendRef(dest, "notif"));
              return;
            }

            // "View", "tap", and anything unrecognised.
            navigate(appendRef(link, "notif"));
          }
        });


        // Auto-register on every app boot when permission is already
        // granted. Capacitor's PushNotifications plugin does NOT cache or
        // re-emit the token across app launches — register() must be
        // called each session for the registration event to fire. Without
        // this, users who granted permission previously never get their
        // token persisted (the user-initiated requestPushPermission flow
        // is the only other call site, and it's gated behind a 30-day
        // snooze on the dashboard prompt). Idempotent + fast when already
        // registered.
        await syncNativeRegistration("boot");
        // A sign-in with no token in hand asks again (see the auth listener).
        attachAuthListenerOnce();
        // And on every return to the foreground: a person who turned
        // notifications on in iOS Settings, or whose row was removed while
        // the app sat in the background, is re-registered without waiting
        // for a cold launch.
        try {
          const { App } = await import("@capacitor/app");
          await App.addListener("appStateChange", ({ isActive }) => {
            if (isActive) void syncNativeRegistration("resume");
          });
        } catch (resumeErr) {
          report(resumeErr, { tags: { source: "push.resumeListener" } });
        }
      } catch (err) {
        report(err, { tags: { source: "useNativePushSetup" } });
      }
    })();
    // No cleanup: the listeners are process-lifetime (listenersAttached), and
    // App — the only mount — never unmounts.
  }, []); // setup-once: see NAVIGATE_REF note
}

/**
 * Trigger the OS-level permission prompt directly. Prefer
 * `requestPushPermissionWithRationale` from a React component so the user
 * sees a friendly pre-prompt first (Apple App Review requires this).
 */
export async function requestPushPermission(): Promise<boolean> {
  if (!isNativePlatform) return false;

  // HARD GATE — never raise the OS prompt for a signed-out user.
  //
  // iOS gives an app exactly ONE chance at this prompt for the lifetime of the
  // install. Once it is dismissed with "Don't Allow" the OS silently no-ops
  // every later requestPermissions() call, and the only recovery is the user
  // manually finding the app in Settings. So the prompt must be spent at a
  // moment the user has a reason to say yes.
  //
  // A guest has no such reason and, more concretely, CANNOT receive push at
  // all: savePushToken writes a push_tokens row keyed on user_id, so a token
  // obtained while signed out is discarded. Prompting them can only ever burn
  // the one shot for zero benefit.
  //
  // Observed on an iOS 26.1 sim during the 2026-08-08 audit: a cold launch as a
  // guest surfaced the native prompt over the Browse-jobs screen with no
  // preceding rationale dialog — i.e. something reached this function outside
  // the intended useRequestPushPermission → rationale flow. Rather than rely on
  // every present and future call site being disciplined, the chokepoint itself
  // now refuses. The deliberate flows are unaffected: NotificationPanel's
  // "Enable" tap and the high-intent nudges all run for signed-in users.
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      track("permission_skipped_guest", { kind: "push" });
      return false;
    }
  } catch (sessionErr) {
    // Fail CLOSED: if we cannot prove someone is signed in, do not spend the
    // one-shot prompt on them.
    report(sessionErr, { tags: { source: "requestPushPermission.sessionCheck" } });
    return false;
  }

  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const status = await PushNotifications.requestPermissions();
    // Keep the synchronous accessor in step with the answer the user just
    // gave — otherwise NotificationPanel keeps showing "Turn on
    // notifications" until the next cold launch re-primes the cache.
    publishNativePermission(status.receive, "request");
    if (status.receive === "granted") {
      await PushNotifications.register();
      return true;
    }
    track("permission_denied", { kind: "push" });
    return false;
  } catch (err) {
    report(err, { tags: { source: "requestPushPermission" } });
    return false;
  }
}

/**
 * Hook-friendly variant: shows the in-app rationale dialog FIRST, then
 * (on confirm) triggers the OS-level permission prompt.
 *
 * Works on both native (Capacitor PushNotifications.requestPermissions)
 * and web (Notification.requestPermission, then subscribeWebPush on a yes).
 * Using the same hook for both keeps the rationale UX consistent, which
 * is also what App Review looks for on the native side.
 *
 * Returns false on platforms that don't support notifications at all
 * (e.g. SSR or a browser without the Notification API).
 */
/**
 * What a push request ended in. "dismissed" means the person tapped Not now in
 * our own rationale dialog: no OS/browser prompt was shown, so whatever the
 * permission already was is not news and must not be reported as a refusal.
 * "refused" means the OS/browser was asked (or cannot be) and did not grant.
 */
export type PushRequestOutcome = "granted" | "refused" | "dismissed";

/** Like useRequestPushPermission, but says WHY a request was not granted. */
export function useRequestPushPermissionOutcome() {
  const { request } = usePermissionRationale();
  return () => requestPushPermissionOutcome(request);
}

/**
 * The body of useRequestPushPermissionOutcome, with the rationale's `request` passed in. Q2705 pass 3: signed-in
 * /jobs' feed (useNotifyWhenWorkLands) takes `request` from usePermissionRationale itself and loads this module on the
 * tap, so its first screen does not download this file (native-push, 3.7 KB gz) for a button only an empty feed shows.
 */
export async function requestPushPermissionOutcome(
  request: ReturnType<typeof usePermissionRationale>["request"],
): Promise<PushRequestOutcome> {
  if (!isNativePlatform && !isPushSupported()) return "refused";
  let asked = false;
  let granted = false;
  await request("notifications", async () => {
    asked = true;
    if (isNativePlatform) {
      granted = await requestPushPermission();
    } else {
      // FIRST, with nothing awaited before it: Safari shows the browser's
      // prompt only inside the tap. Then save this browser's subscription
      // (src/lib/webPush.ts waits for the service worker itself; it never
      // throws and reports its own failures).
      granted = await requestWebPushPermission();
      if (granted) await subscribeWebPushOnUse();
    }
  });
  if (granted) return "granted";
  return asked ? "refused" : "dismissed";
}

export function useRequestPushPermission() {
  const requestOutcome = useRequestPushPermissionOutcome();
  return async (): Promise<boolean> => (await requestOutcome()) === "granted";
}

/**
 * JOB-608 (fix queue 12-03 Q4-61): remove the account's OTHER push devices on the server, phones (push_tokens) and
 * browsers (push_subscriptions), so a device that was logged out stops getting this account's pushes. "Log out
 * everywhere" keeps none; a password reset keeps this device, which stays signed in. Never throws: sign-out and the
 * reset go on regardless, and a failure is reported. A server without the RPC yet (PGRST202) is not an error.
 */
export async function revokePushDevices(keep: "none" | "this_device"): Promise<void> {
  try {
    let keepToken: string | undefined;
    let keepEndpoint: string | undefined;
    if (keep === "this_device") {
      const endpoint = await currentWebPushEndpointOnUse();
      // Could not read this browser's subscription: removing "all but none" would cut this browser off too.
      if (endpoint === undefined) return;
      // Same on a phone that has not registered in this session yet: its own token is unknown, so keeping "none" would
      // remove this phone's row too. Skip, as for an unreadable browser endpoint.
      if (isNativePlatform && !currentDeviceToken) return;
      keepEndpoint = endpoint ?? undefined;
      keepToken = currentDeviceToken ?? undefined;
    }
    const { error } = await supabase.rpc("revoke_push_devices", { p_keep_token: keepToken, p_keep_endpoint: keepEndpoint });
    if (error && !isMissingRpcNamed(error, "revoke_push_devices")) {
      report(error, { severity: "warning", tags: { area: "push", op: "revokePushDevices" } });
    }
  } catch (err) {
    report(err, { severity: "warning", tags: { area: "push", op: "revokePushDevices" } });
  }
}

/**
 * Remove this device's push token for the signing-out user. Call on sign-out.
 *
 * Deletes by (user_id, token) when this session saw the device token, so
 * signing out here doesn't kill push on the user's other devices. On NATIVE,
 * when the token is unknown (registration never fired this session), it falls
 * back to the user-wide delete — the handed-off-device privacy leak
 * (F-PRIV-01) is worse than a re-registration on the next sign-in. On WEB the
 * fallback is skipped entirely; see the comment in the body.
 *
 * Best-effort — a failure never blocks logout — but it must NOT be silent:
 * a swallowed delete failure leaves the token behind and re-opens F-PRIV-01
 * with no trace. Surface both a returned Supabase `error` and any thrown
 * exception to monitoring, then let sign-out proceed regardless.
 */
export async function unregisterPushOnSignOut(userId: string) {
  try {
    // WEB SIGN-OUT MUST NEVER TOUCH NATIVE TOKENS.
    //
    // `push_tokens` only ever holds rows written by the native registration
    // listener (platform 'ios' | 'android') — web push persists its rows in
    // push_subscriptions instead, never here. So on web, `currentDeviceToken` is always null and the
    // user-wide fallback below would delete the user's PHONE tokens because
    // they signed out of a browser tab. That is all cost and no benefit: it
    // protects nothing on the device being signed out of (there is nothing
    // there to protect) and silently kills push on a device the user still
    // holds. The hand-off leak F-PRIV-01 the fallback exists for is a
    // shared-DEVICE concern, so scope the fallback to native.
    //
    // Web push (2026-10-29) is that shared-device concern on a browser: drop
    // THIS browser's push_subscriptions row (and its subscription) while the
    // session still exists. It never throws and reports its own failures.
    if (!isNativePlatform) await removeWebPushSubscriptionOnUse();
    if (!isNativePlatform && !currentDeviceToken) return;

    let query = supabase.from("push_tokens").delete().eq("user_id", userId);
    if (currentDeviceToken) query = query.eq("token", currentDeviceToken);
    // No unwrapMutation row-count guard: zero rows deleted is a legitimate
    // and common outcome here (the user never granted push, or already
    // signed out on this device), so an empty result is not a silent failure.
    const { error } = await query;
    if (error) {
      report(error, {
        severity: "warning",
        tags: { area: "push", op: "unregisterOnSignOut" },
      });
    }
  } catch (err) {
    report(err, {
      severity: "warning",
      tags: { area: "push", op: "unregisterOnSignOut" },
    });
  }
}
