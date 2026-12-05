import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";

/**
 * JOB-366 (fix queue 12-03 Q1-14 review): create-payment answers `{ paid: true, recent: true }` when this poster's tip
 * for the same Helpr went through in the last 10 minutes and the request did not say confirmAnother. Nothing was
 * charged by THAT request, so "Your tip went through." would be false for a poster who meant a second tip. The sheet
 * asks instead, and the ask's button resends with confirmAnother: true.
 */
export function tipRecentAskLine(helperName?: string): string {
  const first = helperName ? helperName.trim().split(/\s+/)[0] : "";
  return first ? t("jp.tipRecentAsk", { name: first }) : t("jp.tipRecentAskNoName");
}
