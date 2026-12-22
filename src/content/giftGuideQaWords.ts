import { QA_BYLINE, QA_TITLE, type QaItem } from "@/lib/guideQa.mjs";
import { inGuideLang } from "./giftGuidesLang";

/**
 * FTU-1507: the words of a guide's "Common questions" (GuideQa.tsx). The sentences themselves are written by
 * guideQa.mjs; `item`, `intro` and `updated` hand them on as they are, and their Spanish twins (giftGuidesEsQa.ts, root
 * "qa") say the same sentence in Spanish.
 */
const ENGLISH = {
  about: "About this guide",
  title: QA_TITLE as string,
  bylineGifts: QA_BYLINE.gifts as string,
  bylineOther: QA_BYLINE.other as string,
  updated: (line: string): string => line,
  intro: (line: string): string => line,
  item: (x: QaItem): QaItem => x,
};
export type QaWords = typeof ENGLISH;
export const QA_WORDS = inGuideLang(ENGLISH, "qa");
