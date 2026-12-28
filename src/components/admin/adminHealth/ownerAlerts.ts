/**
 * ADM-07 (audit 2026-12-27): the admin home counted 27 "Health alerts", and the list behind them was written for the person
 * who builds the app: no row said what it meant, none had a button, 23 were last seen over a week before (measured
 * 2026-12-28). The owner wants an alert only for something she must act on.
 *
 * So the home and the top of Health count ONE short list: open, serious, about members and seen in the last 7 days, or about
 * money however old. Each says so in a sentence, with what to do and a button that clears it. Everything else stays in the full list
 * under it, and nothing is closed: the check that found it still has to pass (docs/OPEN.md Q1).
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

const OWNER_ALERT_DAYS = 7;
const OWNER_ALERTS_KEY = ["admin-open-alerts", "owner"] as const;

export interface OwnerAlertRow { id: string; source: string; title: string; count: number; last_seen: string }
export interface OwnerAlert extends OwnerAlertRow { says: string; todo: string }

const MONEY = "Something went wrong with money.";
const TELL = "Copy the details and send them to whoever fixes the app.";

/** One slow or refused run of an automatic job: the next run tries again, and what it does has its own queue here. */
const ONE_MISSED_RUN = /^cron-(http|startup-timeout|missed-slot)$/;

/** The builder's own nightly code checks: one is called "declutter-payout-proof", and no money is behind its name. */
const CODE_CHECK = /^(nightly-red|schedule-stalled)$/;

/** The first match wins. A row that matches none is not hers: the full list on Health has it. */
const KINDS: ReadonlyArray<{ is: (r: OwnerAlertRow) => boolean; says: (r: OwnerAlertRow) => string; todo: string }> = [
  {
    is: (r) => /^(uptime|prod-down)$/.test(r.source) || /\bis down\b/.test(r.title),
    says: () => "The website was down.",
    todo: "Open louisianahelpr.com. If it doesn't load, get help right away.",
  },
  {
    is: (r) => /money|payout|refund|escrow|dispute|chargeback|stuck.?payment|stripe.?(webhook|balance)|sales tax/i.test(`${r.source} ${r.title}`) && !/-seed$/.test(r.source),
    says: () => MONEY,
    todo: `Check Payouts and Disputes first. ${TELL}`,
  },
  {
    is: (r) => /^email-dlq/.test(r.source),
    says: () => "Some emails to members didn't go out.",
    todo: TELL,
  },
  {
    is: (r) => r.source === "push-tokens-empty",
    says: () => "No phone can get alerts from the app right now.",
    todo: TELL,
  },
  {
    is: (r) => r.source === "user-error-screen",
    says: (r) => {
      const page = /^(\/\S*)/.exec(r.title)?.[1];
      return `Members saw an error${page ? ` on ${page}` : ""}.`;
    },
    todo: TELL,
  },
];

export function ownerAlerts(rows: readonly OwnerAlertRow[]): OwnerAlert[] {
  return rows.flatMap((r) => {
    if (ONE_MISSED_RUN.test(r.source) || CODE_CHECK.test(r.source)) return [];
    const kind = KINDS.find((k) => k.is(r));
    return kind ? [{ ...r, says: kind.says(r), todo: kind.todo }] : [];
  });
}

/** A failed read throws, so the page says so; it is never "nothing wrong". */
export async function fetchOwnerAlerts(now = Date.now()): Promise<OwnerAlert[]> {
  const rows = unwrap(
    await supabase
      .from("ops_alert_ledger")
      .select("id, source, title, count, last_seen")
      .eq("status", "open")
      .in("severity", ["fatal", "critical", "error"])
      .order("last_seen", { ascending: false })
      .limit(1000),
  );
  const since = now - OWNER_ALERT_DAYS * 86_400_000;
  // Money doesn't age out: it stays until someone marks it handled or its check passes.
  return ownerAlerts((rows ?? []) as OwnerAlertRow[]).filter((a) => a.says === MONEY || Date.parse(a.last_seen) >= since);
}

const query = { queryKey: OWNER_ALERTS_KEY, staleTime: 60_000, queryFn: () => fetchOwnerAlerts() };
export const useOwnerAlerts = () => useQuery(query);
/** The admin home's number: how many rows that list has. */
export const useOwnerAlertCount = (enabled: boolean) => useQuery({ ...query, enabled, select: (rows: OwnerAlert[]) => rows.length });
