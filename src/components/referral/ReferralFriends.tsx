// FTUD-194 (Declutter first-time-user audit 12-11): the Referrals page showed counts only, so a member could not tell
// which friend was still waiting, on whom, or that a credit had been removed. This card lists each friend with one
// status (referral_my_friends, 20261211235100) and a dated history: credits earned, cashed out, and removed
// (referral_credit_removals). Nothing shows until there is a friend or a history line.

import { unwrap } from "@/lib/supabaseResult";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { formatPriceExact, formatShortDate } from "@/lib/format";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enAccount"; // registers the words t() reads here

export type FriendStatus = "earned" | "removed" | "waiting_you" | "waiting_them" | "joined";

export interface ReferralFriendRow {
  friend_first_name: string | null;
  joined_at: string;
  status: FriendStatus;
  status_at: string;
}

export interface ReferralHistoryCredit {
  amount: number;
  created_at: string;
  redeemed?: boolean | null;
}

interface RemovalRow {
  amount: number;
  removed_at: string;
}

const STATUS_KEY: Readonly<Record<FriendStatus, MsgKey>> = {
  earned: "refFriends.earned",
  removed: "refFriends.removed",
  waiting_you: "refFriends.waitingYou",
  waiting_them: "refFriends.waitingThem",
  joined: "refFriends.joined",
};

async function fetchFriends(): Promise<ReferralFriendRow[]> {
  // Not in the generated types until 20261211235100 is deployed; the call names the RPC literally (missingRpcIsNamed).
  const client = supabase as unknown as { rpc: (fn: string) => Promise<{ data: ReferralFriendRow[] | null; error: unknown }> };
  const res = await client.rpc("referral_my_friends");
  if (res.error) {
    // Before 20261211235100 is deployed the list is simply not shown (no error to the member).
    if (isMissingRpcNamed(res.error, "referral_my_friends")) return [];
    // Through unwrap() so the retry policy keeps the HTTP status (Q1182).
    unwrap(res as { data: unknown; error: { message: string } | null; status?: number });
  }
  return res.data ?? [];
}

async function fetchRemovals(userId: string): Promise<RemovalRow[]> {
  const res = await (supabase.from as unknown as (t: string) => {
    select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: RemovalRow[] | null; error: { code?: string } | null }> } } };
  })("referral_credit_removals").select("amount, removed_at").eq("user_id", userId).order("removed_at", { ascending: false }).limit(50);
  if (res.error) {
    // 42P01: the table is not deployed yet; the history shows without removals rather than failing the page.
    if (res.error.code === "42P01" || res.error.code === "PGRST205") return [];
    unwrap(res as { data: unknown; error: { message: string } | null; status?: number });
  }
  return res.data ?? [];
}

export function ReferralFriends({ userId, credits }: { userId: string; credits: readonly ReferralHistoryCredit[] }) {
  const { t } = useLanguage();
  const friends = useQuery({ queryKey: ["referral", "friends", userId], queryFn: fetchFriends, staleTime: 60_000 });
  const removals = useQuery({ queryKey: ["referral", "removals", userId], queryFn: () => fetchRemovals(userId), staleTime: 60_000 });

  const history = [
    ...credits.map((c) => ({
      at: c.created_at,
      text: t(c.redeemed ? "refHistory.cashedOut" : "refHistory.earned", { amount: formatPriceExact(Number(c.amount)) }),
    })),
    ...(removals.data ?? []).map((r) => ({ at: r.removed_at, text: t("refHistory.removed", { amount: formatPriceExact(Number(r.amount)) }) })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  const rows = friends.data ?? [];
  if (rows.length === 0 && history.length === 0) return null;
  return (
    <div className="rounded-[20px] liquid-glass p-card space-y-3" data-testid="referral-friends">
      {rows.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-sans font-bold text-ds-15">{t("refFriends.title")}</h2>
          <ul className="space-y-1.5">
            {rows.map((f, i) => (
              <li key={`${f.joined_at}-${i}`} className="flex items-baseline justify-between gap-3 text-ds-13" data-friend-status={f.status}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{f.friend_first_name ?? t("refFriends.someone")}</span>
                <span className="shrink-0 text-muted-foreground">{t(STATUS_KEY[f.status] ?? "refFriends.joined")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {history.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-sans font-bold text-ds-15">{t("refHistory.title")}</h2>
          <ul className="space-y-1.5" data-testid="referral-history">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex items-baseline justify-between gap-3 text-ds-13">
                <span className="min-w-0">{h.text}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{formatShortDate(h.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
