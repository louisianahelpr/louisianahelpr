import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enPushAsk";
import type { MsgKey } from "@/lib/i18n/en";

/**
 * The notifications ask's words for the action that raised it (owner 2026-11-20, ease batch item 3): "Want a ping
 * when someone applies?" right after posting a job, "...when you're hired?" after applying, "...when someone makes an
 * offer?" after listing, "...when they reply?" after a message. A lazy module, loaded with the ask (useWebPush.ts), so
 * no page's first load carries it. Null for an action without its own words: the sheet keeps its general copy.
 */
// FTU-1573: Declutter's buyer actions name themselves too (a question, an offer, Buy now, a free ask, a Wanted post, a saved search).
export type PushAskContext = "posted" | "applied" | "listed" | "message" | "online" | "delivery" | "asked" | "offered" | "bought" | "freeAsk" | "wanted" | "search";
export const PUSH_ASK_CONTEXTS: readonly PushAskContext[] = ["posted", "applied", "listed", "message", "online", "delivery", "asked", "offered", "bought", "freeAsk", "wanted", "search"];

export function pushAskWords(context: string | null | undefined): { title: string; body: string } | null {
  if (!context || !(PUSH_ASK_CONTEXTS as readonly string[]).includes(context)) return null;
  return { title: t(`pushAsk.${context}.title` as MsgKey), body: t(`pushAsk.${context}.body` as MsgKey) };
}

/**
 * FTU-1574 / FTU-1575 (first-time user audit 12-03): the general notifications sheet (an ask with no action of its
 * own) and iPhone Safari's "Get the app" sheet, in the member's language. The English matches usePermissionRationale's
 * own copy; Spanish comes from esPushAsk.ts.
 */
export function pushAskGeneralWords(): { title: string; body: string } {
  return { title: t("pushAsk.general.title"), body: t("pushAsk.general.body") };
}

export function pushAskAppWords(): { title: string; body: string; cta: string } {
  return { title: t("pushAsk.app.title"), body: t("pushAsk.app.line"), cta: t("pushAsk.app.cta") };
}
