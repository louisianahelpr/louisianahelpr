import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobs";
import { CARD } from "./blankCard";

/** The poster's own words. V-114: on a phone up to eight lines, then "Show more"; a short one shows in full. */
export function JobDetailsText({ text }: { text: string }) {
  const { t } = useLanguage();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsLong = text.length > 320 || text.split("\n").length > 8;
  return (
    <section aria-labelledby="job-page-details" className={`${CARD} p-4 lg:p-5`}>
      <h2 id="job-page-details" className="text-ds-16 font-semibold">{t("jobPage.details")}</h2>
      <p data-details-text="" data-clamped={detailsLong && !detailsOpen ? "" : undefined}
        className={`mt-1.5 whitespace-pre-line text-ds-15 leading-relaxed [overflow-wrap:anywhere] ${detailsLong && !detailsOpen ? "line-clamp-[8] lg:line-clamp-none" : ""}`}>
        {text}
      </p>
      {detailsLong && (
        <Button type="button" variant="link" data-details-more="" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((v) => !v)}
          size="sm" className="mt-1 px-0 text-ds-15 font-normal lg:hidden">
          {detailsOpen ? t("jobPage.showLess") : t("jobPage.showMore")}
        </Button>
      )}
    </section>
  );
}
