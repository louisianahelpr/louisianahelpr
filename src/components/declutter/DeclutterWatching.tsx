/**
 * SS-5 (saved audit 10-30): an item the member hearts could not be found again; the heart's only reads were the
 * hearts themselves. "Watching" lists them under Buying, each opening its item page. Same watchlist read and key as
 * the hearts (fetchWatching), so a heart tapped anywhere shows here.
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { fetchMyCart, fetchPhotos, fetchWatchedItems, fetchWatching, type DeclutterItem } from "@/lib/declutter/api";
import { firstPhotos } from "./DeclutterItemCard";
import { ListingThumb } from "./ListingThumb";
import { myHoldOn } from "./DeclutterYourOffer";
import { buyerPriceLabel } from "./BuyerPrice";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclOffers";
import "@/lib/i18n/enDeclVd2";

/**
 * VD2 item 2 (owner 12-12): a saved item that sold keeps its row (photo, title) with a Sold band and "See similar",
 * as Vinted does, instead of only a grey "No longer for sale". null = still for sale or on hold (no band).
 */
export function savedEndKind(status: string): "sold" | "ended" | null {
  if (status === "live" || status === "reserved") return null;
  return status === "sold" || status === "completed" || status === "sold_elsewhere" ? "sold" : "ended";
}

/** "See similar": Browse filtered to the item's category (browseFilters.ts reads ?cat=), or all of Browse. */
export function seeSimilarHref(category: string | null | undefined): string {
  return category ? `/declutter?cat=${encodeURIComponent(category)}` : "/declutter";
}

/** What a watched item's row says under its title. */
export function watchedLine(item: Pick<DeclutterItem, "status" | "current_price_cents">, heldByMe = false): string {
  // Owner 11-27 (polish audit #2): the same one price as the card, fee included.
  if (item.status === "live") return buyerPriceLabel(item.current_price_cents);
  // Audit 11-20 night #12: the buyer's own hold (Buy now or an accepted offer) is not "another buyer".
  if (item.status === "reserved" && heldByMe) return wordInLang("ip.heldForYou", "On hold for you. Check out");
  if (item.status === "reserved") return wordInLang("ip.heldForOther", "On hold for another buyer");
  return wordInLang("ip.notForSale", "No longer for sale");
}

/** "1 item you saved is no longer listed." for hearts whose item the member can't read any more. */
export function goneLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? wordInLang("ip.goneOne", "1 item you saved is no longer listed.") : wordInLang("ip.goneMany", `${n} items you saved are no longer listed.`, { n });
}


export function WatchingList() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const userId = user?.id ?? "";
  const ids = useQuery({ queryKey: ["declutter", "watching", userId], queryFn: () => fetchWatching(userId), enabled: !!user });
  const list = [...(ids.data ?? [])].sort();
  const items = useQuery({
    queryKey: ["declutter", "watching-items", list],
    queryFn: () => fetchWatchedItems(list),
    enabled: list.length > 0,
  });
  // The Buying tab's own cart read (same key), so this costs no extra request there.
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: !!user && list.length > 0 });
  // FTU-1058: each row shows its photo, like every other item list.
  const photos = useQuery({ queryKey: ["declutter", "photos", list.join(",")], queryFn: () => fetchPhotos(list), enabled: list.length > 0 });
  const covers = firstPhotos(photos.data ?? []);
  // FTU-1058: the heart's "See it" opens Buying at #declutter-saved; once the list is in, scroll to it (it sits last).
  // My Declutter's Saved row links here too, so a Helpr already on Buying is scrolled when the address changes.
  const shown = !!items.data && list.length > 0;
  const { hash } = useLocation();
  useEffect(() => {
    if (shown && hash === "#declutter-saved") {
      document.getElementById("declutter-saved")?.scrollIntoView({ block: "start" });
    }
  }, [shown, hash]);
  const failed = ids.isError ? ids.error : items.isError ? items.error : null;
  if (failed) {
    return (
      <ErrorState
        variant="inline"
        title={wordInLang("ip.savedFailed", "We couldn't load your saved items.")}
        body={declutterErrorMessage(failed)}
        onRetry={() => void (ids.isError ? ids.refetch() : items.refetch())}
      />
    );
  }
  if (list.length === 0 || !items.data) return null;
  // Live first, then on hold, then the rest; by title within each.
  const rank = (s: string) => (s === "live" ? 0 : s === "reserved" ? 1 : 2);
  const rows = [...items.data].sort((a, b) => rank(a.status) - rank(b.status) || a.title.localeCompare(b.title));
  const gone = goneLine(list.length - rows.length);
  return (
    <section id="declutter-saved" className="scroll-mt-20 space-y-2" aria-label={wordInLang("ip.saved", "Saved")} data-watching="">
      <h2 className="text-base font-semibold">{wordInLang("ip.saved", "Saved")}</h2>
      {rows.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
          {rows.map((item) => {
            const end = savedEndKind(item.status);
            return (
              <li key={item.id} className="flex items-center" data-watching-end={end ?? undefined}>
                <Link to={`/declutter/item/${item.id}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-4 py-3" data-watching-row="">
                  <span className="relative shrink-0 overflow-hidden rounded-xl">
                    <ListingThumb row path={covers.get(item.id)} category={item.category} />
                    {end && (
                      <span className={`absolute inset-x-0 bottom-0 px-1 py-0.5 text-center text-ds-11 font-semibold ${end === "sold" ? "bg-foreground text-background" : "bg-muted text-foreground"}`} data-watching-band={end}>
                        {t(end === "sold" ? "vd2.saved.sold" : "vd2.saved.ended")}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-ds-15 font-semibold">{item.title}</span>
                    {!end && <span className="block text-ds-13 text-muted-foreground">{watchedLine(item, !!myHoldOn(cart.data, item.id))}</span>}
                  </span>
                </Link>
                {end && (
                  <Link to={seeSimilarHref(item.category)} className="link-standard mr-4 inline-flex min-h-11 shrink-0 items-center text-ds-14 font-semibold"
                    aria-label={t("vd2.saved.seeSimilarAria", { title: item.title })} data-watching-similar="">
                    {t("vd2.saved.seeSimilar")}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {gone && (
        <p className="text-ds-13 text-muted-foreground">
          {gone}{" "}
          <Link to={seeSimilarHref(null)} className="link-standard font-semibold" data-watching-gone-similar="">{t("vd2.saved.seeSimilar")}</Link>
        </p>
      )}
    </section>
  );
}
