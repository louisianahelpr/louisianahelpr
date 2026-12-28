import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import type { GiftCardRow } from "./types";
import { isAwaitingPayment, isUnpaidCheckout } from "./unpaidCheckout";

/*
 * The two gift-card list reads of GiftCard.tsx, out of the page (it paid for
 * its Q571 offline states this way; componentSizeRatchet). isError is
 * load-bearing on both: these are real, paid gift cards, and a failed read
 * must read as a failure, never as "nothing here yet".
 */

// Only while 20261207183228 is not live yet (the web can ship before db-deploy): the old direct read, never naming
// recipient_email or claim_token, so even then no address the sender didn't type reaches the browser. A typed gift
// says "your recipient" for that window.
const SENT_FALLBACK_COLUMNS =
  "id, donor_id, recipient_id, amount, status, payment_status, message, category, parish, job_id, expires_at, created_at, redeemed_at, occasion, design_id";

/**
 * FTU-0663 / FTU-1341: the sender's rows come from get_my_sent_gift_cards (newest first). It hands back
 * recipient_email only when the sender typed it, so a member picked by name never reaches this browser by address;
 * the sender has no gift_cards SELECT branch any more (migration 20261207183228).
 */
async function readSentRows(userId: string): Promise<GiftCardRow[]> {
  const res = await supabase.rpc("get_my_sent_gift_cards");
  // Q1182: any refusal but "not deployed yet" throws through unwrap(), which keeps the HTTP status the retry policy reads.
  if (!res.error || !isMissingRpcNamed(res.error, "get_my_sent_gift_cards")) return ((unwrap(res) ?? []) as unknown) as GiftCardRow[];
  return unwrap(
    await supabase
      .from("gift_cards" as never)
      .select(SENT_FALLBACK_COLUMNS)
      .eq("donor_id", userId)
      .order("created_at", { ascending: false }),
  ) as unknown as GiftCardRow[];
}

/** Gift cards I sent, newest first. */
export async function fetchSentGiftCards(userId: string): Promise<GiftCardRow[]> {
  try {
    const rows = await readSentRows(userId);
    // FTU-0663: a claimed gift names its recipient as "First L." (get_safe_profiles), not by an email the sender may
    // never have typed. Cosmetic: a failed lookup keeps the rows (CreditCard then says "your recipient").
    const recipientIds = [...new Set(rows.map((r) => r.recipient_id).filter((id): id is string => !!id))];
    if (recipientIds.length === 0) return rows;
    try {
      const people = (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: recipientIds })) ?? []) as Array<{
        user_id: string;
        full_name: string | null;
      }>;
      const nameById = new Map(people.map((p) => [p.user_id, p.full_name]));
      return rows.map((r) => (r.recipient_id ? { ...r, recipient: { full_name: nameById.get(r.recipient_id) ?? null } } : r));
    } catch (e: unknown) {
      report(e, { severity: "warning", tags: { source: "GiftCard.sentNames" } });
      return rows;
    }
  } catch (e: unknown) {
    report(e, { severity: "warning", tags: { source: "GiftCard.donated" } });
    throw e;
  }
}

/**
 * Gifts sent TO me: matched by resolved recipient_id OR my named email, since a
 * gift I haven't claimed yet has recipient_id = null but is visible to my email
 * via RLS. Newest first.
 */
export async function fetchReceivedGiftCards(userId: string, myEmail: string): Promise<GiftCardRow[]> {
  // Quote the email value so a reserved char in the local-part (`,` `.` `(`
  // `)`) can't break the PostgREST .or() grammar. userId is a UUID, so it
  // needs no quoting. RLS still constrains rows regardless.
  const orClause = myEmail
    ? `recipient_id.eq.${userId},recipient_email.eq."${myEmail.replace(/(["\\])/g, "\\$1")}"`
    : `recipient_id.eq.${userId}`;
  try {
    // V-345: a checkout the sender never finished was never a gift (nothing was charged), so it is not listed here.
    const rows = (unwrap(
      await supabase
        .from("gift_cards" as never)
        .select("*")
        .or(orClause)
        .order("created_at", { ascending: false }),
    ) as GiftCardRow[]).filter((r) => !isUnpaidCheckout(r) && !isAwaitingPayment(r)); // PRO-08: a gift is a gift once it is paid

    // Attach the donor's display name for the "from {name}" subline. We can't
    // embed it via PostgREST — gift_cards.donor_id FKs to auth.users (no
    // full_name, auth schema isn't embeddable), which 400s the whole request
    // and silently hides every gift from its recipient. So resolve names in a
    // separate, non-load-bearing profiles lookup keyed by user_id = donor_id.
    // A failure here leaves the cosmetic name null (CreditCard shows "A
    // neighbor") but never drops the gifts themselves.
    //
    // get_safe_profiles, not `profiles` (A3-C17, app audit 2026-10-29): the
    // profiles SELECT policies (read on prod 2026-10-29) let a member read only
    // their OWN row, so this lookup always came back empty for a member and the
    // list said "from a neighbor" while the preview and the notification named
    // the same sender "E2E P.". get_safe_profiles is how one member reads
    // another's display name ("First L.", display_name_for_viewer).
    const donorIds = [...new Set(rows.map((r) => r.donor_id).filter(Boolean))];
    if (donorIds.length > 0) {
      try {
        const donors = (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: donorIds })) ?? []) as Array<{
          user_id: string;
          full_name: string | null;
        }>;
        const nameById = new Map(donors.map((d) => [d.user_id, d.full_name]));
        return rows.map((r) => ({
          ...r,
          donor: { full_name: nameById.get(r.donor_id) ?? null },
        }));
      } catch {
        // Name lookup is cosmetic — never let it hide the gifts.
        return rows;
      }
    }
    return rows;
  } catch (e: unknown) {
    report(e, { severity: "warning", tags: { source: "GiftCard.received" } });
    throw e;
  }
}
