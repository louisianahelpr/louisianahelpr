import { useNavigate } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { openingSoonLine } from "@/components/mobileNav/useSectionTabs";
import { useOpenActivitySections } from "./openActivitySections";
import { useHomeSummary } from "@/pages/home/homeDashboard/useHomeSummary";
import type { SectionKey } from "@/components/sections/sectionsConfig";
import { GlassTileButton } from "@/components/ui/GlassTileButton";
import "@/lib/i18n/enYourPage";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { navKey } from "@/lib/i18n/navLabels";
import { useActivityData } from "@/hooks/useActivityData";
import { bookedWorkCount } from "@/components/job-card/bookedWork";
import { ChevronRight } from "lucide-react";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { useMyShopId } from "./useMyShopId";

/** What the member reads on each tile (design audit r2 #31); the English labels stay the tiles' ids.
 *  Fix queue 1203 V-301: the Jobs and Declutter tiles read as a sentence with the section word above them ("Jobs
 *  I posted", "Declutter I'm buying"), not "Working" alone; the gray line under the heading says what each section is. */
const TILE_KEY: Record<string, MsgKey> = {
  Posted: "yp.you.tile.postedMine",
  Working: "yp.you.tile.workingMine",
  Buying: "yp.you.tile.buyingMine",
  Selling: "yp.you.tile.sellingMine",
  Orders: "yp.you.tile.orders",
  "My shop": "yp.you.tile.myShop",
  Renting: "yp.you.tile.renting",
  Owning: "yp.you.tile.owning",
};
// SHO-030: the has-a-shop read (useMyShopId) loads the Shops data code only when Shops is open here (the same cached
// key as /shops and the Create sheet), never on every /profile load.

/** V-301: one gray line under YOUR ACTIVITY says what each open section is. */
const SECTION_HINT: Partial<Record<SectionKey, MsgKey>> = {
  jobs: "yp.you.activityHint.jobs",
  declutter: "yp.you.activityHint.declutter",
};
const COUNT_KEY: Record<CountKey, MsgKey> = {
  posted: "yp.you.count.posted",
  working: "yp.you.count.working",
  selling: "yp.you.count.selling",
  shopOrders: "yp.you.count.shopOrders",
  buying: "yp.you.count.buying",
};

type CountKey = "posted" | "working" | "selling" | "shopOrders" | "buying";

/**
 * F088 (owner UI audit 11-09): a count alone ("Selling · 255") said nothing at a glance. Each count carries its status
 * word ("255 live", "1 booked"). Owner 2026-11-17 (signed-in tweaks, item 8): a count that has answered 0 reads
 * "None yet" rather than a bare label; a count still loading shows nothing (never a false "None yet").
 */
const COUNT_WORD: Record<CountKey, string> = {
  posted: "live",
  working: "booked",
  selling: "live",
  shopOrders: "open",
  buying: "in progress",
};

/**
 * FTU-0602 / FTU-1431 (fix queue 1203 Q3-39): a brand-new member read four "None yet" tiles and nothing to do. A count
 * that answered 0 keeps "None yet" (owner 11-17) and adds the next step after it ("None yet · Post a job"); the tile
 * then opens that place instead of the empty tab.
 */
const NEXT_STEP: Partial<Record<CountKey, { key: MsgKey; to: string }>> = {
  posted: { key: "yp.you.next.posted", to: "/post-job" },
  working: { key: "yp.you.next.working", to: "/jobs?tab=browse" },
  buying: { key: "yp.you.next.buying", to: "/declutter" },
  selling: { key: "yp.you.next.selling", to: SELL_START_PATH },
};

/**
 * Board 18 "YOUR ACTIVITY": both sides of every section, two tiles each, in the
 * member's Customize order (hidden sections hidden). A count only when it is
 * real and non-zero ("Posted · 2"). A section not open to this viewer has NO
 * tiles (owner, 2026-10-21: six dead "Opening soon" tiles were clutter); one
 * quiet line names them all instead ("Declutter, Shops and Homes are opening
 * soon"), spec v2 §1.8.
 */
export const ACTIVITY_TILES: Record<SectionKey, readonly { label: string; to: string; count?: CountKey }[]> = {
  jobs: [
    { label: "Posted", to: "/jobs?tab=posted", count: "posted" },
    { label: "Working", to: "/jobs?tab=working", count: "working" },
  ],
  declutter: [
    { label: "Buying", to: "/declutter?tab=buying", count: "buying" },
    { label: "Selling", to: "/declutter?tab=selling", count: "selling" },
  ],
  shops: [
    { label: "Orders", to: "/shops?tab=orders", count: "shopOrders" },
    { label: "My shop", to: "/shops?tab=shop" },
  ],
  homes: [
    { label: "Renting", to: "/rentals?tab=rent" },
    { label: "Owning", to: "/rentals?tab=own" },
  ],
};

export function YourActivity() {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const summary = useHomeSummary(user);
  // Audit 12-1 #8: Working counts every booked job, under way ones included (the same lean read Home's summary makes,
  // so one cached request, no second fetch).
  const applied = useActivityData(user, "applied", { lean: true });
  const counts = { ...summary.counts, working: bookedWorkCount(applied.appliedApps ?? []) };
  const { open, closed } = useOpenActivitySections();
  // SHO-030: with no shop, "My shop" landed on "You don't have a shop yet"; the tile says "Open a shop" and opens the
  // form instead. Until the answer is in it stays "My shop" (its place and height never change).
  // SHO-500: "My shop" says "Open a shop" to a member with no shop, and "2 to answer" to a shop with orders waiting
  // (the same shops to-dos Home lists). One read (["shops", "mine"]): null is no shop, undefined still loading.
  const myShopId = useMyShopId(!!user && open.some((s) => s.key === "shops"));
  const noShop = myShopId === null;
  const shopTodos = (summary.todos ?? []).filter((td) => td.section === "shops").length;
  const { t: tr } = useLanguage();
  const sectionName = (s: { path: string; label: string }) => { const k = navKey(s.path, s.label); return k ? tr(k) : s.label; };

  // A section not yet open to everyone is not listed (owner 10-31 in the app; owner 2026-11-17 on the website too, for
  // testers as well: Shops' and Homes' "Coming soon" tiles are gone until they launch), via the tab's `listed` answer.
  const soon = openingSoonLine(closed.map((s) => s.label));
  const hint = open.map((s) => SECTION_HINT[s.key]).filter((k): k is MsgKey => !!k).map((k) => tr(k)).join(" ");

  return (
    <section aria-label={tr("yp.you.activity")} className="flex flex-col gap-2" data-testid="you-activity">
      <h2 className="px-1 text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{tr("yp.you.activity")}</h2>
      {hint && <p data-testid="you-activity-hint" className="px-1 text-ds-13 text-muted-foreground">{hint}</p>}
      {/* Every row is one height (auto-rows-fr). */}
      <div className="grid grid-cols-2 auto-rows-fr gap-2.5">
        {open.flatMap((s) =>
          ACTIVITY_TILES[s.key].map((t) => {
            const n = t.count ? counts[t.count] ?? 0 : 0;
            const word = t.count ? COUNT_WORD[t.count] : "";
            const openShop = noShop && t.label === "My shop";
            const label = openShop ? tr("yp.you.tile.openShop") : TILE_KEY[t.label] ? tr(TILE_KEY[t.label]) : t.label;
            const countLine = t.count ? tr(COUNT_KEY[t.count], { n }) : `${n} ${word}`;
            const section = sectionName(s);
            const none = n === 0 && !!t.count && !!summary.countsKnown?.[t.count];
            const next = none && t.count ? NEXT_STEP[t.count] : undefined;
            const shopAnswer = t.label === "My shop" && !!myShopId && shopTodos > 0 ? tr("yp.you.count.shopToAnswer", { n: shopTodos }) : "";
            const status = shopAnswer || (n > 0 ? countLine : none ? (next ? `${tr("yp.you.count.none")} · ${tr(next.key)}` : tr("yp.you.count.none")) : "");
            return (
              <GlassTileButton
                key={`${s.key}-${t.label}`}
                data-activity-tile={`${s.key}:${t.label}`}
                onClick={() => navigate(openShop ? "/shops/mine" : next ? next.to : t.to)}
                title={`${section} ${label}${status ? ` · ${status}` : ""}`}
                className="px-4 py-3"
              >
                {/* No aria-label: the tile's words ("Jobs Posted 2") are its name, so the visible text is in it (axe
                    label-content-name-mismatch, WCAG 2.5.3; ui-sweep #3491). The space keeps the two lines two words;
                    whitespace between flex items draws nothing. */}
                <span className="text-ds-12 text-muted-foreground">{section}</span>{" "}
                {/* F449 (audit 11-10): at 375 "Buying · 1 in progress" was cut to "Buying · 1 in ..." by truncate; it wraps.
                    F260a (11-14): wrapped once its count came in, it grew its row 24 px under the reader at 360-390
                    (cwv-lab 375: 0.0114 of /profile's 0.1518). A tile that can carry a count keeps room for two lines
                    on a phone (2 x line-height 1.5 = 3em); from sm up the longest one fits on one line. FTU-0602 (Q3-39): "None yet ·
                    Sell something" can take two 13px lines under the label, so the room is 1.5em + 2 x 19.5px = 4.1em. */}
                {/* Fix queue 1203 V-302: on a phone the label is line 1 and the status line 2 in gray, with no "·" (it wrapped
                    mid-phrase: "Posted · None / yet"). From sm up it stays one line, "Posted · 2 live". The two-line room
                    below is unchanged (15px + 13px lines fit inside 3em). */}
                <span className={`flex flex-col sm:block text-ds-15 font-bold text-foreground break-words${t.count ? " min-h-[4.1em] sm:min-h-0" : ""}`}>
                  <span>{label}</span>
                  {status && <><span aria-hidden="true" className="hidden sm:inline"> ·</span> <span data-activity-status="" className={`text-ds-13 sm:text-ds-15 font-normal text-muted-foreground${n > 0 ? " sm:font-bold sm:text-foreground" : ""}`}>{status}{n > 0 && <ChevronRight data-activity-chevron="" className="inline w-4 h-4 ml-0.5 -mt-0.5" aria-hidden />}</span></>}
                </span>
              </GlassTileButton>
            );
          }),
        )}
      </div>
      {soon && <p data-testid="you-activity-soon" className="px-1 text-ds-13 text-muted-foreground">{soon}</p>}
    </section>
  );
}
