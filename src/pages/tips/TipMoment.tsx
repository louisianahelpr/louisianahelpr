import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import AppPage from "@/components/AppPage";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFirstPayoutFeeDollars } from "@/hooks/useFirstPayoutFee";
import { computeNet } from "@/components/dashboard/JobPrice";
import { helperFeePercentOrLegacy } from "@/lib/legacyFeeFallback";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang, useLanguage } from "@/lib/i18n/language";
import { Skeleton } from "@/components/ui/skeleton";
import { tipChargeBreakdown } from "../../../supabase/functions/_shared/tipFees";
import { isGiveawayFixedPayJob } from "@/lib/helprFlatFee";
import { formatName } from "@/lib/utils";

/** V-298: "Tip" alone read as a gift or a hint; this says it is money for the Helpr. */
const pageTitle = () => wordInLang("mny.tip.title", "Thank-you tip");
const TIP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = { color: "hsl(var(--sienna-ink))" };
/** A finished job's chat stays open this long (job_messaging_closes_at: completed_at + 24 h). */
const CHAT_OPEN_AFTER_DONE_MS = 24 * 60 * 60 * 1000;
const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** F272a: when the tip was left, in Louisiana time ("Tue, Nov 10, 1:11 AM"). */
const tipWhen = (iso: string) =>
  new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

interface TipMomentData {
  tip: { id: string; amount: number; job_id: string; tipper_id: string; helper_id: string; payment_status: string; created_at: string };
  job: { title: string; budget: number; urgent_fee: number | null; helpers_needed: number | null; is_group_job: boolean | null; status: string; completed_at?: string | null; payment_status: string | null; disputed_at: string | null; helper_fee_flat_cents: number | null; helper_fee_percent: number | null } | null;
  paidCents: number | null;
  tipperFirst: string;
  /** The Helpr's name as "First L." (formatName), for the tipper's view; null when unknown. */
  helprName: string | null;
}

/**
 * Board 181, the Helpr's moment: "Lexi tipped you $13.50", all of it theirs
 * (the tip is charged on its own, card processing on top: tipChargeBreakdown,
 * the function the server charges with), the job's take-home beside it, and
 * "Say thanks" into the deal room. The job line is what was actually paid to
 * them when a transfer exists, else the take-home the ONE money function
 * computes (computeNet, as JobPrice). No payout date is named: bank timing is
 * Stripe's schedule, and a date we cannot vouch for is not printed.
 */
export default function TipMoment() {
  const { tipId } = useParams<{ tipId: string }>();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  useLanguage(); // PRO-23: draws again when the Spanish words arrive
  const firstPayoutFee = useFirstPayoutFeeDollars();
  const q = useQuery({
    queryKey: ["tip-moment", tipId, user?.id],
    enabled: !!tipId && !!user,
    queryFn: async (): Promise<TipMomentData | null> => {
      // A link whose id is not a tip id (a typo, a cut-off link, /tips/test) is "We can't find this tip", never
      // "our end is having a hiccup": the uuid column refuses it (22P02) and that read as an outage (Q1695,
      // loading-states-refresh 42123572431). No request is sent for it.
      if (!TIP_ID.test(tipId!)) return null;
      const tip = unwrap(await supabase.from("tips").select("id, amount, job_id, tipper_id, helper_id, payment_status, created_at").eq("id", tipId!).maybeSingle());
      if (!tip) return null;
      const [jobRes, paidRes, tipperRes] = await Promise.all([
        supabase.from("jobs").select("title, budget, urgent_fee, helpers_needed, is_group_job, status, completed_at, payment_status, disputed_at, helper_fee_flat_cents, helper_fee_percent").eq("id", tip.job_id).maybeSingle(),
        supabase.from("payout_transfers").select("amount_cents").eq("job_id", tip.job_id).eq("helper_id", tip.helper_id).eq("status", "paid"),
        supabase.rpc("get_safe_profiles", { user_ids: [tip.tipper_id, tip.helper_id] }),
      ]);
      const job = unwrap(jobRes);
      const paid = unwrap(paidRes) ?? [];
      const tipper = (unwrap(tipperRes) ?? []) as { user_id: string; full_name: string | null }[];
      const name = tipper.find((p) => p.user_id === tip.tipper_id)?.full_name ?? "";
      return {
        tip: tip as TipMomentData["tip"],
        job: job as TipMomentData["job"],
        paidCents: paid.length ? paid.reduce((s, r) => s + Number(r.amount_cents ?? 0), 0) : null,
        tipperFirst: name.trim().split(/\s+/)[0] || wordInLang("mny.tip.someone", "Someone"),
        helprName: formatName(tipper.find((p) => p.user_id === tip.helper_id)?.full_name, "") || null,
      };
    },
  });

  // Q2018 (instant feel): bones in the loaded header's shape (title, amount, job line), the part both the Helpr
  // and the tipper see, instead of a centred spinner; the Helpr-only pay card is not guessed.
  if (q.isPending) {
    return (
      <AppPage title={pageTitle()} backTo="/home">
        <div className="flex flex-col items-center gap-2 pt-6" data-testid="tip-moment-loading" role="status" aria-label={wordInLang("mny.tip.loading", "Loading this tip")}>
          <Skeleton className="h-8 w-48 rounded-ds-sm" />
          <Skeleton className="h-10 w-28 rounded-ds-sm" />
          <Skeleton className="h-4 w-40 rounded-ds-sm" />
        </div>
      </AppPage>
    );
  }
  if (q.isError) {
    return <AppPage title={pageTitle()} backTo="/home"><ErrorState title={wordInLang("mny.tip.loadFailed", "We couldn't load this tip.")} onRetry={() => void q.refetch()} /></AppPage>;
  }
  if (!q.data || q.data.tip.payment_status !== "paid") {
    const tipFailed = q.data?.tip.payment_status === "failed";
    return (
      <AppPage title={pageTitle()} backTo="/home">
        <EmptyState
          icon={HandCoins}
          // FTU-0446: a failed tip (an automatic tip that wasn't charged) never promises money that won't come.
          title={q.data ? wordInLang(tipFailed ? "mny.tip.failed" : "mny.tip.notPaid", tipFailed ? "This tip didn't go through" : "This tip isn't paid yet") : wordInLang("mny.tip.notFound", "We can't find this tip payment")}
          // V-299 (visual audit 12-3): the explainer is 16px in the full olive, as on the 404 page, not 13px light grey.
          body={<span data-tip-missing-body="" className="text-ds-16" style={{ color: "hsl(var(--olivewood))" }}>{q.data ? wordInLang(tipFailed ? "mny.tip.failedBody" : "mny.tip.notPaidBody", tipFailed ? "Nothing was charged." : "It shows here as soon as the payment goes through.") : wordInLang("mny.tip.notFoundBody", "This link may be old, or it belongs to a different account. If you're signed in with another email, switch accounts and try again.")}</span>}
          // V-297: never a dead end. Tips live in You › Money, and Go home is the way out, as on the profile-gone page.
          action={
            <div className="flex flex-col items-center gap-3" data-tip-missing-actions="">
              <Button asChild className="btn-grad-primary rounded-full">
                <Link to="/profile?tab=earnings">{wordInLang("mny.tip.seeMoney", "See my money")}</Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <Link to="/home">{wordInLang("pub.goHome", "Go home")}</Link>
              </Button>
            </div>
          }
        />
      </AppPage>
    );
  }
  const { tip, job, paidCents, tipperFirst, helprName } = q.data;
  const { helperCents: tipCents, chargeCents: tipCharge } = tipChargeBreakdown(Math.round(Number(tip.amount) * 100));
  const helprFirst = helprName ? helprName.split(" ")[0] : wordInLang("mny.tip.yourHelpr", "Your Helpr");
  const isHelpr = user?.id === tip.helper_id;
  // The job's take-home: paid (a transfer row) or the take-home the money function computes, to the exact cent.
  // Estimated only for a job done and awaiting payout, never refunded, cancelled or disputed (money review).
  const estimable = !!job && job.status === "completed" && job.payment_status === "payout_pending" && !job.disputed_at;
  // A budget splits across helpers_needed only on a group job.
  const crew = job?.is_group_job && job.helpers_needed ? job.helpers_needed : 1;
  const jobCents = paidCents ?? (estimable && job
    ? Math.round(computeNet(
        Number(job.budget), helperFeePercentOrLegacy(job.helper_fee_percent), Number(job.urgent_fee ?? 0),
        crew,
        job.status === "disputed" ? 0 : firstPayoutFee,
        { helper_fee_flat_cents: job.helper_fee_flat_cents, helper_fee_percent: job.helper_fee_percent },
      ).netEarnings * 100)
    : null);

  // JOB-383: a job's chat closes 24 hours after it is done (job_messaging_closes_at), and a tip has no time limit,
  // so a later tip sends the Helpr to their money instead of a thread they can't type in.
  const chatClosed = isHelpr && !!job?.completed_at && Date.parse(job.completed_at) + CHAT_OPEN_AFTER_DONE_MS <= Date.now();

  return (
    <AppPage title={pageTitle()} backTo="/home">
      <div className="flex flex-col items-center text-center gap-2 pt-6" data-testid="tip-moment">
        <h2 className="font-moment text-page-title text-foreground">{isHelpr ? wordInLang("mny.tip.tippedYou", `${tipperFirst} tipped you`, { name: tipperFirst }) : wordInLang("mny.tip.youTipped", "You left a tip")}</h2>
        <p className="text-ds-40 font-bold leading-none" style={MONEY}>{dollars(tipCents)}</p>
        <p className="text-ds-13 text-muted-foreground">{[job?.title, isHelpr ? wordInLang("mny.tip.allYours", "all of it is yours") : null].filter(Boolean).join(" · ")}</p>
        {/* F272a (audit 11-10): the tipper asked who got it and when. The tip is charged on its own with card
            processing on top (tipChargeBreakdown), so the Helpr gets the whole amount shown. */}
        {isHelpr ? null : (
          <>
            {/* JOB-404: the name once on the first line; the second says what the Helpr got and what the card paid
                (tipChargeBreakdown, the function the server charges with). No fee words. */}
            <p className="text-ds-14 text-foreground" data-testid="tip-to-when">
              {helprName ? wordInLang("mny.tip.toWhen", `To ${helprName} · ${tipWhen(tip.created_at)}`, { name: helprName, when: tipWhen(tip.created_at) }) : tipWhen(tip.created_at)}
            </p>
            <p className="text-ds-13 text-muted-foreground" data-testid="tip-charged">
              {wordInLang("mny.tip.charged", `${helprFirst} got all ${dollars(tipCents)}. Your card was charged ${dollars(tipChargeBreakdown(Math.round(Number(tip.amount) * 100)).chargeCents)}.`,
                { name: helprFirst, amount: dollars(tipCents), charged: dollars(tipCharge) })}
            </p>
          </>
        )}
      </div>
      {isHelpr && (
        <section aria-label={wordInLang("mny.tip.jobPay", "This job's pay")} className="liquid-glass p-card flex flex-col gap-1.5 mt-2">
          {jobCents != null && (
            <div className="flex justify-between text-ds-14"><span>{wordInLang(isGiveawayFixedPayJob(job) ? "mny.tip.job" : "mny.tip.payForJob", isGiveawayFixedPayJob(job) ? "Job" : "Your pay for the job")}</span><span className="font-semibold" style={MONEY}>{dollars(jobCents)}</span></div>
          )}
          <div className="flex justify-between text-ds-14"><span>{wordInLang("mny.tip.tipAllYours", "Tip (all yours)")}</span><span className="font-semibold" style={MONEY}>{dollars(tipCents)}</span></div>
          {jobCents != null && (
            <div className="flex justify-between border-t border-border/60 pt-2 mt-1">
              <span className="text-ds-15 font-bold">{wordInLang("mny.tip.total", "Total from this job")}</span>
              <span className="text-ds-18 font-bold" style={MONEY}>{dollars(jobCents + tipCents)}</span>
            </div>
          )}
        </section>
      )}
      {/* A deleted tipper's id is NULL: no thread to open, so no button (AL-009). The tipper's one button is See the job
          (F272a); one button element serves both, so the hand-made count stays at its baseline. */}
      {chatClosed && tip.tipper_id != null && (
        <p className="text-ds-13 text-muted-foreground text-center mt-6" data-tip-chat-closed="">
          {wordInLang("mny.tip.chatClosed", `This job's chat has closed, so you can't message ${tipperFirst} here anymore.`, { name: tipperFirst })}
        </p>
      )}
      {(!isHelpr || tip.tipper_id != null) && (
        <button
          type="button"
          onClick={() => navigate(!isHelpr ? `/jobs/${tip.job_id}` : chatClosed ? "/profile?tab=earnings" : `/messages?jobId=${tip.job_id}&userId=${tip.tipper_id}`)}
          className={`btn-grad-primary btn-press w-full rounded-full min-h-14 ${chatClosed ? "mt-3" : "mt-6"} text-ds-16 font-semibold`}
        >
          {!isHelpr ? wordInLang("mny.tip.seeJob", "See the job") : chatClosed ? wordInLang("mny.tip.seeEarnings", "See your earnings") : wordInLang("mny.tip.sayThanks", "Say thanks")}
        </button>
      )}
    </AppPage>
  );
}
