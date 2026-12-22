import { Link, useInRouterContext } from "react-router-dom";
import { formatUsd } from "@/components/money/MoneyNote";
import { useFeesOwed, type FeeOwed } from "@/components/money/payoutProblems";
import { useFeeDebtNames, type FeeDebtName } from "@/components/money/feeDebtNames";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMoneyPages";

/**
 * Board 143, fee owed: a READ-ONLY line for You → Money (lead 10-21). Each
 * debt is shown as the server recorded it (remaining cents), one line per
 * kind; the payout runs take them, nothing here does. Renders nothing when
 * nothing is owed, while loading, or on a read error.
 */
export function FeesOwedLine() {
  const { data } = useFeesOwed();
  if (!data || data.length === 0) return null;
  // DEC-299: only a seller debt needs the names read; a job debt (or none) never starts that read.
  return data.some((d) => d.kind === "seller") ? <FeesOwedWithNames data={data} /> : <FeesOwedBody data={data} />;
}

function FeesOwedWithNames({ data }: { data: FeeOwed[] }) {
  return <FeesOwedBody data={data} names={useFeeDebtNames(true).data} />;
}

function FeesOwedBody({ data, names }: { data: FeeOwed[]; names?: Record<string, FeeDebtName> }) {
  const { t } = useLanguage();
  // FTUD-175: Home and Money render inside the router; a bare render (some tests) gets a plain link.
  const inRouter = useInRouterContext();
  const fault = data.filter((d) => d.kind === "fault");
  const seller = data.filter((d) => d.kind === "seller");
  // Where each debt is taken from (the payout runs, not this screen):
  // take_helpr_fault_fee runs in the JOB payout paths; declutter_consume_fee_debt
  // in the Declutter/Shops SALE payout paths.
  // Fix queue 12-3 FTU-0557: a fault row names its job when we can read the title.
  const label = (r: { label: string }, d: FeeOwed) =>
    d.kind === "fault" && d.jobTitle ? t("mny.rc.owedFaultJob", { title: d.jobTitle })
      // DEC-299: a seller debt says what it is for: the refund on the item, or the shipping label.
      : d.kind === "seller" && names?.[d.id]?.items ? t("mny.x.owedRefundOn", { items: names[d.id].items! })
      : d.kind === "seller" && names?.[d.id]?.kind?.startsWith("ship_") ? t("mny.x.owedShipLabel")
      // SHO-301: a shop order our team refunded, in part or in full, after the shop was paid.
      : d.kind === "seller" && names?.[d.id]?.kind === "shop_part_refund" ? t("mny.x.owedShopPart")
      : d.kind === "seller" && names?.[d.id]?.kind === "shop_hand_refund" ? t("mny.x.owedShopRefund")
      : r.label;
  const rows: { label: string; when: string; items: typeof data }[] = [
    // FTU-1369: in the member's language.
    { label: wordInLang("mny.rc.owedFault", "Card cost from one of your jobs, after our team's decision"), when: t("mny.x.owedFaultWhen"), items: fault },
    { label: t("mny.x.owedSeller"), when: t("mny.x.owedSellerWhen"), items: seller },
  ].filter((r) => r.items.length > 0);
  return (
    <div
      data-fees-owed=""
      className="rounded-2xl px-4 py-3"
      style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
    >
      <p className="font-sans font-bold text-ds-14 text-foreground">{t("mny.x.owedTitle")}</p>
      <ul className="mt-2 space-y-1.5">
        {rows.flatMap((r) =>
          r.items.map((d) => (
            <li key={d.id} className="flex items-start justify-between gap-3 text-ds-13">
              <span className="leading-snug">
                {/* JOB-361: a job debt opens the job it came from. */}
                {d.kind === "fault" && d.jobId && inRouter
                  ? <Link to={`/jobs/${d.jobId}`} className="block text-foreground link-standard" data-fees-owed-job="">{label(r, d)}</Link>
                  : <span className="block text-foreground">{label(r, d)}</span>}
                <span className="block text-ds-12 text-muted-foreground">{r.when}</span>
              </span>
              <span className="shrink-0 font-bold tabular-nums" style={{ color: "hsl(var(--accent-ink))" }}>
                −{formatUsd(d.cents)}
              </span>
            </li>
          )),
        )}
      </ul>
      <p className="mt-2 text-ds-12 text-muted-foreground">{t("mny.x.owedNothing")}</p>
      {seller.length > 0 && <p className="mt-1 text-ds-12 text-muted-foreground" data-fees-owed-no-sale="">{t("mny.x.owedNoSale")}</p>}
      <p className="mt-1 text-ds-12">
        {inRouter
          ? <Link to="/support" className="font-semibold underline underline-offset-2" data-fees-owed-question="">{t("mny.x.owedQuestion")}</Link>
          : <a href="/support" className="font-semibold underline underline-offset-2" data-fees-owed-question="">{t("mny.x.owedQuestion")}</a>}
      </p>
    </div>
  );
}
