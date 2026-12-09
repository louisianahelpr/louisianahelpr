/**
 * usePermissionRationale — show a friendly "why we need this" dialog
 * BEFORE triggering the native iOS/Android permission prompt.
 *
 * Apple App Review specifically looks for this. Hitting users with a cold
 * native prompt ("Helpr Would Like to Access the Camera") with no context
 * is a common rejection reason and tanks accept rates.
 *
 * Usage:
 *   const { request } = usePermissionRationale();
 *   const granted = await request("camera", takePhoto);
 *   if (granted) {
 *     // photo was taken
 *   }
 */
import { useState, useCallback } from "react";
import { isNativePlatform } from "@/lib/nativeInit";
import { useLanguage } from "@/lib/i18n/language";
// FTU-0115 (12-03): perm.* (the explainer's words, English and Spanish) is registered by PermissionRationaleDialog.tsx,
// the lazy sheet that shows them, not here: this hook sits in Home's first-load chunk (browse-home-shared).

export type PermissionKind =
  | "camera"
  | "photos"
  | "location"
  | "declutter_location"
  | "shops_location"
  | "contacts"
  | "notifications"
  | "notifications_home_screen"
  | "en_route";

interface RationaleCopy {
  icon: string;
  title: string;
  body: string;
  /** Polish audit 11-27 #46: the words for a signed-out guest when `body` promises something only an account has
   *  (the location rows: "saved to your profile"). A guest has no profile, so the sheet never says it to them. */
  guestBody?: string;
  cta: string;
}

const COPY: Record<PermissionKind, RationaleCopy> = {
  camera: {
    icon: "📷",
    title: "Camera",
    // FTU-0129: listing and profile photos are public, so the sheet never promises every photo stays private.
    body: "Take photos for your listings, your profile and your jobs. Listing and profile photos are public. Job photos are shared only with the other person on the job.",
    cta: "Allow camera",
  },
  photos: {
    icon: "🖼️",
    title: "Photo library",
    body: "Pick existing photos from your library to show job details, completed work, or your portfolio. Helpr never reads photos you don't pick.",
    cta: "Choose from library",
  },
  location: {
    icon: "📍",
    title: "Location",
    // Says "saved to your profile" because, as of 2026-09-06, it is: the
    // granted fix is written to profiles.latitude/longitude rather than living
    // for five minutes in memory. A rationale string that lags the behaviour
    // is the same defect class as a control that does nothing, with worse
    // consequences — so this sentence and NSLocationWhenInUseUsageDescription
    // move whenever the write path does. The last clause is a promise the
    // database keeps: get_helper_distances_from_job returns a BAND, never a
    // distance (migration 20260907051731). FTU-1730: except en route, when the poster's TrackingMap follows the
    // Helpr's live job_tracking pin (OnTheWayNow.tsx), so the sheet says so instead of "never your exact location".
    body: "We use your location to show jobs near you, rank them by how close they are, and, if you're hired, show the person who hired you that you're on the way. It's only checked while you're using the app, and your most recent location is saved to your profile so nearby jobs still work next time. While you're on your way to a job, the person who hired you sees where you are on a map until you arrive. The rest of the time, people only see a rough distance, never your exact location.",
    guestBody: "We use your location to show jobs near you and rank them by how close they are. It's only checked while you're using the app. Other people only ever see a rough distance range, never your exact location.",
    cta: "Share location",
  },
  // Declutter's own reason for the SAME location read (useUserLocation with
  // rationale "declutter_location"): asked only when the member taps "Use my
  // location" on Declutter, never on landing, so the words are about items
  // and miles, not jobs or Helpr arrival. The saving clause is the same
  // promise as "location" above because the write path is the same one.
  declutter_location: {
    icon: "📍",
    title: "Location",
    body: "Declutter uses your location to show how far away each item is and to list the nearest items first. It's only checked while you're using the app, and your most recent location is saved to your profile. Other people never see your exact location.",
    guestBody: "Declutter uses your location to show how far away each item is and to list the nearest items first. It's only checked while you're using the app. Other people never see your exact location.",
    cta: "Share location",
  },
  // SHO-012: the same read from Shops, about shops.
  shops_location: {
    icon: "📍",
    title: "Location",
    body: "Shops uses your location to show how far away each shop is and to list the nearest shops first. It's only checked while you're using the app, and your most recent location is saved to your profile. Other people never see your exact location.",
    guestBody: "Shops uses your location to show how far away each shop is and to list the nearest shops first. It's only checked while you're using the app. Other people never see your exact location.",
    cta: "Share location",
  },
  // JOB-261 (deep audit 12-03): "I'm on my way" asks with its own words. The browse sheet above says "only checked
  // while you're using the app", but On my way starts a watch that keeps sharing with the screen off.
  en_route: {
    icon: "📍",
    title: "Share where you are on the way",
    body: "While you're on the way, the person who hired you sees where you are on a map, even with your screen off. Sharing stops when you tap I've arrived.",
    cta: "Share location",
  },
  contacts: {
    icon: "👥",
    title: "Contacts",
    body: "Only used if you choose to invite a friend by phone or email. Helpr doesn't upload your contacts to any server.",
    cta: "Invite friends",
  },
  notifications: {
    icon: "🔔",
    title: "Notifications",
    // For both sides: Browse asks a member looking for work too, so it can't speak only to posters
    // (audit 2026-10-29 A2-C24).
    body: "Get notified about messages, new jobs near you, offers on your items, and updates on jobs you've posted or are working on. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
    cta: "Turn on notifications",
  },
  // Web push (2026-10-29): iPhone and iPad Safari give web push ONLY to a site
  // added to the Home Screen (iOS 16.4+), so in a normal tab there is no prompt
  // to ask for. FTU-1575 (first-time user audit 12-03): the App Store app has
  // real push, so the sheet points there instead of a second Home Screen icon
  // (its button opens APP_STORE_URL, src/hooks/useWebPush.ts).
  notifications_home_screen: {
    icon: "🔔",
    title: "Get the app for notifications",
    body: "On iPhone, notifications come through the free Louisiana Helpr app. Sign in with the same account.",
    cta: "Get the app",
  },
};

/** The words an ask brings with it (title and line; FTU-1575: the "Get the app" sheet brings its button too, in the member's language). */
export type RationaleWords = { title: string; body: string; cta?: string };

interface State {
  open: boolean;
  kind: PermissionKind | null;
  resolve: ((granted: boolean) => void) | null;
  /** Called once, when the dialog has actually rendered this rationale (Q2003). */
  onShown?: (() => void) | null;
  /** Owner 11-20 (ease batch): the ask in context ("Want a ping when someone applies?"); null = the kind's own words. */
  words?: RationaleWords | null;
  /**
   * Apple guideline 5.1.1(iv) (iOS pre-build check, 11-20): in the native iOS app a pre-permission sheet may not offer
   * a way to decline or leave on our own screen. One "Continue", which always raises the OS prompt (its Allow /
   * Don't Allow is the choice); no "Not now", no X, no Escape or outside tap.
   */
  continueOnly?: boolean;
}

let externalState: State = { open: false, kind: null, resolve: null };
const listeners = new Set<(s: State) => void>();
const setState = (next: State) => {
  externalState = next;
  listeners.forEach((fn) => fn(next));
};

// Record of which permission kinds have already shown the rationale dialog
// AND been confirmed, kept on the DEVICE (localStorage), not the tab. Audit
// 2026-10-28 part 4, F13 + F34: a Helpr's day-of steps (on my way, arrived,
// done) each read the location, and with a per-tab record the "Location"
// explainer came back on every step once the app had been reopened, four
// times in one job, ending on "Mark Complete". It explains the OS prompt the
// first time it is needed; after a yes the OS remembers the answer itself.
// We only short-circuit on confirm: if the user said "Not now," we show the
// dialog again on the next ask so they can change their mind.
const CONFIRMED_KEY = "__helpr_rationale_confirmed";

function readConfirmedSet(): Set<PermissionKind> {
  try {
    const raw = localStorage.getItem(CONFIRMED_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as PermissionKind[]);
  } catch {
    // Silent by design: an unreadable record means "nothing confirmed yet",
    // so the user is shown the rationale dialog again. That is the
    // conservative direction — it can only ever ask more, never skip the
    // explanation before an OS permission prompt.
    return new Set();
  }
}

/**
 * Mark a permission kind as already explained, so the next `request()` skips
 * the rationale dialog and goes straight to the OS prompt.
 *
 * Exported for surfaces that ARE the rationale. The push nudge toast
 * ("Turn on notifications?" · Enable) is the case this exists for: tapping
 * Enable there used to open the rationale dialog, which asked the same
 * question a second time with the same two buttons (owner, 2026-08-30: "not
 * needed. i also clicked to turn on in the toast"). The user has already been
 * told why and already said yes; the only thing left to show them is the OS
 * prompt.
 */
export function markRationaleConfirmed(kind: PermissionKind) {
  markConfirmed(kind);
}

function markConfirmed(kind: PermissionKind) {
  try {
    const set = readConfirmedSet();
    set.add(kind);
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // localStorage unavailable in private mode / SSR — ignore.
  }
}

/**
 * A2-C23 (app audit 2026-10-28): opening the Browse map showed the "Location"
 * explainer over a blurred map although the browser had already granted
 * location. The explainer warms up the OS prompt; when the OS answer is
 * already yes there is no prompt left to explain. Only location is probed.
 */
const LOCATION_KINDS: ReadonlySet<PermissionKind> = new Set(["location", "declutter_location", "shops_location"]);

async function webGeolocationGranted(): Promise<boolean> {
  const status = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
  return status?.state === "granted";
}

async function nativeLocationGranted(): Promise<boolean> {
  // Destructured, never awaited as the plugin object (thenable assimilation).
  const { Geolocation } = await import("@capacitor/geolocation");
  const p = await Geolocation.checkPermissions();
  return p.location === "granted" || p.coarseLocation === "granted";
}

/**
 * Null when there is nothing to ask (not a location kind, or no permissions
 * API on this browser), so those callers keep the synchronous path below.
 * A probe that throws reads as "not granted": the explainer shows, which is
 * the conservative direction (it can only ask more, never skip it).
 */
function osAlreadyGranted(kind: PermissionKind): Promise<boolean> | null {
  if (!LOCATION_KINDS.has(kind)) return null;
  if (!isNativePlatform && (typeof navigator === "undefined" || !navigator.permissions?.query)) return null;
  return (isNativePlatform ? nativeLocationGranted() : webGeolocationGranted()).catch((err: unknown) => {
    console.warn("[permissions] could not read the location permission; explaining first", err);
    return false;
  });
}

/**
 * Page-level hook for components that need to request a permission.
 * Returns `request(kind, onGranted)` — shows rationale on first ask,
 * then on confirm runs the actual native API call (which triggers
 * the OS prompt). Subsequent asks for the same kind in the same
 * device skip the rationale (user has already opted in once).
 */
export function usePermissionRationale() {
  const request = useCallback(
    async (
      kind: PermissionKind,
      runNativeCall: () => Promise<void> | void,
    ): Promise<boolean> => {
      // Already confirmed this kind on this device — skip the dialog
      // and go straight to the native call.
      if (readConfirmedSet().has(kind)) {
        try {
          await runNativeCall();
          return true;
        } catch {
          // Silent by design: `runNativeCall` is the caller's own OS
          // permission request, and the overwhelmingly common rejection is
          // the user declining. `false` is the honest answer and the caller
          // owns what to show; anything worth reporting belongs there, where
          // the specific permission is known.
          return false;
        }
      }
      const probe = osAlreadyGranted(kind);
      if (!probe) return explainThenRun(kind, runNativeCall);
      const granted = await probe;
      if (granted) {
        // The OS already said yes (A2-C23): nothing to explain, and later
        // asks take the fast path above.
        markConfirmed(kind);
        try {
          await runNativeCall();
          return true;
        } catch {
          // Silent by design — same as the fast path above: `false` is the
          // honest answer and the caller owns what to show.
          return false;
        }
      }
      return explainThenRun(kind, runNativeCall);
    },
    [],
  );

  return { request };
}

/**
 * Always show the explainer for `kind`, even when it was confirmed before, and
 * run `run` only on a yes (inside the sheet's button tap). For asks that ARE
 * the moment to explain, such as web push after a job action (useWebPush.ts).
 */
export function explainPermission(
  kind: PermissionKind,
  run: () => Promise<void> | void,
  opts?: { onShown?: () => void; words?: RationaleWords; continueOnly?: boolean },
): Promise<boolean> {
  return explainThenRun(kind, run, opts?.onShown, opts?.words, opts?.continueOnly === true);
}

/**
 * Q2003: the dialog calls this once it has rendered the open rationale, so a caller can record "shown" only
 * when it really was (a page that unloads first, as a post leaving for Stripe does, never counts as asked).
 */
export function __markRationaleShown(): void {
  const fn = externalState.onShown;
  if (!fn) return;
  externalState.onShown = null;
  try {
    fn();
  } catch (err) {
    // The caller's bookkeeping must never break the dialog it is shown in.
    console.warn("[permissions] onShown failed", err);
  }
}

/** Open the explainer; on a yes, record it and run the OS call. */
function explainThenRun(kind: PermissionKind, runNativeCall: () => Promise<void> | void, onShown?: () => void, words?: RationaleWords, continueOnly = false): Promise<boolean> {
  return new Promise((resolve) => {
    setState({
      open: true,
      kind,
      onShown: onShown ?? null,
      words: words ?? null,
      continueOnly,
      resolve: async (confirmed: boolean) => {
        if (!confirmed) {
          resolve(false);
          return;
        }
        markConfirmed(kind);
        try {
          await runNativeCall();
          resolve(true);
        } catch {
          // Silent by design — same as the fast path in request(): a declined
          // OS prompt is the normal outcome, and the caller decides what to
          // do with `false`.
          resolve(false);
        }
      },
    });
  });
}

/** FTU-0115: the kind's words from esPermission.ts (t() falls back to English until the Spanish chunk arrives). */
function spanishCopy(kind: PermissionKind, tr: ReturnType<typeof useLanguage>["t"]): RationaleCopy {
  const guest =
    kind === "location" || kind === "declutter_location" || kind === "shops_location" ? tr(`perm.${kind}.guestBody`) : undefined;
  return {
    icon: COPY[kind].icon,
    title: tr(`perm.${kind}.title`),
    body: tr(`perm.${kind}.body`),
    guestBody: guest,
    cta: tr(`perm.${kind}.cta`),
  };
}

/**
 * Subscriber for the global rationale dialog component.
 * Mounted once at the app root; reads state, renders the dialog.
 */
export function usePermissionRationaleState() {
  const [state, setLocal] = useState<State>(externalState);
  const subscribe = useCallback((fn: (s: State) => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  // FTU-0115: re-render when the language (or the Spanish dictionary) changes.
  const { lang, t } = useLanguage();
  // sync
  if (state !== externalState) setLocal(externalState);
  // FTU-0115 (12-03): a Spanish member's sheet reads perm.* (esPermission.ts); English stays COPY's own words.
  const kindCopy = state.kind ? (lang === "es" ? spanishCopy(state.kind, t) : COPY[state.kind]) : null;
  // Owner 11-20: an ask in context keeps the kind's icon and button, with its own question and line.
  // An ask in context brings its own line, so the kind's guest line (#46) does not replace it.
  const base = kindCopy ? (state.words ? { ...kindCopy, ...state.words, guestBody: undefined } : kindCopy) : null;
  // 5.1.1(iv): the one button says what it does next (the OS prompt follows), not "Turn on notifications".
  const copy = base && state.continueOnly ? { ...base, cta: lang === "es" ? t("perm.continue") : "Continue" } : base;
  const notNow = lang === "es" ? t("perm.notNow") : "Not now";
  return { state, subscribe, copy, notNow, setState };
}

export const __resolveRationale = (granted: boolean) => {
  externalState.resolve?.(granted);
  setState({ open: false, kind: null, resolve: null });
};
