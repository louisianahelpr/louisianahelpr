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
