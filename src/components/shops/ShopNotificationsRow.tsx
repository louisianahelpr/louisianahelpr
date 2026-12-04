import { Link } from "react-router-dom";
import { Bell, ChevronRight } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * SHO-498 (fix queue 1203): My shop's way to its notification switches. A shop owner asking "how do I hear about
 * orders?" starts here; the link opens the Shops group on Notifications (?show=shops scrolls to it), as Declutter
 * settings do with show=declutter.
 */
export function ShopNotificationsRow({ className }: { className: string }) {
  return (
    <div className={className}>
      <Link
        to="/profile?tab=notifications&show=shops"
        data-testid="shop-notifications-row"
        className="flex min-h-11 items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="h-5 w-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold">{wordInLang("np.shops.row", "Notifications")}</span>
          <span className="block text-ds-13 text-muted-foreground">{wordInLang("np.shops.rowHint", "Choose how you hear about orders, messages and shop updates.")}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </div>
  );
}
