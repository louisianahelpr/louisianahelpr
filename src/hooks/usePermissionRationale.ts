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
import { isNativeIos, isNativePlatform } from "@/lib/nativeInit";
// FTU-0115 (12-03): perm.* (the explainer's words, English and Spanish) is registered by PermissionRationaleDialog.tsx,
// the lazy sheet that shows them, not here: this hook sits in Home's first-load chunk (browse-home-shared).
// For the same reason the English words (COPY) and the sheet's word picking live in permissionRationaleCopy.ts.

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

/** The words an ask brings with it (title and line; FTU-1575: the "Get the app" sheet brings its button too, in the member's language). */
export type RationaleWords = { title: string; body: string; cta?: string };

export interface State {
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
   * Don't Allow is the choice); no "Not now", no X, no Escape or outside tap. Apple's design guide says the same
   * (Human Interface Guidelines, Privacy, read 2026-12-28): "Include only one button and make it clear that it opens
   * the system alert", titled "a term like 'Continue' or 'Next'", never "Allow", with no close or cancel.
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

/** What the phone or browser has already answered. "denied" is only told apart on iOS, which asks once and never again. */
type OsAnswer = "granted" | "denied" | "undecided";

/** The iPhone and iPad app: the only place Apple's rule (IPH-09, `continueOnly` above) applies. */
const inIosApp = () => isNativePlatform && isNativeIos;

async function webGeolocationGranted(): Promise<boolean> {
  const status = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
  return status?.state === "granted";
}

async function nativeLocationAnswer(): Promise<OsAnswer> {
  // Destructured, never awaited as the plugin object (thenable assimilation).
  const { Geolocation } = await import("@capacitor/geolocation");
  const p = await Geolocation.checkPermissions();
  if (p.location === "granted" || p.coarseLocation === "granted") return "granted";
  return inIosApp() && p.location === "denied" ? "denied" : "undecided";
}

/** iOS only: what it already answered for the kinds that are not a plain location read. */
async function iosAnswer(kind: PermissionKind): Promise<OsAnswer> {
  if (kind === "en_route") return nativeLocationAnswer();
  if (kind === "notifications") {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    return decided((await PushNotifications.checkPermissions()).receive);
  }
  if (kind === "camera" || kind === "photos") {
    const { Camera } = await import("@capacitor/camera");
    return decided((await Camera.checkPermissions())[kind]);
  }
  return "undecided";
}
const decided = (state: string): OsAnswer =>
  state === "granted" || state === "limited" ? "granted" : state === "denied" ? "denied" : "undecided";

/**
 * Null when there is nothing to ask (not a location kind, or no permissions
 * API on this browser), so those callers keep the synchronous path below.
 * A probe that throws reads as "undecided": the explainer shows, which is
 * the conservative direction (it can only ask more, never skip it).
 */
function osAnswer(kind: PermissionKind): Promise<OsAnswer> | null {
  const unread = (err: unknown): OsAnswer => {
    console.warn("[permissions] could not read the permission; explaining first", err);
    return "undecided";
  };
  if (!LOCATION_KINDS.has(kind)) return inIosApp() ? iosAnswer(kind).catch(unread) : null;
  if (isNativePlatform) return nativeLocationAnswer().catch(unread);
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return null;
  return webGeolocationGranted().then((yes): OsAnswer => (yes ? "granted" : "undecided")).catch(unread);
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
      const probe = osAnswer(kind);
      if (!probe) return explainThenRun(kind, runNativeCall);
      const answer = await probe;
      // JOB-261: "I'm on my way" says that sharing goes on with the screen off. With location already allowed no Apple
      // question follows, so that sheet is our own notice, and it keeps its way out.
      if (answer === "granted" && kind === "en_route") return explainThenRun(kind, runNativeCall, undefined, undefined, false);
      if (answer !== "undecided") {
        // The OS already said yes (A2-C23): nothing to explain, and later
        // asks take the fast path above. A no on iOS (IPH-12): its question
        // never comes again, so a sheet leading to it would lead nowhere; the
        // call fails at once and the caller says where the setting is.
        if (answer === "granted") markConfirmed(kind);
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
  return explainThenRun(kind, run, opts?.onShown, opts?.words, opts?.continueOnly);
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

/**
 * Open the explainer; on a yes, record it and run the OS call.
 * In the iOS app the sheet is Continue-only unless a caller has checked that no Apple question follows (IPH-09): the
 * rule holds here, for every ask, and is not an option each caller has to remember.
 */
function explainThenRun(kind: PermissionKind, runNativeCall: () => Promise<void> | void, onShown?: () => void, words?: RationaleWords, continueOnly = inIosApp()): Promise<boolean> {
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
  // sync
  if (state !== externalState) setLocal(externalState);
  // The sheet's words (English COPY, Spanish perm.*) live in permissionRationaleCopy.ts, read by the lazy
  // PermissionRationaleDialog through usePermissionRationaleSheet, so they stay off Home's first load.
  return { state, subscribe, setState };
}

export const __resolveRationale = (granted: boolean) => {
  externalState.resolve?.(granted);
  setState({ open: false, kind: null, resolve: null });
};
