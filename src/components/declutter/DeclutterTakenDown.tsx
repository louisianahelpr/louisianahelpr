/**
 * Taken-down listings (owner 2026-10-28, walkthrough shots 48-49; deep audit SE-1): a listing the seller took down
 * stays in their history under "Taken down" with a way back. Relist puts it back to a draft
 * (declutter_reopen_listing, 20261028180400; its words and prices kept, its photos were deleted at take-down) and
 * opens the sell flow on it, where every listing rule runs again at publish.
 */
import { Link } from "react-router-dom";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import type { CartLine, DeclutterItem } from "@/lib/declutter/api";
import { itemPriceLabel } from "@/lib/declutter/distance";
import { SectionHeading } from "./DeclutterTabParts";
import { EndedSaleRows } from "./DeclutterEndedSales";
import { ReopenListingButton } from "./DeclutterReopenListing";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclSell";
import { t } from "@/lib/i18n/language";

const WHY_ON_PAGE: ReadonlySet<DeclutterItem["status"]> = new Set(["removed", "rejected"]);

/**
 * The Selling tab's history: every listing taken down (withdrawn, with Relist) or marked sold elsewhere (A2-5,
 * 'sold_elsewhere': kept as a record, no Relist), newest first; then (A2-20) the sales that ended without a
 * handover, from the last 30 days (DeclutterEndedSales).
 */
export function TakenDownSection({ items, ended = [] }: { items: DeclutterItem[]; ended?: CartLine[] }) {
  if (items.length === 0 && ended.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={t("dsl.hist.title")} data-taken-down="">
      <SectionHeading title={t("dsl.hist.title")} />
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
        {items.map((item) => (
          <li key={item.id} className="px-4 py-3" data-taken-down-row="">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {/* Its photos were deleted at take-down: the category icon stands in. */}
              <PhotoPlaceholder icon={categoryIcon(item.category)} seed={item.category} className="h-16 w-16 shrink-0 rounded-2xl" iconClassName="h-6 w-6" />
              <div className="min-w-0 flex-1">
                {/* Q4-65 FTU-1189: a rejected or removed row opens its item page, where the reason is. */}
                <p className="line-clamp-2 break-words text-ds-15 font-semibold text-muted-foreground" title={item.title}>{WHY_ON_PAGE.has(item.status) ? <Link to={`/declutter/item/${item.id}`} className="underline underline-offset-2">{item.title}</Link> : item.title}</p>
                <p className="line-clamp-2 text-ds-13 text-muted-foreground">
                  {item.status === "ended" ? t("dsl.haul.hauled") : item.status === "sold_elsewhere" ? t("dsl.hist.soldElsewhere") : item.status === "removed" ? t("dsl.hist.removed") : item.status === "rejected" ? t("dsl.hist.rejected") : t("dsl.hist.takenDown")}
                </p>
              </div>
              {/* Q2580 (audit 1102a): seven taken-down rows stacked seven full olive Relist buttons, each on its own line
                  at 375, outweighing the live work above. Relist is a quiet outline button beside the price. */}
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="text-ds-15 font-bold tabular-nums text-muted-foreground">{itemPriceLabel(item.current_price_cents)}</span>
                {item.status === "withdrawn" && <ReopenListingButton itemId={item.id} quiet />}
                {/* FTUD-50: a listing that wasn't approved comes back to a draft with its photos. */}
                {item.status === "rejected" && <ReopenListingButton itemId={item.id} quiet kind="fix" />}
              </div>
            </div>
          </li>
        ))}
        <EndedSaleRows lines={ended} />
      </ul>
    </section>
  );
}
