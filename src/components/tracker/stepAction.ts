import "@/lib/i18n/enTracker";
import type { MsgKey } from "@/lib/i18n/en";
import { t } from "@/lib/i18n/language";

/** The next step's button words in the member's language (F260q); STATUSES keeps the English. */
export const stepAction = (key: string): string => t(`trk.act.${key}` as MsgKey);
