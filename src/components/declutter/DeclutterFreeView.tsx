/**
 * Declutter > Free (OWN-FREE; owner request via the lead, 2026-10-30): the live free items nearby, closest first.
 * The same read and the same rule as Browse's "Free" filter (the Free section, 20261027170717): fetchLiveItems
 * under Browse's query key (one cache), then applyBrowseFilters with only freeOnly on, so the tab and the filter
 * can never disagree about what is free. A member's own listings never show here (owner 2026-11-25): they live under
 * Selling, and FTU-0719 puts one line at the top that points a giver with asks to the pick list there.
 */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Gift } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { fetchLiveItems, fetchPhotos, fetchWatching } from "@/lib/declutter/api";
import { useWatchToggle } from "./useWatchToggle";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { nearestFirst } from "@/lib/declutter/distance";
import { NO_FILTERS, applyBrowseFilters } from "@/lib/declutter/browseFilters";
import { ItemCard, firstPhotos } from "./DeclutterItemCard";
import { DeclutterMilesFrom } from "./DeclutterMilesFrom";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { DECLUTTER_GRID, DeclutterBrowseBones } from "./DeclutterSkeletons";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { SELL_FREE_PATH } from "@/lib/declutter/sellChooser";
import { toastWatching } from "./declutterLightActions";
import { useFreeAsksToPick } from "./FreeAsksToPick";
import { DeclutterGrowingGrid } from "./DeclutterGrowingGrid";

const FREE_ONLY = { ...NO_FILTERS, freeOnly: true };
/** FTUD-245: Browse with the Free filter on, so search and filters work on free items and keep Free. */
export const FREE_SEARCH_PATH = "/declutter?free=1";
/** FTU-1329: free items are pickup only, so items past this many miles sit under "Farther away". */
export const FREE_NEAR_MILES = 25;
const freeRowKey = (r: { item: { id: string } }) => r.item.id;


export function FreeView({ userId }: { userId: string }) {
  const { t } = useLanguage(); // FTU-0732
  const { origin, askDevice, asked, asking, canAskAgain, deviceNote, zip } = useDeclutterOrigin();
  const lat = origin.status === "ready" ? origin.lat : null;
  const lng = origin.status === "ready" ? origin.lng : null;
  const items = useQuery({ queryKey: ["declutter", "live"], queryFn: fetchLiveItems });
  const rows = useMemo(() => {
    const from = lat !== null && lng !== null ? { lat, lng } : null;
    // Owner 2026-11-25 (phone audit #40): your own listings show under Selling, never on Browse or Free.
    const theirs = (items.data ?? []).filter((i) => i.seller_id !== userId);
    return applyBrowseFilters(nearestFirst(theirs, from, null), FREE_ONLY, "", undefined);
  }, [items.data, lat, lng, userId]);
  const ids = rows.map((r) => r.item.id);
  const photos = useQuery({ queryKey: ["declutter", "photos", ids.join(",")], queryFn: () => fetchPhotos(ids), enabled: ids.length > 0 });
  const cover = useMemo(() => firstPhotos(photos.data ?? []), [photos.data]);
  // The hearts: the same watchlist read and write as Browse's cards.
  const watching = useQuery({ queryKey: ["declutter", "watching", userId], queryFn: () => fetchWatching(userId) });
  // FTU-1075: a heart says where saved items go, as on Browse.
  const navigate = useNavigate();
  const toggleWatch = useWatchToggle(userId, () => toastWatching(navigate));
  const phase = useFeedPhase(items);
  // FTU-0719: a giver who opens Free to see who wants their item is pointed to the pick list under Selling.
  const anyOwnFreeLive = (items.data ?? []).some((i) => i.seller_id === userId && i.current_price_cents === 0);
  const asksToPick = useFreeAsksToPick(userId, anyOwnFreeLive);
  const asksLine = asksToPick.length > 0 ? (
    <p className="text-ds-14 text-muted-foreground" data-free-own-asks="">
      <Link to="/declutter?tab=selling" className="underline underline-offset-2">
        {asksToPick.length === 1 ? t("decl.fv.asksOne") : t("decl.fv.asksMany", { n: asksToPick.length })}
      </Link>
    </p>
  ) : null;
  // FTU-1304: desktop has no floating pill, so the Free tab carries its own "Give something away".
  const desktop = useIsWebDesktop();

  if (items.isError) return <ErrorState variant="inline" title={t("decl.fv.failed")} body={declutterErrorMessage(items.error)} onRetry={() => void items.refetch()} />;
  // ONE gate for the list and its cover photos (oneLoadingGatePerScreen.test.ts).
  if (items.isLoading || photos.isLoading || watching.isLoading || origin.status === "pending") return <DeclutterBrowseBones />;
  if (phase === "offline-empty") return <OfflineEmptyState body={t("decl.fv.offline")} onRetry={() => void items.refetch()} />;
  if (rows.length === 0) {
    // DEC-391 / FTU-0711: the empty state says "give something away", so it carries the button for it.
    return <>{asksLine}<BrowseEmptyState icon={Gift} title={t("decl.empty.free")} body={t("decl.emptyBody.free")}
      action={<><HideSectionCreateFab /><SectionActionPill className="mt-3" onClick={() => navigate(SELL_FREE_PATH)}>{t("decl.fv.giveAway")}</SectionActionPill></>} /></>;
  }
  const approximate = origin.status === "ready" && origin.approximate;
  const milesFrom = <DeclutterMilesFrom ask={{ origin, askDevice, asked, asking, canAskAgain, deviceNote, zip }} />;
  // FTU-1329: nearest first already; the ones past FREE_NEAR_MILES get their own heading (only once miles are known).
  const near = rows.filter((r) => r.miles == null || r.miles <= FREE_NEAR_MILES);
  const far = rows.filter((r) => r.miles != null && r.miles > FREE_NEAR_MILES);
  const card = ({ item, miles }: (typeof rows)[number]) => (
    <ItemCard item={item} photoPath={cover.get(item.id)} miles={miles} approximate={approximate}
      save={{
        on: watching.data?.has(item.id) ?? false,
        toggle: () => toggleWatch.mutate({ id: item.id, on: !(watching.data?.has(item.id) ?? false) }),
        pending: toggleWatch.isPending && toggleWatch.variables?.id === item.id,
      }}
    />
  );
  return (
    <div className="space-y-4">
      {asksLine}
      {/* Where the miles are measured from, and "Use my location", as on Browse (DA-10). */}
      {desktop ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1">{milesFrom}</div>
          <SectionActionPill variant="outline" data-free-give-away="" onClick={() => navigate(SELL_FREE_PATH)}>{t("decl.fv.giveAway")}</SectionActionPill>
        </div>
      ) : milesFrom}
      {/* DEC-391 / FTU-0710 / FTU-1304: how free works, before the first card. */}
      <p className="text-ds-14 text-muted-foreground" data-free-intro="">{t("decl.fv.intro")}</p>
      {/* FTUD-245: the Free tab has no search or filters of its own; this opens Browse with Free on, and it stays on. */}
      <p><Link to={FREE_SEARCH_PATH} className="inline-flex min-h-11 items-center text-ds-14 font-semibold underline underline-offset-2" data-free-search="">{t("decl.fv.search")}</Link></p>
      {/* Owner 12-12 ("not a smooth scroll"): a page of cards at a time, as on Browse (DeclutterGrowingGrid). */}
      {near.length > 0 && <DeclutterGrowingGrid className={DECLUTTER_GRID} testId="declutter-free-list" memoryKey="free-near" rows={near} rowKey={freeRowKey} renderRow={card} />}
      {far.length > 0 && (
        <>
          <h2 className="text-base font-semibold text-muted-foreground" data-free-farther="">{t("decl.fv.farther")}</h2>
          <DeclutterGrowingGrid className={DECLUTTER_GRID} testId={near.length > 0 ? "declutter-free-farther" : "declutter-free-list"} memoryKey="free-far" rows={far} rowKey={freeRowKey} renderRow={card} />
        </>
      )}
    </div>
  );
}
