/**
 * The permission explainer's words: the English COPY table per kind, the Spanish perm.* lookup, and the pick the
 * sheet shows (an ask in context, the guest line, iOS "Continue"). Read only by the lazy PermissionRationaleDialog,
 * so none of it rides Home's first load: usePermissionRationale.ts (browse-home-shared) holds only the ask's state.
 */
import { isNativePlatform } from "@/lib/nativeInit";
import { useLanguage } from "@/lib/i18n/language";
import { usePermissionRationaleState, type PermissionKind } from "@/hooks/usePermissionRationale";

export interface RationaleCopy {
  icon: string;
  title: string;
  body: string;
  /** Polish audit 11-27 #46: the words for a signed-out guest when `body` promises something only an account has
   *  (the location rows: "saved to your profile"). A guest has no profile, so the sheet never says it to them. */
  guestBody?: string;
  cta: string;
  /** W-LOCWORDS: the words in a browser, where the position stops when the tab does. */
  webBody?: string;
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
    body: "We use your location to show jobs near you, rank them by how close they are, and, if you're hired, show the person who hired you that you're on the way. Your most recent location is saved to your profile so nearby jobs still work next time. It's only checked while you're using the app, except on the way to a job: from I'm on my way until you tap I've arrived, the person who hired you sees where you are on a map. The rest of the time, people only see a rough distance, never your exact location, unless you send it to them in a chat.",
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
    webBody: "While you're on the way, the person who hired you sees where you are on a map. Keep Helpr open: sharing stops if you close it, and when you tap I've arrived.",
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

/** FTU-0115: the kind's words from esPermission.ts (t() falls back to English until the Spanish chunk arrives). */
function spanishCopy(kind: PermissionKind, tr: ReturnType<typeof useLanguage>["t"]): RationaleCopy {
  const guest =
    kind === "location" || kind === "declutter_location" || kind === "shops_location" ? tr(`perm.${kind}.guestBody`) : undefined;
  return {
    icon: COPY[kind].icon,
    title: tr(`perm.${kind}.title`),
    body: tr(`perm.${kind}.body`),
    guestBody: guest,
    webBody: kind === "en_route" ? tr("perm.en_route.webBody") : undefined,
    cta: tr(`perm.${kind}.cta`),
  };
}

/** The open ask plus the words its sheet shows, in the member's language. */
export function usePermissionRationaleSheet() {
  const { state, subscribe, setState } = usePermissionRationaleState();
  // FTU-0115: re-render when the language (or the Spanish dictionary) changes.
  const { lang, t } = useLanguage();
  // FTU-0115 (12-03): a Spanish member's sheet reads perm.* (esPermission.ts); English stays COPY's own words.
  const words = state.kind ? (lang === "es" ? spanishCopy(state.kind, t) : COPY[state.kind]) : null;
  const kindCopy = words?.webBody && !isNativePlatform ? { ...words, body: words.webBody } : words;
  // Owner 11-20: an ask in context keeps the kind's icon and button, with its own question and line.
  // An ask in context brings its own line, so the kind's guest line (#46) does not replace it.
  const base = kindCopy ? (state.words ? { ...kindCopy, ...state.words, guestBody: undefined } : kindCopy) : null;
  // 5.1.1(iv): the one button says what it does next (the OS prompt follows), not "Turn on notifications".
  const copy = base && state.continueOnly ? { ...base, cta: lang === "es" ? t("perm.continue") : "Continue" } : base;
  const notNow = lang === "es" ? t("perm.notNow") : "Not now";
  return { state, subscribe, copy, notNow, setState };
}
