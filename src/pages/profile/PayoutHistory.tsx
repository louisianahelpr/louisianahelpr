import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ListRow } from "@/components/ui/ListRow";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { functionInvokeError } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { useEarningsData } from "@/components/profile/earningsTab/useEarningsData";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import type { StripePayout } from "@/components/profile/earningsTab/types";
import { fetchOlderPayouts } from "@/components/profile/earningsTab/payoutPagesRead";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { Button } from "@/components/ui/button";
import { getLang } from "@/lib/i18n/currentLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { moneyWord } from "@/components/profile/earningsTab/moneyWords";

/**
 * Board 177, PAYOUT HISTORY and ONE PAYOUT (You → Money → Payout history).
 *
 * The list is the bank payouts stripe-payouts already reads for the wallet
 * (Stripe's last 20, same query key, so it is usually cached). A row opens
 * that payout's lines (`?payout=po_…`), which stripe-payouts names from the
 * caller's own ledgers (payoutDetail.ts): each job or sale it carried, any fee
 * owed it paid back, and the bank it went to.
 */

const NO_PAYOUTS_YET = "No payouts yet. When Stripe sends money to your bank, it shows here.";

interface PayoutLine {
  kind: string;
  label: string;
  amount_cents: number;
  href: string | null;
}
interface PayoutDetail {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  arrival_date: number;
  created: number;
  bank_last4: string | null;
  lines: PayoutLine[];
}

/** "Fri, Oct 23" — the payout's arrival day, in the viewer's zone. */
function payoutDay(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Stripe's payout status in the board's words. */
function payoutStatusLabel(status: string): string {
  switch (status) {
    case "paid": return "Sent";
    case "in_transit": return "On the way";
    case "pending": return "Scheduled";
    case "failed": return "Didn't go through";
    case "canceled": return "Cancelled";
    default: return status;
  }
}

const PAYOUT_ID = /^po_[A-Za-z0-9]{6,64}$/;

const card = "rounded-2xl liquid-glass";
const ink = { color: "hsl(var(--ink-deep))" };
const quiet = { color: "hsl(var(--olivewood) / 0.7)" };
const rust = { color: "hsl(var(--accent-ink))" };

/**
 * A3-28 (audit 11-01): each payout's next step, in the words Declutter's payouts already use (0d3b56d732), with the
 * one button that does it. Failed: Stripe holds the money and sends it again once the payout account is right, so the
 * member checks it. Canceled: nothing sends it again on its own, so Support. Not arrived yet: we wait on the bank,
 * with Stripe's expected arrival day. Sent: nothing to do (null).
 */
export function payoutNextStep(p: Pick<StripePayout, "status" | "arrival_date">): { step: NextStepValue; action: { label: string; to: string } | null } | null {
  switch (p.status) {
    case "failed":
      return { step: { who: "you", text: "Check your payout account", by: "we try again once it's right" }, action: { label: "Payout settings", to: "/profile?tab=payment" } };
    case "canceled":
      // FTU-1386: the line says what happened; the button says what to do (never the same words twice).
      return { step: { who: "info", text: "This payout was cancelled. We'll help you get it sent." }, action: { label: "Message support", to: "/support?topic=message" } };
    case "pending":
    case "in_transit":
      return { step: { who: "them", text: "Waiting on the bank", by: `arrives about ${payoutDay(p.arrival_date)}` }, action: null };
    default:
      return null;
  }
}

function PayoutRow({ p, onOpen }: { p: StripePayout; onOpen: () => void }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const next = payoutNextStep(p);
  // Audit 11-30 High #8: the step and its button in the member's language (payoutNextStep keeps the English).
  const waiting = p.status === "pending" || p.status === "in_transit";
  const step: NextStepValue | null = next && {
    ...next.step,
    text: moneyWord(next.step.text),
    by: waiting ? t("mny.ph.arrives", { day: payoutDay(p.arrival_date) }) : next.step.by && moneyWord(next.step.by),
  };
  return (
    <div className={card} data-payout-item={p.id}>
      <ListRow
        variant="flush"
        onClick={onOpen}
        data-payout-row={p.id}
        className="py-3"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-ds-14 font-semibold" style={ink}>{payoutDay(p.arrival_date)}</span>
          <span className="block text-ds-12 mt-0.5" style={quiet}>{moneyWord(payoutStatusLabel(p.status))}</span>
        </span>
        <span className="shrink-0 font-bold tabular-nums text-ds-15" style={rust}>{formatCents(p.amount, p.currency)}</span>
      </ListRow>
      {next && (
        <div className="px-4 pb-3 -mt-1 flex flex-wrap items-center justify-between gap-2" data-payout-next={p.status}>
          <NextStep value={step ?? next.step} className="!text-ds-13 min-w-0" />
          {next.action && (
            <Button type="button" variant="outline" size="sm" className="rounded-full shrink-0" onClick={() => navigate(next.action!.to)}>
              {moneyWord(next.action.label)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PayoutDetailView({ payoutId }: { payoutId: string }) {
  const navigate = useNavigate();
  const { t, lang } = useLanguage();
  const { user } = useCurrentUser();
  const { data, isLoading, isError, isFetching, refetch } = useQuery<PayoutDetail>({
    queryKey: ["stripe-payouts", "detail", user?.id, payoutId],
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<PayoutDetail>("stripe-payouts", { body: { payout_id: payoutId } });
      if (error) {
        const err = await functionInvokeError(error);
        report(err, { severity: "warning", tags: { source: "PayoutHistory.detail" } });
        throw err;
      }
      if (!data) throw new Error("empty payout detail");
      return data;
    },
  });

  if (isLoading) return <Skeleton data-testid="payout-detail-bones" className="h-40 w-full rounded-2xl" />;
  if (isError || !data) {
    return (
      <ErrorState
        variant="inline"
        title={t("mny.ph.oneFailed")}
        body={t("mny.rc.failedBody")}
        onRetry={() => { void refetch(); }}
        retryDisabled={isFetching}
      />
    );
  }
  return (
    <div className="space-y-2">
      <div data-payout-detail={data.id} className={`${card} px-4 py-3`}>
        {data.lines.length === 0 ? (
          <p className="text-ds-13" style={quiet}>{t("mny.ph.notListed")}</p>
        ) : (
          <ul>
            {data.lines.map((l, i) => (
              <li key={`${l.kind}-${i}`} className="flex items-center justify-between gap-3 text-ds-13 min-h-11">
                {l.href ? (
                  <InlineTextButton className="text-left min-w-0 truncate" style={ink} title={l.label} onClick={() => navigate(l.href!)}>
                    {l.label}
                  </InlineTextButton>
                ) : (
                  <span className="min-w-0 truncate" style={ink}>{l.label}</span>
                )}
                <span className="shrink-0 font-semibold tabular-nums" style={rust}>
                  {l.amount_cents < 0 ? `−${formatCents(-l.amount_cents, data.currency)}` : formatCents(l.amount_cents, data.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 pt-2 flex items-center justify-between gap-3" style={{ borderTop: "1px solid hsl(var(--border))" }}>
          <span className="min-w-0" style={ink}>
            {/* AUD31-54: the detail ignored data.status, so a failed payout read "To bank ending 6789" like a sent one. */}
            <span className="block font-bold text-ds-15">
              {lang === "es" ? (
                t(data.bank_last4 ? (data.status === "paid" ? "mny.ph.sentToBank" : "mny.ph.toBank") : data.status === "paid" ? "mny.ph.sentToYourBank" : "mny.ph.toYourBank", { last4: data.bank_last4 ?? "" })
              ) : (<>
              {data.status === "paid" ? "Sent to " : "To "}
              {data.bank_last4 ? `bank ending ${data.bank_last4}` : "your bank"}
              </>)}
            </span>
            <span data-payout-status={data.status} className="block text-ds-12 mt-0.5" style={data.status === "failed" ? rust : quiet}>
              {moneyWord(payoutStatusLabel(data.status))}
            </span>
          </span>
          <span className="font-bold tabular-nums text-ds-20" style={rust}>{formatCents(data.amount_cents, data.currency)}</span>
        </div>
      </div>
      {data.status === "failed" && (
        <p className="text-ds-13 px-1" style={ink}>
          {t("mny.ph.bankRefused")}{" "}
          <Link to="/profile?tab=payment" className="underline font-semibold">{t("mny.ph.checkBank")}</Link>
        </p>
      )}
      {data.lines.some((l) => l.href) && (
        <p className="text-ds-12 px-1" style={quiet}>{t("mny.ph.eachLine")}</p>
      )}
    </div>
  );
}

export default function PayoutHistory({ onBack }: { onBack?: () => void }) {
  const { user } = useCurrentUser();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const raw = params.get("payout");
  const payoutId = raw && PAYOUT_ID.test(raw) ? raw : null;
  const { stripeData, stripeLoading, stripeError, refreshing, handleRefresh } = useEarningsData(user?.id ?? "");
  // Owner ruling 2026-10-23: payout setup is paused; no "set up payouts" ask.
  const setupPaused = usePayoutSetupPaused();
  // JOB-335 / FTU-1339: the summary is the newest 20 payouts; "Show older" reads the next 20 each tap.
  const [older, setOlder] = useState<{ rows: StripePayout[]; hasMore: boolean } | null>(null);
  const [olderState, setOlderState] = useState<"idle" | "loading" | "failed">("idle");
  const payouts = [...(stripeData?.payouts ?? []), ...(older?.rows ?? [])];
  const hasOlder = older ? older.hasMore : stripeData?.has_more === true;
  // Q3-06 review: a refresh that brings in a new payout moves the newest-20 page by one, so the older rows read
  // from the old page's end would skip a payout. They start over when that page changes, and a page still on its
  // way from the old one is dropped.
  const pageKey = `${stripeData?.payouts?.[0]?.id ?? ""}:${stripeData?.payouts?.length ?? 0}`;
  const pageKeyRef = useRef(pageKey);
  useEffect(() => {
    if (pageKeyRef.current === pageKey) return;
    pageKeyRef.current = pageKey;
    setOlder(null);
    setOlderState("idle");
  }, [pageKey]);
  const showOlder = async () => {
    const last = payouts[payouts.length - 1];
    if (!last || olderState === "loading") return;
    const at = pageKeyRef.current;
    setOlderState("loading");
    try {
      const page = await fetchOlderPayouts(last.id);
      if (pageKeyRef.current !== at) return;
      setOlder((prev) => ({ rows: [...(prev?.rows ?? []), ...page.payouts], hasMore: page.hasMore }));
      setOlderState("idle");
    } catch (err) {
      report(err, { severity: "warning", tags: { source: "PayoutHistory.older" } });
      if (pageKeyRef.current === at) setOlderState("failed");
    }
  };
  const open = payoutId ? payouts.find((p) => p.id === payoutId) : undefined;

  const openPayout = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("payout", id);
    setParams(next);
  };
  const closePayout = () => {
    const next = new URLSearchParams(params);
    next.delete("payout");
    setParams(next);
  };

  if (payoutId) {
    return (
      <ProfileTabBody>
        <ProfileTabHeader title={open ? t("mny.ph.payoutOn", { day: payoutDay(open.arrival_date) }) : t("mny.ph.payout")} onBack={closePayout} />
        <PayoutDetailView payoutId={payoutId} />
      </ProfileTabBody>
    );
  }

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={t("mny.payoutHistory")} onBack={onBack} />
      {stripeLoading ? (
        // The same clothes the tab's chunk waited in (ProfileTabFallback's TAB_SHAPES), so one placeholder, not two.
        <ProfileTabBodyReserve tab="payout_history" />
      ) : stripeError ? (
        <ErrorState
          variant="inline"
          title={t("mny.ph.failed")}
          body={t("mny.rc.failedBody")}
          onRetry={handleRefresh}
          retryDisabled={refreshing}
        />
      ) : !stripeData?.connected && setupPaused ? (
        // The notice speaks only for "not hired yet" and is silent while setup is switched off for
        // everyone (owner 2026-10-25), so the tab says what it holds itself: alone, it rendered only
        // its title (ui-sweep BLANK_SCREEN, nightly-red #3491). Guard: payoutHistoryNotConnected.test.tsx.
        <>
          <PayoutSetupPausedNotice compact />
          <p className="text-ds-13 px-1" style={quiet}>{moneyWord(NO_PAYOUTS_YET)}</p>
        </>
      ) : !stripeData?.connected ? (
        // Audit 11-30 #43: the empty state names the page AND opens it (it had no button).
        <div className="space-y-2">
          <p className="text-ds-13 px-1" style={quiet}>{t("mny.ph.notSetUp")}</p>
          <Button type="button" variant="outline" size="sm" className="rounded-full" data-payout-history-setup="" onClick={() => navigate("/profile?tab=payment")}>
            {t("mny.setUpPayouts")}
          </Button>
        </div>
      ) : payouts.length === 0 ? (
        <p className="text-ds-13 px-1" style={quiet}>{moneyWord(NO_PAYOUTS_YET)}</p>
      ) : (
        <div className="space-y-2">
          {payouts.map((p) => <PayoutRow key={p.id} p={p} onOpen={() => openPayout(p.id)} />)}
          {olderState === "failed" && <p role="alert" className="text-ds-13 px-1" style={quiet}>{t("mny.ph.olderFailed")}</p>}
          {hasOlder && (
            <Button type="button" variant="outline" size="sm" className="rounded-full" data-payout-history-older="" disabled={olderState === "loading"} onClick={() => void showOlder()}>
              {t("mny.ph.older")}
            </Button>
          )}
        </div>
      )}
    </ProfileTabBody>
  );
}
