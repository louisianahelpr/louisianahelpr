import { Link } from "react-router-dom";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { useIdCheckOnForViewer } from "@/lib/useIdCheckOnForViewer";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enPublic";
import { INFO_CARD_LIST, INFO_CARD_ROW, INFO_COLUMN, INFO_HEADER_COLUMN } from "./shortInfoCard";

/**
 * /safety (audit 11-10 F255, owner 2026-11-11 morning pop-up): every member is ID-checked, Stripe holds the money until
 * you approve the work (V-638), and where to report a problem on a job (FTU-0925). The ID line follows the identity_check switch
 * (useIdCheckOnForViewer; identityCheckOffEntryPoints), so the page never promises a check that is off.
 * Guard: src/test/feesAndSafetyPages.test.tsx.
 */
export default function Safety() {
  usePageMeta(PUBLIC_PAGE_META["/safety"]);
  const idCheckOn = useIdCheckOnForViewer();
  // F260q (owner 11-11): Spanish when chosen (enPublic.ts / esPublic.ts).
  const { t } = useLanguage();
  return (
    <PublicHeaderPage phoneAppChrome guestJoin title={t("safety.title")} backTo="/" bottomPaddingClassName="pb-8" headerWrapperClassName={INFO_HEADER_COLUMN}>
      {/* V-637 (audit 12-03): one line that says what the page is for. */}
      <p className={`${INFO_COLUMN} mb-4 px-1 text-ds-15 text-muted-foreground`} data-safety-intro="">{t("safety.intro")}</p>
      <ul className={`${INFO_COLUMN} ${INFO_CARD_LIST}`} data-safety-body="">
        {idCheckOn && <li className={INFO_CARD_ROW}>{t("safety.idChecked")}</li>}
        <li className={INFO_CARD_ROW}>{t("safety.moneyHeld")}</li>
        {/* Owner 12-7 (exec review H2): no background checks, no job insurance, 911 first. */}
        <li className={INFO_CARD_ROW} data-safety-not-covered="">{t("safety.notCovered")}</li>
        {/* FTU-0925: where the report controls are, not "from any job" (a job can't be disputed once approved). */}
        <li className={INFO_CARD_ROW} data-safety-report="">
          {t("safety.report")}{" "}
          <Link to="/help#faq-trust-safety" className="underline underline-offset-2">{t("safety.reportHelpLink")}</Link>
        </li>
        {/* Design audit areas 11-18 #9: the Declutter side. */}
        <li className={INFO_CARD_ROW} data-safety-declutter="">{t("safety.declutter")}</li>
      </ul>
      {/* FTU-0923 (audit 12-03): what to do, not only what we do. Meeting safely, the SOS button, scams, 911, report
          and block. V-637 (audit 12-03): in three short groups a nervous first-timer can scan, before, during and if
          something goes wrong, with Contact support in the last one. Plain headings, no icons (design rules 6). */}
      <div className={`${INFO_COLUMN} mt-4 space-y-4`} data-safety-tips="">
        <section aria-labelledby="safety-before">
          <h2 id="safety-before" className="mb-2 px-1 text-ds-17 font-semibold" data-safety-group="before">{t("safety.groupBefore")}</h2>
          <ul className={INFO_CARD_LIST}>
            <li className={INFO_CARD_ROW}>{t("safety.beforeHire")}</li>
            <li className={INFO_CARD_ROW}>{t("safety.scams")}</li>
          </ul>
        </section>
        <section aria-labelledby="safety-meeting">
          <h2 id="safety-meeting" className="mb-2 px-1 text-ds-17 font-semibold" data-safety-group="meeting">{t("safety.groupMeeting")}</h2>
          <ul className={INFO_CARD_LIST}>
            <li className={INFO_CARD_ROW}>{t("safety.atHome")}</li>
            <li className={INFO_CARD_ROW}>{t("safety.meetSafe")}</li>
          </ul>
        </section>
        <section aria-labelledby="safety-wrong">
          <h2 id="safety-wrong" className="mb-2 px-1 text-ds-17 font-semibold" data-safety-group="wrong">{t("safety.groupWrong")}</h2>
          <ul className={INFO_CARD_LIST}>
            <li className={INFO_CARD_ROW}>{t("safety.reportBlock")}</li>
            <li className={`${INFO_CARD_ROW} font-semibold`} data-safety-911="">
              {t("safety.danger")}{" "}
              <a href="tel:911" className="underline underline-offset-2">{t("safety.call911")}</a>
            </li>
            <li className={INFO_CARD_ROW}>
              <Link to="/support?topic=report_someone" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2">{t("safety.supportLink")}</Link>
            </li>
          </ul>
        </section>
      </div>
      <nav aria-label={t("safety.moreHelp")} className={`${INFO_COLUMN} mt-4 flex flex-wrap items-center gap-x-1 font-sans text-ds-15 font-semibold`} data-safety-links="">
        <Link to="/rules" className="inline-flex min-h-11 items-center px-2 underline underline-offset-2">{t("safety.rulesLink")}</Link>
        <span aria-hidden className="text-muted-foreground">·</span>
        <Link to="/help" className="inline-flex min-h-11 items-center px-2 underline underline-offset-2">{t("safety.helpLink")}</Link>
      </nav>
    </PublicHeaderPage>
  );
}
