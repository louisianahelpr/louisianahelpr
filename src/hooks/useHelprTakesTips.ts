/**
 * Can this Helpr receive a tip right now? Decided UP FRONT, from the same safe
 * profile read the hire row uses, so a tip is never offered and then refused at
 * the last tap (audit 2026-10-28 part 4, F29).
 *
 * JOB-389 (owner 2026-12-22): a missing bank no longer refuses a tip. The tip is
 * charged, saved, and sent once the Helpr adds their bank (create-payment,
 * heldTipRepay), so the only thing that says no here is the ID check. The tip
 * sheet says the tip is saved (tipSavedUntilBankLine) before anyone pays.
 *
 * Owner 2026-10-30: tips are blocked until the Helpr has verified their ID, so
 * while the ID check is on for this member (identity_check) an unverified Helpr
 * answers false too, and the line says why (is_id_verified, the same safe
 * profile read). create-payment, auto-tip-charge and declutter-checkout enforce it.
 *
 * Returns false only when the server SAID not ready. Loading, a read error or
 * no row is null ("unknown"): the surface keeps offering the tip and
 * create-payment stays the backstop, so an outage never hides a tip that
 * would have worked.
 *
 * A plain effect with a per-Helpr cache, not React Query: the Posted card's
 * face reads it, and that card renders in places (and tests) with no
 * QueryClientProvider above it.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";
import { pickRequestedProfile } from "@/lib/safeProfiles";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";

const CACHE_MS = 60_000;
/** tipWaitsOnId: the server's own answer (get_safe_profiles.tip_waits_on_id = payout_waits_on_identity), null when
 *  the RPC predates it or the caller is signed out; then the old computation from idVerified stands. */
type TipAnswer = { payoutReady: boolean; idVerified: boolean; tipWaitsOnId: boolean | null; firstName: string } | null;
const cache = new Map<string, { at: number; value: Promise<TipAnswer> }>();

function readTakesTips(helperId: string): Promise<TipAnswer> {
  const hit = cache.get(helperId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = (async () => {
    const { data, error } = await supabase.rpc("get_safe_profiles", { user_ids: [helperId] });
    if (error) {
      // Unknown, not "no": the tip stays offered and create-payment decides.
      report(error, { severity: "warning", tags: { source: "useHelprTakesTips" } });
      cache.delete(helperId);
      return null;
    }
    const row = pickRequestedProfile(data as { user_id: string; full_name?: string | null; is_payout_ready: boolean | null; is_id_verified?: boolean | null; tip_waits_on_id?: boolean | null }[] | null, helperId);
    return row
      ? {
          payoutReady: row.is_payout_ready === true,
          idVerified: row.is_id_verified === true,
          tipWaitsOnId: typeof row.tip_waits_on_id === "boolean" ? row.tip_waits_on_id : null,
          firstName: (row.full_name ?? "").trim().split(/\s+/)[0] ?? "",
        }
      : null;
  })();
  cache.set(helperId, { at: Date.now(), value });
  return value;
}

/** Test seam: forget every cached answer. */
export function __resetHelprTakesTipsCache() {
  cache.clear();
}

function useTipAnswer(helperId: string | null | undefined, enabled: boolean): TipAnswer {
  const [answer, setAnswer] = useState<{ id: string; value: TipAnswer } | null>(null);
  useEffect(() => {
    if (!enabled || !helperId) return;
    let live = true;
    readTakesTips(helperId).then(
      (value) => { if (live) setAnswer({ id: helperId, value }); },
      (err: unknown) => {
        // Unknown on a thrown read too (offline): the tip stays offered.
        report(err, { severity: "warning", tags: { source: "useHelprTakesTips" } });
        cache.delete(helperId);
      },
    );
    return () => { live = false; };
  }, [helperId, enabled]);
  return enabled && helperId && answer?.id === helperId ? answer.value : null;
}

export function useHelprTakesTips(helperId: string | null | undefined, enabled = true): boolean | null {
  const a = useTipAnswer(helperId, enabled);
  const idCheckOn = useIdentityCheckOnStore();
  if (!a) return null;
  // THE SERVER'S ANSWER WHEN IT GIVES ONE (Blockers 10, lead 2026-11-03): create-payment's tip gate decides on
  // payout_waits_on_identity, which also exempts a payee the switch is off for, or an enrolled test fixture; the
  // viewer's switch and is_id_verified alone hid a tip the server takes. An older RPC (no field): the old rule.
  if (a.tipWaitsOnId !== null) return !a.tipWaitsOnId;
  return !idCheckOn || a.idVerified;
}

/**
 * F108 (owner UI audit 2026-11-09): the poster's done job said "Paid to your Helpr. It's on its way to their bank."
 * while the Helpr card below said "Lexi hasn't added their bank yet". Measured on prod: job 28f8cff5 is released
 * and its payout_transfers row is paid, but the Helpr's payout account (get_safe_profiles.is_payout_ready) is not
 * ready, so the money waits in their account until a bank is added. Non-null (the Helpr's first name) only when the
 * read says payouts are NOT ready; unknown or ready is null, so the normal words stand.
 */
export function useHelprPayoutWaitsOnBank(helperId: string | null | undefined, enabled = true): { firstName: string } | null {
  const a = useTipAnswer(helperId, enabled);
  return a && !a.payoutReady ? { firstName: a.firstName } : null;
}

/** The released line while the Helpr's bank is missing (F108). Never says the money is on its way to a bank. */
export function paidWaitsOnBankLine(firstName: string | null | undefined): string {
  const first = (firstName ?? "").trim();
  return `Approved. ${first || "Your Helpr"} gets paid as soon as they add their bank.`;
}

/** True when the ID check is on and this Helpr has not verified: the tip waits on that, whatever their payout setup says. */
export function useTipWaitsOnId(helperId: string | null | undefined, enabled = true): boolean {
  const idCheckOn = useIdentityCheckOnStore();
  // No read at all while the switch is off.
  const a = useTipAnswer(helperId, enabled && idCheckOn);
  if (!idCheckOn || a === null) return false;
  // The server's answer when the RPC gives one (see useHelprTakesTips), else the old rule.
  return a.tipWaitsOnId !== null ? a.tipWaitsOnId : !a.idVerified;
}

/**
 * The one honest line a tip surface shows instead of the tip, when the Helpr can't receive one yet. It is shown BEFORE
 * any tip is tried, under a paid job, so it never says "Nothing was charged" (L27 JA-F1, 11-01: a completed poster read
 * that as the job itself not being charged). The server's refusal of a tip actually tried keeps its own words.
 */
export function tipsNotReadyLine(name: string | null | undefined, waitsOnId = false): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  // Audit 11-01 JA-61: this shows before any tip is tried, so it says when tips open, not "Nothing was charged".
  if (waitsOnId) {
    const who = first || wordInLang("mny.tip.thisHelpr", "this Helpr");
    return wordInLang("mny.tip.waitsOnId", `Tips open once ${who} finishes their ID check. The Tip button comes back here when they do.`, { name: who });
  }
  // The server refused for the ID check but this viewer's own switch reads off: say it is not open, without a wrong reason.
  return wordInLang("mny.tip.notOpenYet", `Tips aren't open for ${first || "this Helpr"} yet. The Tip button comes back here when they are.`, { name: first || wordInLang("mny.tip.thisHelpr", "this Helpr") });
}

/** JOB-389: what the poster reads before paying a tip to a Helpr with no bank yet. The tip is held, then sent in full. */
export function tipSavedUntilBankLine(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first
    ? wordInLang("mny.tip.savedUntilBank", `${first} hasn't added a bank yet. We save your tip and send it as soon as they do.`, { name: first })
    : wordInLang("mny.tip.savedUntilBankNoName", "Your Helpr hasn't added a bank yet. We save your tip and send it as soon as they do.");
}
