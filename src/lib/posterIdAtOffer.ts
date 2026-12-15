/**
 * The poster's ID check is asked when they SEND AN OFFER, never when they post (owner 2026-11-20; migration
 * 20261120205350_poster_id_at_offer_not_post). The server refuses with 'identity_required_to_offer' on every write that
 * puts a Helpr on the poster's job: a direct offer at post time, a hire (accept_application / at the suggested time),
 * an instant booking, a crew seat, series dates, or booking an agreed quote. Each of those call sites answers the
 * refusal here: the one ID sheet opens (reason "post": the poster's moment, now at the offer) and the words say why.
 *
 * Kept free of a static import of @/lib/identityCheck (it loads on demand, only on that refusal), like the Shops
 * reader was, so no hire screen pulls the ID sheet's chunk.
 * Guards: src/test/posterIdAtOffer.test.ts, src/test/noProactiveIdEntryPoints.test.ts.
 */
import { useEffect, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { hasIdBadge } from "@/lib/awardGate";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { report } from "@/lib/errorLogger";
import { OFFER_DRAFT_PREFIX, OFFER_RESUME_KEY } from "@/lib/offerSessionKeys";

const POSTER_ID_AT_OFFER_EN = "Verify your ID with Stripe before you send an offer. It takes about 2 minutes, once. Then send it again.";

/** The words for the refusal, in the member's language once Spanish has loaded (jp.idAtOffer). */
export function posterIdAtOfferCopy(): string {
  return wordInLang("jp.idAtOffer", POSTER_ID_AT_OFFER_EN);
}

/** Is this the server's refusal of an unverified poster's offer? */
export function isPosterIdRefusal(err: unknown): boolean {
  const raw = typeof err === "string" ? err : (err as { message?: unknown } | null)?.message;
  const m = typeof raw === "string" ? raw : "";
  return /(^|[^a-z_])identity_required_to_offer($|[^a-z_])/.test(m);
}

/**
 * Open the ID sheet for that refusal. Resolves true when it opened; false when the error is something else, or the
 * sheet could not open (ID check switched off, or its code failed to load), so the caller still shows its words.
 */
export async function openPosterIdCheckFor(err: unknown): Promise<boolean> {
  if (!isPosterIdRefusal(err)) return false;
  const { openIdentityCheck } = await import("@/lib/identityCheck");
  return openIdentityCheck("post");
}

/**
 * FTU-0741: the Hire sheet's own open, for the refusal or the words the hire handler threw for it (it may have opened
 * the sheet already; opening is idempotent). True when the sheet is open, so the Hire sheet can step aside.
 */
export async function openPosterIdCheckForRefusalOrWords(err: unknown): Promise<boolean> {
  if (!isPosterIdRefusalOrItsWords(err)) return false;
  const { openIdentityCheck } = await import("@/lib/identityCheck");
  return openIdentityCheck("post");
}

/**
 * FTU-1436 / FTU-1701 (audit 12-03): a poster learned about the ID check only by failing: the Hire sheet said nothing,
 * the offer was refused, and their message and answer-by window were gone. At the offer itself (the one moment the
 * owner set, 2026-11-20; nothing here starts the check), an unverified poster reads one line first. Off while the ID
 * check switch is off or unknown, for a test account (the server's carve-out), and once verified. The server decides.
 */
export function posterIdComesFirst(idCheckOn: boolean, profile: { idv_status?: string | null; is_seed?: boolean | null } | null | undefined): boolean {
  return idCheckOn && !!profile && profile.is_seed !== true && !hasIdBadge(profile.idv_status);
}

const POSTER_ID_FIRST_EN = "Your first offer: Stripe checks a photo ID and a selfie before it goes out. It takes about 2 minutes, once.";

/** That line, in the member's language once Spanish has loaded (jp.idFirstOffer). */
export function posterIdFirstLine(): string {
  return wordInLang("jp.idFirstOffer", POSTER_ID_FIRST_EN);
}

type IdRow = { idv_status: string | null; is_seed: boolean | null };

/**
 * posterIdComesFirst for the signed-in poster, read when an offer sheet opens (`open`) and only while the ID check is
 * on. Self-contained (no QueryClient; the Supabase client loads on demand), and quiet on failure: an unreadable answer
 * shows no line, and the server still holds the gate.
 */
export function usePosterIdComesFirst(open: boolean): boolean {
  const idOn = useIdentityCheckOnStore();
  const [me, setMe] = useState<IdRow | null>(null);
  useEffect(() => {
    if (!idOn || !open) return;
    let live = true;
    void (async () => {
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data: auth } = await supabase.auth.getSession();
        const uid = auth.session?.user?.id;
        if (!uid) return;
        const { data, error } = await supabase.from("profiles").select("idv_status, is_seed").eq("user_id", uid).maybeSingle();
        if (error) throw error;
        if (live) setMe((data as IdRow | null) ?? null);
      } catch (e) {
        report(e, { severity: "warning", tags: { area: "identity", op: "usePosterIdComesFirst" } });
      }
    })();
    return () => {
      live = false;
    };
  }, [idOn, open]);
  return posterIdComesFirst(idOn, me);
}

/**
 * FTU-1701 (audit 12-03): the Hire sheet's message and answer-by window were lost when an offer was refused for the
 * poster's ID check: on the web Stripe opens in the same tab, and the dialog and what was typed are gone on return.
 * A send that does not go out keeps them here (session storage, keyed by the application), and the Hire sheet for the
 * same application fills them back in. A send that goes out clears them. Gone with the tab, at sign-out
 * (offerSessionKeys.ts), and after 2 hours.
 */
const OFFER_DRAFT_MAX_MS = 2 * 60 * 60 * 1000;

export type OfferDraft = { message: string; hours: string };

export function saveOfferDraft(key: string | null | undefined, draft: OfferDraft): void {
  if (!key) return;
  try {
    sessionStorage.setItem(OFFER_DRAFT_PREFIX + key, JSON.stringify({ ...draft, at: Date.now() }));
  } catch {
    // Storage blocked or full: the sheet opens empty next time, as it did before. The offer itself is unaffected.
  }
}

export function readOfferDraft(key: string | null | undefined, now: number = Date.now()): OfferDraft | null {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(OFFER_DRAFT_PREFIX + key);
    if (!raw) return null;
    const v = JSON.parse(raw) as { message?: unknown; hours?: unknown; at?: unknown };
    const at = typeof v.at === "number" ? v.at : 0;
    if (!(now - at >= 0 && now - at <= OFFER_DRAFT_MAX_MS)) {
      sessionStorage.removeItem(OFFER_DRAFT_PREFIX + key);
      return null;
    }
    return { message: typeof v.message === "string" ? v.message : "", hours: typeof v.hours === "string" ? v.hours : "" };
  } catch {
    // Unreadable (blocked storage or a hand-edited value): no draft, the sheet opens empty.
    return null;
  }
}

export function clearOfferDraft(key: string | null | undefined): void {
  if (!key) return;
  try {
    sessionStorage.removeItem(OFFER_DRAFT_PREFIX + key);
  } catch {
    // Storage blocked: there was nothing saved to clear.
  }
}

/** Is this the offer refusal for the poster's ID, as the server sends it or as the hire handler re-words it? */
export function isPosterIdRefusalOrItsWords(err: unknown): boolean {
  if (isPosterIdRefusal(err)) return true;
  const m = (err as { message?: unknown } | null)?.message;
  return typeof m === "string" && (m === POSTER_ID_AT_OFFER_EN || m === posterIdAtOfferCopy());
}

/**
 * FTU-1701 (audit 12-03): after a Hire refused for the poster's ID, the poster had to find the applicant and press Hire
 * again once verified. The Hire sheet notes which job and application it was (session storage, 2 hours, cleared at
 * sign-out), and once the poster is verified the Posted list reopens that Hire sheet with the saved message and window
 * (useResumeOfferAfterId). It never sends on its own: the poster still taps Hire.
 */
export type OfferResume = { jobId: string; applicationId: string };
const OFFER_RESUME_MAX_MS = 2 * 60 * 60 * 1000;
/** Fired when a note is written, so a Posted list already on screen starts watching for the check to finish. */
export const OFFER_RESUME_EVENT = "lh:offer-resume-noted";

export function noteOfferResume(resume: OfferResume): void {
  try {
    sessionStorage.setItem(OFFER_RESUME_KEY, JSON.stringify({ ...resume, at: Date.now() }));
  } catch {
    // Storage blocked: once verified the poster opens the Hire sheet by hand, as before.
    return;
  }
  window.dispatchEvent(new Event(OFFER_RESUME_EVENT));
}

export function readOfferResume(now: number = Date.now()): OfferResume | null {
  try {
    const raw = sessionStorage.getItem(OFFER_RESUME_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { jobId?: unknown; applicationId?: unknown; at?: unknown };
    const at = typeof v.at === "number" ? v.at : 0;
    if (!(now - at >= 0 && now - at <= OFFER_RESUME_MAX_MS) || typeof v.jobId !== "string" || typeof v.applicationId !== "string") {
      sessionStorage.removeItem(OFFER_RESUME_KEY);
      return null;
    }
    return { jobId: v.jobId, applicationId: v.applicationId };
  } catch {
    // Unreadable (blocked storage or a hand-edited value): nothing to reopen.
    return null;
  }
}

export function clearOfferResume(): void {
  try {
    sessionStorage.removeItem(OFFER_RESUME_KEY);
  } catch {
    // Storage blocked: there was nothing saved to clear.
  }
}

/**
 * JOB-170 (audit 12-03): a Hire refused for the poster's own ID is a step, not a failure, so the Hire sheet shows it as
 * a plain line, and takes it away once the poster is verified (on native the sheet stays open under the ID sheet).
 * `cb` runs at each close of the ID sheet that leaves the poster verified; the returned function stops listening.
 */
export function whenPosterVerifiedAfterIdSheet(cb: () => void): () => void {
  let live = true;
  let off: (() => void) | null = null;
  void (async () => {
    try {
      const m = await import("@/lib/identityCheck");
      if (!live) return;
      off = m.onIdentitySheetClosed(() => {
        void (async () => {
          try {
            const { supabase } = await import("@/integrations/supabase/client");
            const { data: auth } = await supabase.auth.getSession();
            const uid = auth.session?.user?.id;
            if (!uid) return;
            const { data, error } = await supabase.from("profiles").select("idv_status").eq("user_id", uid).maybeSingle();
            if (error) throw error;
            if (live && hasIdBadge((data as { idv_status?: string | null } | null)?.idv_status ?? null)) cb();
          } catch (e) {
            // Quiet: the line stays, and the next Hire goes to the server, which decides.
            report(e, { severity: "warning", tags: { area: "identity", op: "whenPosterVerifiedAfterIdSheet" } });
          }
        })();
      });
    } catch (e) {
      report(e, { severity: "warning", tags: { area: "identity", op: "whenPosterVerifiedAfterIdSheet" } });
    }
  })();
  return () => {
    live = false;
    off?.();
  };
}
