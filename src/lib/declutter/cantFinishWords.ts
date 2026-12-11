/**
 * BUY-36 / FTU-1163: where a delivery the Helpr can't finish stands, in the buyer's or the seller's words. Words only
 * (no React, no Supabase), so the buyer's order card head (BuyingOrders) can say it as its one status line while the
 * delivery panel (DeliveryCantFinish, DeclutterDeliveryViews) is still lazy.
 */
import type { TaskView } from "@/lib/helprTasks/api";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What the buyer gets back when nobody is at fault (owner 10-30: the buyer bears the card fee, and the screen says so). */
const NOBODYS_FAULT_REFUND = () => t("ddv.q11.nobodysFault");

/**
 * FTU-0973 (fix queue 12-03 Q1-07): what the Helpr says is wrong, for the side that has to fix it. Only the four
 * reasons that ask the buyer for a fix (waiting_fix) have a line; null for anything else.
 */
const FIX_REASONS = ["wrong_address", "cant_get_in", "nobody_there", "wont_fit"] as const;
export function stuckReasonLine(v: TaskView, who: string): string | null {
  const r = FIX_REASONS.find((x) => x === v.stuck_reason);
  return r ? t(`ddv.cf.r.${r}`, { who }) : null;
}

/** The buyer's and the seller's line on the delivery card, while it is reported. */
export function cantFinishLine(v: TaskView, side: "buyer" | "seller", who: string): string | null {
  const by = (iso?: string | null) => (iso ? when(iso) : t("ddv.q11.soon"));
  switch (v.stuck_stage) {
    case "waiting_fix":
      return side === "buyer"
        ? t("ddv.q11.cfFixBuyer", { who, by: by(v.stuck_fix_by), refund: NOBODYS_FAULT_REFUND() })
        : `${t("ddv.q11.cfFixSeller", { who, by: by(v.stuck_fix_by) })}${stuckReasonLine(v, who) ? ` ${stuckReasonLine(v, who)}` : ""}`;
    case "retrying":
      return t("ddv.q11.cfRetry", { who });
    case "returning":
      if (v.stuck_fault === "helpr") {
        return side === "buyer"
          ? t("ddv.q11.cfBackBuyer", { who, by: by(v.stuck_return_by) })
          : t("ddv.q11.cfBackSeller", { who, by: by(v.stuck_return_by) });
      }
      return side === "buyer"
        ? t("ddv.q11.cfNoneBuyer", { refund: NOBODYS_FAULT_REFUND() })
        : t("ddv.q11.cfNoneSeller", { who, by: by(v.stuck_return_by) });
    case "returned":
      return side === "buyer" ? t("ddv.q11.cfReturned", { who }) : null;
    case "awaiting_choice":
      return side === "buyer" ? t("ddv.q11.cfChoose", { by: by(v.stuck_choice_by) }) : t("ddv.cf.sellerAwaiting");
    case "collecting":
      return side === "buyer" ? t("ddv.q11.cfCollectBuyer", { who, note: v.stuck_collect_note ?? "" }) : t("ddv.q11.cfCollectSeller");
    default:
      return null;
  }
}
