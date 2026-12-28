import { Link, useSearchParams } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enPublic";
import { INFO_CARD_LIST, INFO_CARD_ROW, INFO_COLUMN, INFO_HEADER_COLUMN } from "./shortInfoCard";
import { BUMP_PRICES } from "@/lib/declutter/bumpPrices";
import { DECLUTTER_BUYER_FEE_FIXED_CENTS, DECLUTTER_BUYER_FEE_PERCENT, buyNowTotalCents } from "@/lib/declutter/money";

/**
 * /fees (audit 11-10 F255, owner 2026-11-11 morning pop-up): what Louisiana Helpr charges, in words only. No rate and
 * no number for Jobs (owner rule #20, membersSeeNoFeeWords): the owner's exact sentences (wording made exact 11-11 afternoon).
 * Declutter's line (design audit areas 11-18 #9) names its buyer's fee from money.ts, as Help and the Terms do (owner
 * 11-07: Declutter shows its fee). Guards: src/test/feesAndSafetyPages.test.tsx, src/test/area01LandingGuest1118.test.tsx.
 */
export default function Fees() {
  usePageMeta(PUBLIC_PAGE_META["/fees"]);
  // F260q (owner 11-11): Spanish when chosen; the English is the owner's exact sentences, in enPublic.ts.
  const { t } = useLanguage();
  // FTUD-236: Jobs and Declutter are two groups, each with its heading; coming from Declutter (?for=declutter, the
  // footer's link there) Declutter's comes first.
  const [params] = useSearchParams();
  const declutterFirst = params.get("for") === "declutter";
  const jobs = (
    <section key="jobs" className="space-y-2" data-fees-group="jobs">
      <h2 className={`${INFO_COLUMN} text-ds-16 font-semibold`}>{t("fees.jobsHead")}</h2>
      <ul className={`${INFO_COLUMN} ${INFO_CARD_LIST}`} data-fees-body="">
        <li className={INFO_CARD_ROW}>{t("fees.postFree")}</li>
        <li className={INFO_CARD_ROW}>{t("fees.shownFirst")}</li>
        <li className={INFO_CARD_ROW}>{t("fees.helprsSeePay")}</li>
        {/* Owner 12-7 (exec review H1): "Full details in our Terms.", Terms linked, after the job-fee sentences. */}
        <li className={INFO_CARD_ROW} data-fees-terms="">
          {t("fees.termsLead")} <Link to="/terms" className="link-standard">{t("fees.termsLink")}</Link>.
        </li>
        {/* FTU-0682 (owner 12-22): sales tax and boost, one short line each, after the Jobs sentences. */}
        <li className={INFO_CARD_ROW} data-fees-extra="tax">{t("fees.salesTax")}</li>
        <li className={INFO_CARD_ROW} data-fees-extra="boost">{t("fees.boost")}</li>
      </ul>
    </section>
  );
  const declutter = (
    <section key="declutter" className="space-y-2" data-fees-group="declutter">
      <h2 className={`${INFO_COLUMN} text-ds-16 font-semibold`}>{t("fees.declutterHead")}</h2>
      <ul className={`${INFO_COLUMN} ${INFO_CARD_LIST}`} data-fees-declutter-list="">
        {/* Design audit areas 11-18 #9: Declutter's buyer's fee, from checkout's own constants (owner 11-07). */}
        <li className={INFO_CARD_ROW} data-fees-declutter="">
          {t("fees.declutter", { pct: DECLUTTER_BUYER_FEE_PERCENT, cents: DECLUTTER_BUYER_FEE_FIXED_CENTS })}
        </li>
        {/* V-635: one worked example, from checkout's own math. */}
        <li className={INFO_CARD_ROW} data-fees-declutter-example="">
          {t("fees.declutterExample", { price: "$20", total: `$${(buyNowTotalCents(2000) / 100).toFixed(2)}` })}
        </li>
        {/* MON-02: the one thing a seller can choose to pay for. */}
        <li className={INFO_CARD_ROW} data-fees-declutter-bump="">{t("fees.bump", BUMP_PRICES)}</li>
      </ul>
    </section>
  );
  return (
    <PublicHeaderPage phoneAppChrome guestJoin title={t("fees.title")} backTo="/" bottomPaddingClassName="pb-8" headerWrapperClassName={INFO_HEADER_COLUMN}>
      <div className="space-y-section">{declutterFirst ? [declutter, jobs] : [jobs, declutter]}</div>
    </PublicHeaderPage>
  );
}
