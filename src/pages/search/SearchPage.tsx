import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { useQuery } from "@tanstack/react-query";
import { Search, X, type LucideIcon } from "lucide-react";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { ResultsAnnouncer, saidResults } from "@/components/ui/ResultsAnnouncer";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useFeatureStatus } from "@/hooks/useFeature";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { getBlockedUserIds } from "@/lib/userBlocks";
import { usePageTitle } from "@/hooks/usePageTitle";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { jobDayLabel } from "@/lib/jobDateWindow";
import { readJobsAheadOfDb } from "@/lib/jobColumns";
import { SEARCH_PARAM } from "@/components/landing/heroSearch";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { firstPhotos } from "@/components/declutter/DeclutterItemCard";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { fetchPhotos, photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { fetchBumpedUntil, isBumped } from "@/lib/declutter/bump";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { shopBrowsePhotoUrl } from "@/lib/shops/browsePhoto";
import { matchesSearch, searchOrFilter, searchWordRank } from "@/lib/declutter/searchMatch";
import { CategoryIcon } from "@/components/job/CategoryIcon";
import { jobCategoryTint } from "@/lib/jobCategoryTint.mjs";
import { getCity } from "@/lib/locationUtils";
import { SaveSearchButton } from "@/components/savedSearches/SaveSearchButton";
import { browseDestinationFor } from "@/lib/browseDestination";
import { jobSearchOr, type SearchSection } from "./searchQuery";
import { SearchStart } from "./SearchStart";
import { pushRecentSearch } from "@/lib/searchHistory";
import { SHOP_HITS_MAX, useShopHits } from "./useShopHits";
import { shopGroupIcon } from "@/lib/shops/categoryIcons";
import { searchJobPrice, type PricedJobHit } from "./searchJobPrice";
import { helprsHrefFor, useHelprHits } from "./useHelprHits";
import { HelprThumb, SearchHelprsSeeAll, SearchHireLine } from "./SearchHelprs";
import { directoryCardFacts } from "@/pages/helprs/findHelprsModel";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { useJobTakeHomeFeeDollars } from "@/hooks/useFirstPayoutFee";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import "@/lib/i18n/enSearch";
import "@/lib/i18n/enSections";
import { t, useLanguage } from "@/lib/i18n/language";

/** Design audit area 02 #5: the box searches as you type, this long after the last key. */
export const SEARCH_AS_YOU_TYPE_MS = 300;

/**
 * /search?q= — one search across the sections (board 89).
 *
 * Every row is a real row: Jobs from `open_jobs_browse` (the browse view, so
 * the same visibility rules as Jobs Browse), Declutter from `declutter_items`
 * (live or reserved, RLS and the 'declutter' switch decide, as on Declutter
 * Browse). Counts are the database's exact counts, shown only when > 0.
 * Shops (Q2725) once its switch is on for a SIGNED-IN member (a guest is refused),
 * through Shops Browse's own search, shops_browse (SHO-015, useShopHits.ts).
 * Shops and Homes read "Coming soon" while their switch is off for this
 * member; nothing there is searched until it opens.
 *
 * NO ADDRESS (spec v2 §1.6): a job shows its parish, an item its area label.
 */
const PER_SECTION = 3;
/** A chip (or "See all") shows up to this many; beyond it, Jobs opens Browse. */
const MAX_ROWS = 20;

type JobHit = PricedJobHit & { id: string; title: string; category: string | null; parish: string | null; location?: string | null; date_needed: string | null; date_window_end?: string | null };
/** Audit 11-21 (P15): the town, as the Browse card names it (getCity), else the parish. */
function jobPlace(j: JobHit): string | null {
  const town = getCity(j.location ?? "");
  return town || (j.parish ? t("srch.parish", { parish: j.parish }) : null);
}
type ItemHit = { id: string; title: string; description: string | null; category: string | null; current_price_cents: number | null; price_cents: number | null; area_label: string | null; status?: string | null; bumped_until?: string | null };

function useJobHits(q: string, userId: string | null) {
  return useQuery({
    queryKey: ["search", "jobs", q, userId],
    // F071 (owner 11-09): a guest may search too. open_jobs_browse is readable signed out; a guest has no blocks.
    enabled: q.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      // Jobs Browse hides posters on either side of a block (Q573); so does
      // search, in the query itself so the exact count stays exact.
      // getBlockedUserIds throws on a failed read: the error state, never
      // jobs from someone blocked.
      const blocked = userId ? [...(await getBlockedUserIds(userId))] : [];
      // JOB-006 / FTU-0195 (fix queue 12-03): Browse's own rule (title, description or the category's name), so a
      // search finds what Browse lists. Your own posts are left out, as Browse leaves them out
      // (useDashboardJobsCount), so "See all N jobs" opens a list of the same size.
      const browseQuery = (columns: string) => {
        let query = supabase.from("open_jobs_browse").select(columns, { count: "exact" }).or(jobSearchOr(q) ?? "id.is.null");
        if (userId) query = query.neq("customer_id", userId);
        if (blocked.length) query = query.not("customer_id", "in", `(${blocked.join(",")})`);
        return query.order("created_at", { ascending: false }).limit(MAX_ROWS);
      };
      // Q2408: + date_window_end, so a window job reads "Any day Nov 4-10" (jobDayLabel); through readJobsAheadOfDb,
      // which asks once more without it on a database that does not have it yet.
      const res = await readJobsAheadOfDb(
        // Audit 11-21 (P15): + location, so a row names the town as the Browse card does ("New Iberia", not the parish).
        "id,title,category,budget,pricing_mode,parish,location,date_needed,date_window_end,urgent_fee,is_group_job,helpers_needed,customer_id,helper_fee_flat_cents,helper_fee_percent",
        browseQuery,
        { browseView: true },
      );
      return { rows: (unwrap(res) ?? []) as unknown as JobHit[], count: res.count ?? 0 };
    },
  });
}

function useItemHits(q: string, on: boolean, userId: string | null) {
  return useQuery({
    queryKey: ["search", "declutter", q, userId],
    enabled: on && q.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      // Every word, in the title, description or category, plurals folded: the one Declutter rule (DA-1,
      // searchMatch.ts). The database filter is a little wider than the rule, so the rows are re-checked here;
      // when every candidate came back the count is the re-checked count, else the database's.
      // DEC-028: Browse leaves your own listings out, so a search does too.
      const read = (filter: string, ids?: string[]) => {
        let query = supabase
          .from("declutter_items")
          .select("id,title,description,category,current_price_cents,price_cents,area_label,status", { count: "exact" })
          .in("status", ["live", "reserved"])
          .or(filter);
        if (userId) query = query.neq("seller_id", userId);
        if (ids) query = query.in("id", ids);
        return query.order("live_at", { ascending: false }).limit(MAX_ROWS);
      };
      // Audit 11-21 (P15): "clean" found 70 items and the newest 20 were mostly description hits (a duck lamp, zip
      // pouches), so the title-first sort below had few title hits to lift. A title-only read runs beside the wide
      // one, so the title hits lead even when they are older than the newest 20.
      // DBR-09 (audit 12-27): a paid bump is at the top of search, however old the listing is. An unread bump list
      // leaves the results unbumped, never empty.
      const bumped = fetchBumpedUntil().catch((err: unknown) => { report(err, { tags: { source: "SearchPage.bumps" } }); return new Map<string, string>(); });
      const [titled, res, bumps] = await Promise.all([read(searchOrFilter(q, ["title", "title", "title"]) ?? "title.ilike.*"), read(searchOrFilter(q) ?? "title.ilike.*"), bumped]);
      const paid = bumps.size > 0 ? await read(searchOrFilter(q) ?? "title.ilike.*", [...bumps.keys()]) : null;
      if (paid?.error) report(paid.error, { tags: { source: "SearchPage.bumpedItems" } });
      const all = (unwrap(res) ?? []) as ItemHit[];
      // F222 (audit 11-10): "chair" led with a blanket whose long description said chair, so results read as random.
      // Items whose TITLE has every word come first (the title read, re-checked), then the rest; newest first in each.
      const byTitle = ((unwrap(titled) ?? []) as ItemHit[]).filter((it) => matchesSearch(q, { title: it.title }));
      const first = ((paid?.data ?? []) as unknown as ItemHit[]).filter((it) => it.status !== "reserved" && matchesSearch(q, it)).map((it) => ({ ...it, bumped_until: bumps.get(it.id) }));
      const lead = new Set(first.map((it) => it.id));
      const seen = new Set(byTitle.map((it) => it.id));
      // Audit 12-1 #50: whole-word title hits ("Side table") before piece-of-a-word ones ("Tablet holder"); stable.
      const titleRank = (it: ItemHit) => searchWordRank(q, it.title);
      const rest = all.filter((it) => !seen.has(it.id) && matchesSearch(q, it));
      const ranked = [...byTitle.sort((a, b) => titleRank(a) - titleRank(b)), ...rest.sort((a, b) => searchWordRank(q, `${a.title} ${a.description ?? ""}`) - searchWordRank(q, `${b.title} ${b.description ?? ""}`))];
      const rows = [...first, ...ranked.filter((it) => !lead.has(it.id))].slice(0, MAX_ROWS);
      const total = res.count ?? 0;
      return { rows, count: total <= all.length ? rows.length : total };
    },
  });
}

/* Shared by Row and RowSkeleton so the placeholder cannot drift from the row it stands in for (Q2018). */
const ROW_CLASS = "flex items-center gap-3 px-4 py-3 min-h-[56px] border-b border-border last:border-b-0";
const THUMB_CLASS = "shrink-0 w-11 h-11 rounded-xl";
/* 28px with or without "See all" (Q2018, as Q833 did for ActivityBucketGroups): the button's 44px floor
   (index.css) made the row 44px only when a group held more than PER_SECTION rows, so no placeholder could
   match both. `-my-2` keeps its 44px target reaching 8px past the row: the group's space-y-2 below, half the
   page's space-y-4 above, so it covers no row. */
// Audit 11-21 (P15): px-4, the row's own padding, so a heading's left edge meets its rows' (it sat 12px out).
const GROUP_HEAD_CLASS = "flex min-h-7 items-center justify-between px-4";
const GROUP_CARD_CLASS = "rounded-2xl overflow-hidden";

/** The 44px square that leads every row: an item's cover photo, a job's category icon. The photo is the 160 px square
 * (Q2707 raw tiles: a live seller photo 407,886-573,453 B raw, 5,126-7,184 B as the square, 2026-11-05), the original
 * only if that fails, then the placeholder. `src`: a ready image URL (a shop's signed photo, SHO-020) in place of a
 * storage `photo` path. */
function Thumb({ photo, src, icon, seed }: { photo?: string | null; src?: string | null; icon: LucideIcon; seed: string | null }) {
  return (
    <span className={`${THUMB_CLASS} overflow-hidden bg-photo-empty`} aria-hidden>
      {src ? <FallbackImg loading="lazy" decoding="async" src={src} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt="" className="w-full h-full object-cover" fallback={<PhotoPlaceholder icon={icon} seed={seed} className="w-full h-full" />} />
        : photo ? <FallbackImg loading="lazy" decoding="async" src={squarePhotoUrl(photoPublicUrl(photo), THUMB_PHOTO_PX) ?? photoPublicUrl(photo)} retrySrc={photoPublicUrl(photo)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt="" className="w-full h-full object-cover" fallback={<PhotoPlaceholder icon={icon} seed={seed} className="w-full h-full" />} /> : <PhotoPlaceholder icon={icon} seed={seed} className="w-full h-full" />}
    </span>
  );
}

/** SHO-020: a shop row's thumb, by the signed ref shops_browse answers (never a storage path). */
const shopThumbSrc = (ref?: string | null) => (ref ? shopBrowsePhotoUrl(ref, THUMB_PHOTO_PX, "square") : null);

/** Audit 11-21 (P15): a job's square is the Browse card's category tile (src/lib/jobCategoryTint.mjs), not a seeded placeholder
 *  in another colour, so Cleaning is the same light blue here as on Browse. */
function JobThumb({ category }: { category: string | null }) {
  const tint = jobCategoryTint(category ?? "other");
  return (
    <span className={`${THUMB_CLASS} flex items-center justify-center`} style={{ background: tint.background }} aria-hidden data-search-job-tile="">
      <CategoryIcon category={category ?? "other"} aria-hidden className="w-5 h-5" style={{ color: tint.color }} />
    </span>
  );
}

function Row({ to, title, sub, price, thumb, priceInk }: { to: string; title: string; sub?: string | null; price?: string | null; thumb?: React.ReactNode; priceInk?: boolean }) {
  return (
    <Link
      to={to}
      // The title and line clip at 375; the full text stays reachable.
      title={sub ? `${title} · ${sub}` : title}
      className={`${ROW_CLASS} ctl-tint`}
    >
      {thumb}
      <span className="flex-1 min-w-0">
        <span className="block font-sans font-semibold text-ds-14 leading-snug truncate" style={{ color: "hsl(var(--ink-deep))" }}>{title}</span>
        {sub && <span className="block font-sans text-ds-12 text-muted-foreground truncate">{sub}</span>}
      </span>
      {/* Audit 11-21 (P15): a job's price is ink, as on the Browse row (jobsHairlineRows); an item keeps Declutter's rust. */}
      {/* Owner 2026-11-27 (polish audit #1): the price stands alone, no "after fees". Guard: src/test/noAfterFeesAnywhere1127.test.ts. */}
      {price && <span className="shrink-0 text-right font-sans font-bold text-ds-14 tabular-nums" style={{ color: priceInk ? "hsl(var(--ink-deep))" : "hsl(var(--accent-ink))" }}><span className="block">{price}</span></span>}
    </Link>
  );
}

function Group({ title, count, onSeeAll, children }: { title: string; count: number; onSeeAll?: () => void; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <div className={GROUP_HEAD_CLASS}>
        <h2 className="font-sans font-bold text-ds-15" style={{ color: "hsl(var(--ink-deep))" }}>{title}</h2>
        {onSeeAll && count > PER_SECTION && (
          <InlineTextButton onClick={onSeeAll} className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--bark))" }}>
            {/* Q2644: "See 20 of 59" read like a count of what is shown, not an action. */}
            {count > MAX_ROWS ? t("srch.seeMore") : t("srch.seeAllN", { n: count })}
          </InlineTextButton>
        )}
      </div>
      <div className={GROUP_CARD_CLASS} style={{ background: "hsl(var(--card))" }}>{children}</div>
    </section>
  );
}

/**
 * Q2018: while the first answer is on its way the page showed nothing under
 * the search box. This is one result group (head line + PER_SECTION rows;
 * ChipsSkeleton holds the chip row) in the SAME classes as Group and Row, so the rows that
 * land replace it in place (measured: 0px row and group shift at 375 and 1440).
 */
function GroupSkeleton() {
  return (
    <div className="space-y-2" aria-hidden data-testid="search-loading">
      <div className={`${GROUP_HEAD_CLASS} font-sans font-bold text-ds-15`}>
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className={GROUP_CARD_CLASS} style={{ background: "hsl(var(--card))" }}>
        {Array.from({ length: PER_SECTION }, (_, i) => (
          <div key={i} className={ROW_CLASS} data-testid="search-loading-row">
            <Skeleton className={THUMB_CLASS} />
            <span className="flex-1 min-w-0 space-y-2">
              <Skeleton className="h-3.5 w-3/5" />
              <Skeleton className="h-3 w-2/5" />
            </span>
            <Skeleton className="shrink-0 h-3.5 w-10" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The section chips (All / Jobs · n / Declutter · n), in their own slot above "Save this search". */
function ChipsSkeleton() {
  return (
    <div className="flex flex-wrap gap-2" aria-hidden data-testid="search-loading-chips">
      <Skeleton className="h-10 w-14 rounded-full" />
      <Skeleton className="h-10 w-28 rounded-full" />
    </div>
  );
}

/** "Shops and Homes are coming soon." from the closed sections, in order; "" when none is closed. */
function soonSentence(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return t("srch.soonOne", { name: names[0] });
  return t("srch.soonMany", { names: `${names.slice(0, -1).join(", ")} ${t("srch.and")} ${names[names.length - 1]}` });
}

/**
 * F224 (whole-app audit 2026-11-10): each closed section was a full card-sized "Coming soon" row, as big as a real
 * result. They are now one small line under the results.
 */
function SoonLine({ names }: { names: string[] }) {
  // The iPhone app shows no closed section (owner 10-31, src/lib/hideUnopenedInApp.ts); the website keeps the line.
  if (hideUnopenedInApp() || names.length === 0) return null;
  return <p data-search-soon="" className="font-sans text-ds-13 text-muted-foreground px-1">{soonSentence(names)}</p>;
}

export default function SearchPage() {
  useLanguage();
  // SEO-08 (audit 12-25): its own head, noindex, the same entry the server sends before JavaScript; then the tab's title
  // in the reader's language.
  usePageMeta(NOINDEX_PAGE_META["/search"]);
  usePageTitle(t("srch.pageTitle"));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = (params.get(SEARCH_PARAM) ?? "").trim();
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  const [section, setSection] = useState<SearchSection>("all");

  const { user, profile } = useCurrentUser();
  // Q1586(c): under 18, the empty state's Post a job is greyed and a tap says why instead of opening the form.
  const ageGate = useAgeGate();
  // Job hits are priced like the Jobs browse card (Q2642): the viewer's tier
  // rate (as useDashboardData) and the one-time setup fee still owed.
  const viewerFee = tierFeePercent(profile?.subscription_tier, profile?.subscription_expires_at ?? null);
  const firstPayoutFee = useJobTakeHomeFeeDollars();
  // A switch reads false until its answer arrives; "Coming soon" waits for
  // the settled answer so a slow read never says a section is closed.
  // L001 (landing audit 11-09, High): useFeatureStatus is false for every switch when signed out, so a guest read
  // "Declutter Coming soon" and got no Declutter results while /declutter is open to everyone. A guest's sections are
  // the switches open to EVERYONE (features_open_to_everyone, the answer the Declutter guest gate and the landing read);
  // a member's are their own switches, as before.
  const { isReady: authReady } = useAuthReady();
  const guest = authReady && !user;
  const openToAll = useSectionsOpen(guest);
  const forViewer = (key: string, member: { on: boolean; settled: boolean }) =>
    guest ? { on: !!openToAll.open?.has(key), settled: openToAll.settled } : member;
  const declutter = forViewer("declutter", useFeatureStatus("declutter"));
  const shops = forViewer("shops", useFeatureStatus("shops"));
  const homes = forViewer("rentals", useFeatureStatus("rentals"));
  const declutterOn = declutter.on;
  const switchesSettled = declutter.settled && shops.settled && homes.settled;
  const jobs = useJobHits(q, user?.id ?? null);
  const items = useItemHits(q, declutterOn, user?.id ?? null);
  // Q2725: a guest's Shops switch can be open to everyone, but anon cannot read shops, so only members search it.
  const shopsOn = shops.on && !!user;
  const shopHits = useShopHits(q, shopsOn);
  // FTU-0193 / FTU-1683 / FTU-0044: words that name a job category ("yard work", "cleaning") also list Helprs to hire.
  const helprs = useHelprHits(q);
  const helprsHref = helprsHrefFor(helprs.category);

  // Design audit area 02 #5 (11-18): it searched only on Enter, so the last results stayed under new words. The box
  // now searches as you type (a pause of SEARCH_AS_YOU_TYPE_MS); Enter still searches at once and saves the words
  // to Recent searches.
  useEffect(() => {
    const next = draft.trim();
    if (next === q) return;
    const id = setTimeout(() => setParams(next ? { [SEARCH_PARAM]: next } : {}, { replace: true }), SEARCH_AS_YOU_TYPE_MS);
    return () => clearTimeout(id);
  }, [draft]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    // F142: a search the member ran is offered again on the empty /search (SearchStart's Recent searches).
    if (next) pushRecentSearch(next);
    setParams(next ? { [SEARCH_PARAM]: next } : {}, { replace: true });
  };

  // Declutter is photo-first: each row leads with its cover photo, read the
  // way Browse reads it (its own query, so a failed photo read leaves the
  // placeholder and never hides the results).
  const itemIds = (items.data?.rows ?? []).map((r) => r.id);
  const photos = useQuery({
    queryKey: ["search", "declutter-photos", itemIds],
    enabled: itemIds.length > 0,
    staleTime: 60_000,
    queryFn: () => fetchPhotos(itemIds),
  });
  const cover = firstPhotos(photos.data ?? []);
  const jobCount = jobs.data?.count ?? 0;
  const itemCount = declutterOn ? items.data?.count ?? 0 : 0;
  const shopCount = shopsOn ? shopHits.data?.length ?? 0 : 0;
  // One Browse page is the most shops_browse answers, so a full one is "60+".
  const shopCountLabel = shopCount >= SHOP_HITS_MAX ? `${SHOP_HITS_MAX}+` : shopCount;
  const shopsHref = `/shops?q=${encodeURIComponent(q)}`;
  // isPending, not isLoading: a read paused offline stays loading, never the empty state (Q571).
  const loading = !switchesSettled || jobs.isPending || (declutterOn && items.isPending) || (shopsOn && shopHits.isPending) || (helprs.on && helprs.query.isPending);
  // A failed Helprs read hides only that group (the hire line above still opens Find a Helpr); it never fails the search.
  const helprCount = helprs.on && !helprs.query.isError ? helprs.query.data?.length ?? 0 : 0;
  const failed = jobs.isError || (declutterOn && items.isError) || (shopsOn && shopHits.isError);
  const qs = `${SEARCH_PARAM}=${encodeURIComponent(q)}`;
  const chips: { key: SearchSection; label: string; count?: number | string }[] = [
    { key: "all", label: t("srch.all") },
    ...(jobCount > 0 ? [{ key: "jobs" as const, label: t("nav.jobs"), count: jobCount }] : []),
    ...(itemCount > 0 ? [{ key: "declutter" as const, label: t("nav.declutter"), count: itemCount }] : []),
    ...(shopCount > 0 ? [{ key: "shops" as const, label: t("nav.shops"), count: shopCountLabel }] : []),
  ];
  const show = (s: SearchSection) => section === "all" || section === s;
  // Audit 11-21 (P15): Declutter always sat above Jobs ("clean": 70 items over the cleaning job). Jobs leads whenever a
  // job matches by title; Declutter leads only when no job does and an item does. Order only, never a filter.
  // (Counting title hits per section was tried first: Declutter's 20 rows outnumber a few jobs, screenshot 11-21.)
  const titleHits = (rows: readonly { title: string }[] | undefined) => (rows ?? []).filter((r) => matchesSearch(q, { title: r.title })).length;
  const jobsFirst = titleHits(jobs.data?.rows) > 0 || !declutterOn || titleHits(items.data?.rows) === 0;
  // AUD31-39: the box named Shops and Homes, both Coming soon, and was cut at 375; it names what it searches.
  // V-090: a member read "Search jobs, items and shops" with no Shops anywhere on the page, and a guest read another
  // line. Shops is not named (it opens to testers only), so everyone reads the same words.
  const fieldLabel = t(declutterOn ? "srch.fieldJI" : "srch.fieldJ");

  const jobsGroup = q && jobCount > 0 && show("jobs") && (
    <Group title={t("nav.jobs")} count={jobCount} onSeeAll={section === "all" ? () => setSection("jobs") : undefined}>
      {jobs.data!.rows.slice(0, section === "all" ? PER_SECTION : MAX_ROWS).map((j) => (
        <Row
          key={j.id}
          to={`/jobs/${j.id}`}
          title={j.title}
          thumb={<JobThumb category={j.category} />}
          sub={[jobPlace(j), j.date_needed ? jobDayLabel(j) : null].filter(Boolean).join(" · ") || null}
          price={searchJobPrice(j, user?.id ?? null, viewerFee, firstPayoutFee)}
          priceInk
        />
      ))}
    </Group>
  );
  const declutterGroup = q && declutterOn && itemCount > 0 && show("declutter") && (
    // DEC-011: past 20 rows the chip still shows 20, so "See more" opens Declutter's Browse on the same words.
    <Group title={t("nav.declutter")} count={itemCount} onSeeAll={section === "all" ? () => (itemCount > MAX_ROWS ? navigate(`/declutter?q=${encodeURIComponent(q)}`) : setSection("declutter")) : undefined}>
      {items.data!.rows.slice(0, section === "all" ? PER_SECTION : MAX_ROWS).map((it) => {
        const cents = it.current_price_cents ?? it.price_cents;
        return (
          // DEC-007: an item on hold for another buyer says so on its row.
          <Row key={it.id} to={`/declutter/item/${it.id}`} title={it.title} sub={[isBumped(it) ? wordInLang("decl.card.ad", "Ad") : null, it.area_label, it.status === "reserved" ? t("srch.onHold") : null].filter(Boolean).join(" · ") || null} thumb={<Thumb photo={cover.get(it.id) ?? null} icon={categoryIcon(it.category)} seed={it.category} />} price={typeof cents === "number" ? buyerPriceLabel(cents) : null} />
        );
      })}
    </Group>
  );

  return (
    // L005 (landing audit 11-09): a cold-opened link had no in-app entry behind it, so back went to about:blank.
    <AppPage title={t("srch.title")} onBack={() => (hasInAppHistory() ? navigate(-1) : navigate("/", { replace: true }))}>
      {/* Audit 11-21 (P15): at 1440 a row ran 1152px with its price far right. The results keep a 768px reading column
          (max-w-3xl), centred since Q5-03 (V-091). */}
      <div
        className="space-y-4 pb-6 max-w-3xl mx-auto" data-testid="search-page"
        // FTU-0215: tapping a result remembers the words, since most people never press Enter.
        onClick={(e) => { if (q && (e.target as HTMLElement).closest?.("a")) pushRecentSearch(q); }}
      >
        <form role="search" aria-label={t("srch.formAria")} onSubmit={submit} className="flex items-center gap-2 h-12 pl-4 pr-1 rounded-full border border-border focus-within:ring-2 focus-within:ring-ring" style={{ background: "hsl(var(--card))" }}>
          <Search className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="search"
            enterKeyHint="search"
            autoFocus={!q}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={fieldLabel}
            aria-label={fieldLabel}
            // The pill draws the focus ring (focus-within); the input must not draw a second, square one (audit #27).
            className="flex-1 min-w-0 bg-transparent outline-none focus-visible:outline-none font-sans text-ds-15"
          />
          {draft && (
            <Button type="button" variant="ghost" size="iconCompact" onClick={() => setDraft("")} aria-label={t("srch.clear")} className="shrink-0 text-muted-foreground ctl-exit [&_svg]:size-4">
              <X />
            </Button>
          )}
        </form>

        {q && <SearchHireLine helprsHref={helprsHref} />}
        {q && loading && !failed && <ChipsSkeleton />}
        {q && chips.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("srch.showFrom")}>
            {chips.map((c) => {
              const on = section === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSection(c.key)}
                  className={`rounded-full px-4 min-h-[40px] font-sans font-semibold text-ds-13 ${on ? "btn-grad-primary" : "border border-border"}`}
                  style={on ? undefined : { background: "hsl(var(--card))", color: "hsl(var(--ink-deep))" }}
                >
                  {c.label}{c.count ? ` · ${c.count}` : ""}
                </button>
              );
            })}
          </div>
        )}

        {q && switchesSettled && (
          // Board 91: save the words as an alert. With "All" the sheet asks
          // which open section to watch.
          <SaveSearchButton
            userId={user?.id}
            draft={{ section: declutterOn && (section === "declutter" || (section === "all" && itemCount > 0 && jobCount === 0)) ? "declutter" : "jobs", query: q, category: null, minDollars: null, maxDollars: null, radiusMiles: null }}
            sections={section === "all" && declutterOn ? ["jobs", "declutter"] : undefined}
          />
        )}

        {!q && <SearchStart userId={user?.id ?? null} declutterOn={declutterOn} signedIn={!!user} />}
        {/* Audit 11-21 (P16): a small red line here, a card on /helprs, a centred card on /browse. One ErrorState card,
            inline, naming what did not load, on every discovery page. */}
        {q && failed && (
          <ErrorState
            variant="inline"
            title={t("srch.failed")}
            body={t("srch.failedBody")}
            retryLabel={t("srch.tryAgain")}
            onRetry={() => { void jobs.refetch(); if (declutterOn) void items.refetch(); if (shopsOn) void shopHits.refetch(); }}
          />
        )}
        {q && loading && !failed && (
          <>
            <p role="status" className="sr-only">{t("srch.searching")}</p>
            <GroupSkeleton />
          </>
        )}
        <ResultsAnnouncer text={!q || loading || failed ? null : saidResults(q,
          section === "jobs" ? jobCount : section === "declutter" ? itemCount : section === "shops" ? shopCount : jobCount + itemCount + shopCount + helprCount)} />
        {q && !loading && !failed && jobCount === 0 && itemCount === 0 && shopCount === 0 && helprCount === 0 && (
          // A real empty state (audit #27): what happened, and the way on.
          <EmptyState
            icon={Search}
            title={t("srch.nothing", { q })}
            // F221 (audit 11-10): a guest has no Save button (SaveSearchButton needs an account), so the guest copy
            // makes no promise there is nothing to tap for.
            body={user
              ? t("srch.nothingMember")
              : t("srch.nothingGuest")}
            // AUD31-32: it searched Declutter too, so it offers Declutter's Browse as well.
            action={
              <span className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                {/* FTU-0193 / FTU-1683: someone who wants the work done gets the way to hire first. */}
                <Button asChild variant="primary" size="sm"><Link to="/post-job" data-search-empty-post="" onClick={(e) => { if (ageGate.underAge) { e.preventDefault(); ageGate.explain("post"); } }} {...ageGate.gatedProps("post")}>{t("srch.postJob")}</Link></Button>
                <Link to={helprsHref} data-search-empty-helprs="" className="font-sans font-semibold text-ds-14 underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>{t("srch.findHelpr")}</Link>
                {/* FTU-0043 / FTU-0157: /jobs is members only; a guest goes to the public board. */}
                <Link to={browseDestinationFor(user)} className="font-sans font-semibold text-ds-14 underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>{t("srch.browseJobs")}</Link>
                {declutterOn && (
                  <Link to="/declutter" className="font-sans font-semibold text-ds-14 underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>{t("srch.browseDeclutter")}</Link>
                )}
              </span>
            }
          />
        )}

        {jobsFirst ? jobsGroup : declutterGroup}
        {jobsFirst ? declutterGroup : jobsGroup}

        {/* FTU-0193: up to three Helprs who list the skill the words name, each opening their profile, then all of them. */}
        {q && section === "all" && helprCount > 0 && (
          <div className="space-y-1" data-search-helprs="">
            <Group title={t("srch.helprs")} count={helprCount}>
              {helprs.query.data!.map(({ helpr, stats }) => {
                const f = directoryCardFacts(helpr, stats);
                return <Row key={helpr.user_id} to={memberProfilePath(helpr.user_id)} title={f.name} sub={[f.place, f.rating].filter(Boolean).join(" · ")} thumb={<HelprThumb helpr={helpr} name={f.name} className={THUMB_CLASS} />} />;
              })}
            </Group>
            <SearchHelprsSeeAll category={helprs.category} href={helprsHref} />
          </div>
        )}
        {q && section === "all" && helprs.refusal && (
          <p className="font-sans text-ds-13 text-muted-foreground px-1" data-search-helprs-refusal="">{helprs.refusal}</p>
        )}

        {q && shopsOn && shopCount > 0 && show("shops") && (
          <Group title={t("nav.shops")} count={shopCount} onSeeAll={section === "all" ? () => (shopCount > MAX_ROWS ? navigate(shopsHref) : setSection("shops")) : undefined}>
            {shopHits.data!.slice(0, section === "all" ? PER_SECTION : MAX_ROWS).map((s) => (
              <Row key={s.id} to={`/shops/${s.id}`} title={s.name} sub={[s.category_label, s.area_label].filter(Boolean).join(" · ") || null} thumb={<Thumb src={shopThumbSrc(s.logo_ref ?? s.cover_ref)} icon={shopGroupIcon(s.group_slug)} seed={s.group_slug ?? null} />} />
            ))}
          </Group>
        )}

        {q && section === "jobs" && jobCount > MAX_ROWS && (
          <Link to={user ? `/jobs?tab=browse&${qs}` : `/browse?${qs}`} className="block text-center font-sans font-semibold text-ds-13 min-h-[44px] leading-[44px]" style={{ color: "hsl(var(--bark))" }}>
            {t("srch.seeAllJobs", { n: jobCount })}
          </Link>
        )}

        {q && section === "declutter" && itemCount > MAX_ROWS && (
          <Link to={`/declutter?q=${encodeURIComponent(q)}`} data-search-see-all-declutter="" className="block text-center font-sans font-semibold text-ds-13 min-h-[44px] leading-[44px]" style={{ color: "hsl(var(--bark))" }}>
            {t("srch.seeAllDeclutter", { n: itemCount })}
          </Link>
        )}

        {q && section === "shops" && shopCount > MAX_ROWS && (
          <Link to={shopsHref} className="block text-center font-sans font-semibold text-ds-13 min-h-[44px] leading-[44px]" style={{ color: "hsl(var(--bark))" }}>
            {t("srch.seeAllShops", { n: shopCountLabel })}
          </Link>
        )}

        {/* M8/M9 (owner 11-16): Shops and Homes are hidden from members until they launch, so the line never names them. */}
        {q && section === "all" && switchesSettled && (
          <SoonLine names={declutter.on ? [] : [t("nav.declutter")]} />
        )}
      </div>
    </AppPage>
  );
}
