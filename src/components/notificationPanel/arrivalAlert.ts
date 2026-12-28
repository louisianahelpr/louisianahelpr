import { report } from "@/lib/errorLogger";
import { loadModule } from "@/lib/loadModule";
import { isNativePlatform } from "@/lib/nativeInit";
import { notificationDestination } from "./notificationDestination";
import { arrivalMayAlert } from "./arrivalGate";
import { sendersOwnWords } from "../../../supabase/functions/_shared/messageAlert";
import type { Notification } from "./types";

/**
 * What a mounted bell adds to a live arrival on the website: a toast that says what arrived, with a View button, plus
 * the chime and a vibration. Moved out of NotificationPanel.tsx (its god-component ratchet, Q104 landing).
 *
 * JOB-607 / FTU-0498 (fix queue 12-03 Q4-61): no local system pop-up any more. The server's web push delivers the
 * alert while the tab is in the background, and it is the one that honours the member's Push switch, category
 * switches and quiet hours, so the old hidden-tab pop-up made every alert arrive twice and ignored all of those. The
 * chime and toast now play only on a visible tab, with Push on, outside quiet hours, never for job matches or
 * giveaway reminders, and never for the chat the member is reading (arrivalGate.ts).
 */
let goTo: ((path: string) => void) | null = null;

/** The Inbox icon hands over its router navigate, so the toast's View opens the row's page in the app. */
export function setArrivalNavigate(navigate: ((path: string) => void) | null): void {
  goTo = navigate;
}

function chime() {
  try {
    const ctx = new (window.AudioContext || (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(830, ctx.currentTime);
    osc.frequency.setValueAtTime(990, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.3);
    // Browsers cap concurrent AudioContexts (~6); without this
    // the chime silently stops firing after a handful of
    // notifications. Release it once the tone finishes.
    osc.onended = () => { ctx.close().catch(() => {}); };
  } catch {
    // Best effort, never reported: no AudioContext (old WebView, autoplay policy) just means no chime;
    // the badge and the row itself still arrive. Same as when this lived in NotificationPanel.tsx.
  }
}

export function alertNotificationArrival(n: Notification): void {
  arrivalAlerted(n).catch((err: unknown) => report(err, { severity: "warning", tags: { area: "notifications", op: "arrivalAlert" } }));
}

/** Resolves true when it chimed (and, on the website, showed the toast). The realtime listener does not wait on it. */
export async function arrivalAlerted(n: Notification): Promise<boolean> {
  if (!(await arrivalMayAlert(n))) return false;
  chime();
  if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
  // JOB-607: in the iPhone/Android app the push listener (nativePush.ts pushNotificationReceived) already shows this
  // toast when the push lands with the app open, so a second one here would make every notice arrive twice.
  if (isNativePlatform) return true;
  // The same toast the app shows for a push that lands while it is open (nativePush.ts), in the reader's language.
  // loadModule: a tab left open across a release gets no file back and is about to reload itself; the row is in the
  // Inbox either way (live error log, 12-27: "reading 'noticeInSpanish'").
  const [ui, lang, es] = await Promise.all([
    loadModule(() => import("sonner")), loadModule(() => import("@/lib/i18n/language")),
    loadModule(() => import("@/lib/i18n/noticeEs")), loadModule(() => import("@/lib/i18n/enNotifications")),
  ]);
  if (!ui || !lang || !es) return true;
  const { toast } = ui;
  const { t, getLang } = lang;
  const { noticeInSpanish } = es;
  const say = (text: string | undefined) => (text && getLang() === "es" ? noticeInSpanish(text, sendersOwnWords(n.type === "message", n.title)) : text);
  // Same resolution as a tap in the panel: a realtime row never opens somewhere different from the row itself.
  const to = notificationDestination(n);
  toast(say(n.title) || t("notif.toastNew"), {
    description: say(n.message) || undefined,
    action: to && goTo ? { label: t("notif.view"), onClick: () => goTo?.(to) } : undefined,
  });
  return true;
}
