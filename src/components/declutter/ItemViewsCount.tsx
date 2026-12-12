/**
 * "N views" (unique people, owner request 11-05) on the seller's own Selling row and their own item page. Only ever
 * mounted for the seller; the server answers only the caller's own items anyway (declutter_my_item_view_counts).
 * While the read is loading the line keeps its height, empty (no jump when it arrives); a failed read shows nothing,
 * because a missing count is not a zero.
 *
 * FTUD-278 (first-time-user audit 12-11): a Selling row showed only views. It also says how many saved it (the count
 * Selling already reads for the offer-to-savers line, passed in; shown only when someone did) and how long it has been
 * up (from live_at), so a seller can tell a fresh listing from a stale one: "12 views · 3 saves · Listed 5 days ago".
 */
import { Eye } from "lucide-react";
import { useMyItemViewCounts, viewsLabel } from "@/lib/declutter/itemViews";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

/** Whole calendar days since a listing went up: "Listed today", "Listed 1 day ago", "Listed 5 days ago". */
export function listedAgoWords(listedAt: string, now = new Date()): string | null {
  const at = new Date(listedAt);
  if (Number.isNaN(at.getTime())) return null;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const n = Math.max(0, Math.round((day(now) - day(at)) / 86_400_000));
  return n === 0 ? t("dsl.row.listedToday") : n === 1 ? t("dsl.row.listed1") : t("dsl.row.listedN", { n });
}

export function ItemViewsCount({ sellerId, itemId, className = "", saves, listedAt }: {
  sellerId: string; itemId: string; className?: string;
  /** FTUD-278: how many saved it; shown when 1 or more. */
  saves?: number;
  /** FTUD-278: when it went up (live_at); shown as days listed. */
  listedAt?: string | null;
}) {
  const counts = useMyItemViewCounts(sellerId);
  const extra = [
    saves && saves > 0 ? t(saves === 1 ? "dsl.row.save" : "dsl.row.saves", { n: saves }) : null,
    listedAt ? listedAgoWords(listedAt) : null,
  ].filter((x): x is string => !!x);
  if (counts.isLoading) return <p aria-hidden className={`invisible text-ds-13 ${className}`}>0 views</p>;
  if (!counts.data && extra.length === 0) return null;
  const n = counts.data?.get(itemId) ?? 0;
  return (
    <p data-item-views={counts.data ? n : undefined} className={`inline-flex items-center gap-1 text-ds-13 text-muted-foreground tabular-nums ${className}`}>
      {counts.data && <Eye className="h-3.5 w-3.5" aria-hidden />}
      {[counts.data ? viewsLabel(n) : null, ...extra].filter(Boolean).join(" · ")}
    </p>
  );
}
