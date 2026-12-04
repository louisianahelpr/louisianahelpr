import { Link } from "react-router-dom";
import { ChevronRight, Truck } from "lucide-react";
import "@/lib/i18n/enDeclutter";
import { t } from "@/lib/i18n/language";

/** Deliver for pay, also reachable from Selling (the Deliver tab is ?tab=deliver; old ?view=deliver links still open it). */
export function DeliverEntry() {
  return (
    <Link
      to="/declutter?tab=deliver"
      className="flex items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Truck className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-ds-14">{t("decl.hv.deliver")}</span>
        <span className="block text-ds-13 text-muted-foreground">{t("decl.hv.deliverSub")}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
