import { Link } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclVd2";
import { INFO_CARD_LIST, INFO_CARD_ROW, INFO_COLUMN, INFO_HEADER_COLUMN } from "@/pages/info/shortInfoCard";
import { DECLUTTER_BUYER_FEE_FIXED_CENTS, DECLUTTER_BUYER_FEE_PERCENT } from "@/lib/declutter/money";

/**
 * /declutter/how-it-works, VD2 item 5 (owner 12-12 "Build all 17"): Browse's "How it works" link went to the Help FAQ.
 * Now one short page: how to buy, then list, hand over, get paid; the seller pays $0; then how buyer protection works. The fee words
 * come from checkout's own constants (money.ts: buyer 5% + 70 cents, the seller $0), never a typed copy. Every word is
 * in enDeclVd2.ts / esDeclVd2.ts. Guard: src/test/vd2Items1to5.test.tsx.
 */
const BUY_STEPS = [
  ["vd2.hiw.buy1Title", "vd2.hiw.buy1"],
  ["vd2.hiw.buy2Title", "vd2.hiw.buy2"],
  ["vd2.hiw.buy3Title", "vd2.hiw.buy3"],
] as const;
const SELL_STEPS = [
  ["vd2.hiw.step1Title", "vd2.hiw.step1"],
  ["vd2.hiw.step2Title", "vd2.hiw.step2"],
  ["vd2.hiw.step3Title", "vd2.hiw.step3"],
] as const;
const PROTECT = ["vd2.hiw.protect1", "vd2.hiw.protect2", "vd2.hiw.protect3"] as const;


/** Three numbered steps, one card. */
function Steps({ steps, ...rest }: { steps: typeof BUY_STEPS | typeof SELL_STEPS; "data-declutter-how-steps"?: string; "data-declutter-how-buy"?: string }) {
  const { t } = useLanguage();
  return (
    <ol className={INFO_CARD_LIST} {...rest}>
      {steps.map(([title, body], i) => (
        <li key={title} className={`${INFO_CARD_ROW} flex gap-3`}>
          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-ds-14 font-semibold tabular-nums">{i + 1}</span>
          <span className="min-w-0"><strong className="block font-semibold">{t(title)}</strong>{t(body)}</span>
        </li>
      ))}
    </ol>
  );
}

export default function DeclutterHowItWorks() {
  const { t } = useLanguage();
  // The literal key, not howItWorksPath.ts: that file sits in declutter-first-screen (Browse's link), and importing it
  // here put that chunk and its closure (supabase, signed-in-shared...) on this guest page and in main's preload map.
  usePageMeta(PUBLIC_PAGE_META["/declutter/how-it-works"]);
  return (
    <PublicHeaderPage phoneAppChrome guestJoin title={t("vd2.hiw.title")} backTo="/declutter" bottomPaddingClassName="pb-8" headerWrapperClassName={INFO_HEADER_COLUMN}>
      <div className={`${INFO_COLUMN} space-y-section`} data-declutter-how="">
        {/* DBR-14 (audit 12-27): most people tap "How it works" over the items, to buy one; buying comes first. */}
        <section aria-labelledby="hiw-buy" className="space-y-2">
          <h2 id="hiw-buy" className="text-ds-17 font-semibold text-foreground">{t("vd2.hiw.buyTitle")}</h2>
          <Steps steps={BUY_STEPS} data-declutter-how-buy="" />
        </section>
        <section aria-labelledby="hiw-sell" className="space-y-2">
          <h2 id="hiw-sell" className="text-ds-17 font-semibold text-foreground">{t("vd2.hiw.sellTitle")}</h2>
          <Steps steps={SELL_STEPS} data-declutter-how-steps="" />
        </section>
        <ul className={INFO_CARD_LIST} data-declutter-how-fees="">
          <li className={INFO_CARD_ROW} data-declutter-how-seller-fee="">{t("vd2.hiw.sellerFee")}</li>
          <li className={INFO_CARD_ROW} data-declutter-how-buyer-fee="">
            {t("vd2.hiw.buyerFee", { pct: DECLUTTER_BUYER_FEE_PERCENT, cents: DECLUTTER_BUYER_FEE_FIXED_CENTS })}
          </li>
        </ul>
        <section aria-labelledby="hiw-protect" className="space-y-2">
          <h2 id="hiw-protect" className="text-ds-17 font-semibold text-foreground">{t("vd2.hiw.protectTitle")}</h2>
          <ul className={INFO_CARD_LIST} data-declutter-how-protect="">
            {PROTECT.map((k) => <li key={k} className={INFO_CARD_ROW}>{t(k)}</li>)}
          </ul>
        </section>
        <p className="text-ds-14 text-muted-foreground">
          {t("vd2.hiw.more")} <Link to="/help#faq-declutter" className="link-standard font-semibold">{t("vd2.hiw.help")}</Link>.{" "}
          <Link to="/declutter" className="link-standard font-semibold">{t("vd2.hiw.browse")}</Link>
        </p>
      </div>
    </PublicHeaderPage>
  );
}
