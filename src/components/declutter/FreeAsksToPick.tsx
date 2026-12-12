/**
 * F359b (audit 11-10): a new ask on a free listing never showed under Selling's "To answer" (the count stayed put and
 * the only sign was a "Requests (1)" button on the listing row). This is that half: each free listing people asked
 * for, oldest first ask first, linking to its item page where the giver picks (DeclutterFreeClaim). The same read and
 * key Home's "Pick who gets <item>" to-do uses (useNeedsYouTodos), so the chip count and the list always agree.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { fetchFreeAsksToPick, type FreeAskToPick } from "@/lib/declutter/api";
import { SectionHeading } from "./DeclutterTabHeads";
import { pickupTimeLabel } from "@/lib/declutter/freePickupTime";
import { fetchPhotos } from "@/lib/declutter/api";
import { firstPhotos } from "./DeclutterItemCard";
import { ListingThumb } from "./ListingThumb";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

/** Read only while the giver has a free listing up (anyFreeLive), as the row's "Requests (n)" read is. */
export function useFreeAsksToPick(userId: string | null, anyFreeLive: boolean): FreeAskToPick[] {
  const q = useQuery({
    queryKey: ["declutter", "free-asks-to-pick", userId],
    queryFn: () => fetchFreeAsksToPick(userId as string),
    enabled: !!userId && anyFreeLive,
    // FTU-1300: the nav badge's one read seeds this key without pickup times (my_badge_reads), so Selling reads its own
    // rows on open; the row then says when the first ask ends.
    staleTime: 0,
  });
  return anyFreeLive ? q.data ?? [] : [];
}

/** FTU-1300: "first pickup today 3 PM", the time the soonest ask ends. */
export function firstPickupWords(iso: string): string {
  return t("dsl.free.firstPickup", { time: pickupTimeLabel(iso, (time) => t("dsl.free.today", { time })) });
}

export function FreeAsksToPick({ rows }: { rows: FreeAskToPick[] }) {
  useLanguage(); // FTU-1311: in the reader's language
  // FTU-0735: the cover photo on each row, as Selling's and the asker's lists have.
  const ids = rows.map((r) => r.item_id);
  const photos = useQuery({ queryKey: ["declutter", "photos", ids.join(",")], queryFn: () => fetchPhotos(ids), enabled: ids.length > 0 });
  const covers = firstPhotos(photos.data ?? []);
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={t("dsl.free.toGive")} data-free-asks-to-pick="">
      <SectionHeading title={t("dsl.free.toGive")} todo={rows.length} todoWords={t("dsl.free.toPick")} />
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
        {rows.map((r) => (
          <li key={r.item_id}>
            <Link to={`/declutter/item/${r.item_id}#free-requests`} className="flex min-h-14 items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <ListingThumb row path={covers.get(r.item_id)} category="other" />
              <span className="min-w-0 flex-1">
                <span className="block text-ds-15 font-semibold text-foreground [overflow-wrap:anywhere]">{r.title}</span>
                <span className="block text-ds-13 text-muted-foreground" data-free-ask-sub="">
                  {t("dsl.free.asked", { n: r.asked })}
                  {/* FTU-1300: an ask ends at its pickup time, so the row says when the first one is. */}
                  {r.first_pickup_at ? ` · ${firstPickupWords(r.first_pickup_at)}` : null}
                </span>
              </span>
              <span className="shrink-0 text-ds-14 font-bold text-[hsl(var(--sage-ink))]">{t("dsl.free.pick")}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
