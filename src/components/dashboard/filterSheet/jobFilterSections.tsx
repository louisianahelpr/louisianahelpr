import type { ReactNode } from "react";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import "@/lib/i18n/enJobsHelpr";
import { t } from "@/lib/i18n/language";
import { Bookmark, Rocket, Zap } from "lucide-react";
import type { MsgKey } from "@/lib/i18n/en";
import { jobCategoryPillLabel } from "@/components/dashboard/JobActiveFilters";
import type { FilterSheetSection } from "@/components/dashboard/FilterSheet";
import {
  SortContent,
  CategoryContent,
  NearbyContent,
  WhenContent,
} from "@/components/dashboard/JobFilters";
import { PayRangeSlider, payRangeLabel } from "@/components/dashboard/filterSheet/PayRangeSlider";
import { AvailabilityRow, ToggleRow, WantsQuotesRow } from "@/components/dashboard/filterSheet/FilterSheetRows";

export interface JobFilterSectionsArgs {
  selectedCategory: string | null;
  setSelectedCategory: (v: string | null) => void;
  sortBy: string;
  setSortBy: (v: string) => void;
  /* ---- Price range (board 24): the existing min/max budget state ---- */
  minBudget?: string;
  setMinBudget?: (v: string) => void;
  maxBudget?: string;
  setMaxBudget?: (v: string) => void;
  /* ---- When (board 24): the job's day, plus the legacy expiry window ---- */
  jobWhen?: string;
  setJobWhen?: (v: string) => void;
  expiresWithin: string;
  setExpiresWithin: (v: string) => void;
  boostedOnly: boolean;
  setBoostedOnly: (v: boolean) => void;
  urgentOnly: boolean;
  setUrgentOnly: (v: boolean) => void;
  /* ---- Distance (omit together with showNearby={false}) ---- */
  locationFilter?: string;
  setLocationFilter?: (v: string) => void;
  userLocStatus?: "idle" | "loading" | "ready" | "error";
  /** JOB-019: the location is a parish centre, not a device fix. */
  userLocApproximate?: boolean;
  userLocMessage?: string;
  /* ---- "During my hours" row (omit together with showAvailability={false}) ---- */
  matchAvailability?: boolean;
  setMatchAvailability?: (v: boolean) => void;
  hasAvailability?: boolean;
  /** Hide the availability row (guests have no schedule). */
  showAvailability?: boolean;
  /* ---- "Saved jobs only" row (omit on surfaces without saves, e.g. guest) ---- */
  savedOnly?: boolean;
  onToggleSavedOnly?: () => void;
  savedCount?: number;
  /** JOB-040: every saved job, shown or not. 0 = never saved: the hint says how to save one, not "None open". */
  savedTotal?: number;
  /** JOB-042: how many jobs this device hid ("Not interested"), and the way to bring them back. */
  hiddenCount?: number;
  onShowHidden?: () => void;
  /* ---- "Wants quotes" row: passed only while the hidden 'quotes' switch is on ---- */
  wantsQuotes?: boolean;
  onToggleWantsQuotes?: () => void;
  /**
   * Hide the Distance section. Default on: the radius is a client-side
   * haversine over the view's masked coordinates fed by browser geolocation,
   * which needs no account (BD-001), so a signed-out visitor can use it too.
   * No radius is selected by default and nothing asks for location until a
   * distance chip is tapped (lead, board 24: farther jobs must stay visible).
   */
  showNearby?: boolean;
  /** "Saved searches" action row at the end of "Show only" (signed-in only). */
  savedSearchesButton?: ReactNode;
  /**
   * Set on a signed-out surface: where the three account-only controls send a
   * visitor. "Saved jobs only", "During my hours" and "Saved searches" render
   * as rows that route there instead of being omitted, so a visitor can still
   * learn that saving a job or matching their hours exists.
   */
  signupHref?: string;
}

/**
 * The stacked job-filter sections for the FilterSheet (board 24), ONE builder
 * for the signed-in feed and the signed-out /browse feed so the two cannot
 * drift apart.
 *
 * Order: Category · Sort · Price · Distance · When · Show only (spec §3 "Filter sheet" had Category fifth; owner
 * 11-25 moved the Browse category chips in here, so it leads). View (List / Map) is prepended by the caller where a
 * map exists. Guard: src/test/phoneCompactBrowse1125.test.tsx.
 *
 * D-054 (design audit 12-21): Category, Sort, Price, Distance and When are closed rows that show the choice in effect
 * and open on tap; only the Show only switches stay open. Guard: src/test/filterClosedRows1222.test.tsx.
 *
 * Every chip section renders the SAME chip at the SAME size in a wrapping row
 * (`chipBase`/`chipRow` in JobFilters.tsx).
 *
 * Price comes back after its 2026-08 removal because board 24 (owner-approved
 * 2026-10-20) draws it. It is a two-thumb range over the existing min/max
 * budget state, so saved searches, the map and the header count already
 * honour it. The price section renders only when the caller passes the
 * budget setters.
 */
export function buildJobFilterSections(args: JobFilterSectionsArgs): FilterSheetSection[] {
  const {
    selectedCategory, setSelectedCategory,
    locationFilter = "", setLocationFilter,
    sortBy, setSortBy,
    minBudget = "", setMinBudget, maxBudget = "", setMaxBudget,
    jobWhen = "", setJobWhen,
    expiresWithin, setExpiresWithin,
    matchAvailability = false, setMatchAvailability, hasAvailability = false,
    boostedOnly, setBoostedOnly,
    urgentOnly, setUrgentOnly,
    userLocStatus, userLocApproximate, userLocMessage,
    savedOnly = false, onToggleSavedOnly, savedCount = 0, savedTotal, hiddenCount = 0, onShowHidden,
    wantsQuotes = false, onToggleWantsQuotes, showAvailability = true,
    showNearby = true,
    savedSearchesButton, signupHref,
  } = args;

  const sections: FilterSheetSection[] = [
    // Owner 11-25 ("move the category chips into the filter"): the chip row left Browse, so Category leads the sheet.
    {
      key: "category",
      title: t("jh.f.category"),
      row: { value: selectedCategory ? jobCategoryPillLabel(selectedCategory) : t("jh.f.catAll") },
      content: (
        <CategoryContent
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
        />
      ),
    },
    {
      key: "sort",
      title: t("jh.f.sort"),
      row: { value: t(`jh.f.sort.${sortBy}` as MsgKey) },
      content: <SortContent sortBy={sortBy} setSortBy={setSortBy} />,
    },
  ];

  if (setMinBudget && setMaxBudget) {
    sections.push({
      key: "price",
      title: t("jh.f.price"),
      row: { value: (
        // Rust only when it shows a real $ range (rust = money); "Any price" is muted ink.
        <span
          className={`text-ds-13 ${minBudget || maxBudget ? "font-bold" : "text-muted-foreground"}`}
          style={minBudget || maxBudget ? { color: "hsl(var(--burnt-sienna))" } : undefined}
          data-testid="pay-range-value"
        >
          {payRangeLabel(minBudget, maxBudget)}
        </span>
      ) },
      content: (
        <PayRangeSlider
          minBudget={minBudget}
          setMinBudget={setMinBudget}
          maxBudget={maxBudget}
          setMaxBudget={setMaxBudget}
        />
      ),
    });
  }

  if (showNearby && setLocationFilter) {
    sections.push({
      key: "nearby",
      title: t("jh.f.distance"),
      row: { value: locationFilter.startsWith("nearby:") ? `${parseFloat(locationFilter.slice(7))} mi` : t("jh.f.any") },
      content: (
        <NearbyContent
          locationFilter={locationFilter}
          setLocationFilter={setLocationFilter}
          status={userLocStatus}
          approximate={userLocApproximate}
          message={userLocMessage}
        />
      ),
    });
  }

  if (setJobWhen) {
    sections.push({
      key: "when",
      title: t("jh.f.when"),
      row: { value: t(`jh.f.when.${jobWhen || "any"}` as MsgKey) },
      content: (
        <WhenContent
          jobWhen={jobWhen}
          setJobWhen={setJobWhen}
          expiresWithin={expiresWithin}
          setExpiresWithin={setExpiresWithin}
        />
      ),
    });
  }

  sections.push(
    {
      key: "show-only",
      title: t("jh.f.showOnly"),
      content: (
        <div className="space-y-2.5">
          {onToggleWantsQuotes && <WantsQuotesRow checked={wantsQuotes} onToggle={onToggleWantsQuotes} />}
          {onToggleSavedOnly && (
            <ToggleRow
              icon={Bookmark}
              label={t("jh.f.savedOnly")}
              hint={<p className="text-ds-11 text-muted-foreground leading-snug">{savedCount > 0 ? t("jh.f.savedN", { n: savedCount }) : savedTotal === 0 ? t("jh.f.howToSave") : t("jh.f.noneOpen")}</p>}
              checked={savedOnly}
              onChange={() => onToggleSavedOnly()}
              ariaLabel={t("jh.f.savedAria")}
            />
          )}
          {/* FTU-0375: Urgent first (better pay for the Helpr), Boosted (paid placement) after it.
              Urgent is NOT a synonym for Boosted: Boosted is paid placement;
              Urgent is `urgent_fee` on top of the budget, which the Helpr
              takes home, so it is the one switch that finds better-paying work. */}
          <ToggleRow
            icon={Zap}
            label={t("jh.f.urgent")}
            hint={
              <p className="text-ds-11 text-muted-foreground leading-snug">
                {t("jh.f.urgentHint")}
              </p>
            }
            checked={urgentOnly}
            onChange={setUrgentOnly}
            ariaLabel={t("jh.f.urgentAria")}
          />
          <ToggleRow
            icon={Rocket}
            label={t("jh.f.boosted")}
            hint={
              <p className="text-ds-11 text-muted-foreground leading-snug">
                {t("jh.f.boostedHint")}
              </p>
            }
            checked={boostedOnly}
            onChange={setBoostedOnly}
            ariaLabel={t("jh.f.boostedAria")}
          />
          {/* Polish audit 11-27 #5: a guest saw three bordered "Sign up to save…" rows here plus the header's Join /
              Log in. One grey line now; the header keeps the one sign-up action. */}
          {!signupHref && showAvailability && setMatchAvailability && (
            <AvailabilityRow
              matchAvailability={matchAvailability}
              setMatchAvailability={setMatchAvailability}
              hasAvailability={hasAvailability}
            />
          )}
          {/* JOB-042: hidden jobs ("Not interested") could not be found again once the Undo toast went. */}
          {onShowHidden && hiddenCount > 0 && (
            <div data-filter-hidden-jobs="" className="flex items-center justify-between gap-3 text-ds-13">
              <span className="text-foreground">{t("jh.f.hiddenN", { n: hiddenCount })}</span>
              <InlineTextButton onClick={onShowHidden} className="font-medium text-foreground underline underline-offset-2">
                {t("jh.f.showHidden")}
              </InlineTextButton>
            </div>
          )}
          {savedSearchesButton}
          {signupHref && (
            <p className="text-ds-13 text-muted-foreground" data-filter-guest-signup-line="">
              {t("jh.f.guestSaveLine")}
            </p>
          )}
        </div>
      ),
    },
  );

  return sections;
}
