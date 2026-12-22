// Saved Helpers — Profile tab version.
//
// Replaces the standalone /saved-helpers route. Shares the same data
// load + remove flow as the prior SavedHelpers page, but wraps the
// content in the standard Profile shell (ProfileTabHeader + tab
// container) so the back button, top padding, and dock alignment
// stay consistent with every other Profile sub-tab.

import { PopoverPillTrigger } from "@/components/ui/PopoverPillTrigger";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Heart, Search, ArrowUpDown, ListFilter, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { SearchTriggerSlot } from "@/components/ui/ScreenHeaderRow";
import { SearchIconButton } from "@/components/ui/SearchIconButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { JOB_CATEGORY_LABELS, type JobCategory } from "@/lib/jobCategories";
import { savedSortWord, sortOptions } from "@/components/profile/savedHelpersTab/types";
import type { SavedHelpersTabProps } from "@/components/profile/savedHelpersTab/types";
import { useSavedHelpers } from "@/components/profile/savedHelpersTab/useSavedHelpers";
import { SavedHelperCard } from "@/components/profile/savedHelpersTab/SavedHelperCard";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { wordInLang } from "@/lib/i18n/inLang";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";

/** Polish audit 11-27 #133: Filter and Sort show from this many saved Helprs (the audit's "hide under 6"). */
const SAVED_TOOLS_FROM = 6;
const CATEGORY_FILTER_OPTIONS = Object.entries(JOB_CATEGORY_LABELS) as [JobCategory, string][];
/** FTU-0630: the skill's name in the reader's language (the jobs' own `jc.*` words). */
const skillWord = (cat: JobCategory) => wordInLang(`jc.${cat}`, JOB_CATEGORY_LABELS[cat]);

export function SavedHelpersTab({ onBack }: SavedHelpersTabProps) {
  // Closed by default — see the note on the header icon below.
  const [searchOpen, setSearchOpen] = useState(false);
  /* ONE PRESS OUT, AND THE FOCUS COMES BACK — the dismiss contract every
     expanding search on this app now shares (PostsHeader states it in
     full, owner 2026-09-19). The trigger and the dismiss used to be the SAME
     button, which hid the focus problem behind the mouse and created a worse
     one: see the header slot below. They are two controls now, so the caret
     has to be handed back deliberately. */
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const { user } = useCurrentUser();
  const {
    helpers,
    loading,
    loadError,
    retrying,
    wasOffline,
    search,
    setSearch,
    sortBy,
    setSortBy,
    categoryFilter,
    setCategoryFilter,
    editingNoteFor,
    noteDraft,
    setNoteDraft,
    savingNote,
    loadSavedHelpers,
    openNoteEditor,
    cancelNoteEditor,
    saveNote,
    handleRemove,
    filtered,
    activeSortLabel,
  } = useSavedHelpers({ user });
  const skillOnlyMiss = !!categoryFilter && !search.trim();
  // FTU-0632: the skill-only empty title, in the reader's language (the skill too).
  const noneForSkill = (cat: JobCategory) => {
    const skill = wordInLang(`jc.${cat}`, JOB_CATEGORY_LABELS[cat]);
    return wordInLang("sh.saved.noneForSkill", `No saved Helprs for ${skill}`, { skill });
  };

  /* Declared after the hook that owns `setSearch`, so the dismiss reads in
     source order rather than relying on the closure to outrun the TDZ. */
  const closeSearch = () => {
    setSearch("");
    setSearchOpen(false);
  };
  /* Focus AFTER the commit that re-mounts the trigger. The magnifier no longer
     exists while the field is open — its slot is held empty (see the header
     below) — so `searchTriggerRef.current` is null at the moment the ✕'s click
     handler runs and a focus() call there lands on nothing, dropping the caret
     on <body>. An effect keyed on the open flag is the only place both facts
     are true, and it fires only on a true->false transition so it can never
     steal focus on first paint. */
  const wasSearchOpenRef = useRef(searchOpen);
  useEffect(() => {
    if (wasSearchOpenRef.current && !searchOpen) searchTriggerRef.current?.focus();
    wasSearchOpenRef.current = searchOpen;
  }, [searchOpen]);

  // The count that used to sit on a line of its own beneath the controls.
  // It is the READOUT of the two menus beside it — it changes when you
  // filter — so it belongs on their row, not on a fourth one.
  const countLabel =
    filtered.length === helpers.length
      ? wordInLang("jt.saved.saved", `${helpers.length} saved`, { n: helpers.length })
      : wordInLang("jt.saved.ofSaved", `${filtered.length} of ${helpers.length} saved`, { n: filtered.length, total: helpers.length });

  return (
    // Canonical Profile tab body: <ProfileTabBody> under a ProfileTabHeader, with
    // NO scroll container of its own. This tab used to be
    // `h-full flex flex-col overflow-hidden` wrapping its own
    // `overflow-y-auto` pane — a second scroller nested inside the tab
    // container in Profile.tsx, which already scrolls. That gave the screen
    // its own scrollbar, a search row pinned while the list moved under it,
    // and a 12px rhythm where every sibling tab uses 16px: the concrete
    // reason this screen read as built by someone else.
    <ProfileTabBody>
      {/* SEARCH IS AN ICON THAT OPENS A FIELD, like every other screen that
          has search (owner, 2026-09-11: "any other screen have a search bar
          like this? no then this one shouldnt either").

          The field itself was already the shared shape — a previous pass made
          it match BrowseSearchBar and left a comment claiming this screen had
          stopped being the odd one out. It had not: BrowseSearchBar renders
          only while `searchOpen`, behind a header icon, and so does the
          Messages inbox and the Activity header. Matching the FIELD while
          leaving it permanently on screen matched the paint and not the
          pattern, which is the more visible half. A saved-Helprs list is
          usually short enough to read without searching at all, so a
          permanent field also spent a row on a control most visits never
          touch. */}
      <ProfileTabHeader
        title={wordInLang("jt.saved.savedHelprs", "Saved Helprs")}
        onBack={onBack}
        rightSlot={
            /* THE MAGNIFIER OPENS; THE ✕ IN THE FIELD CLOSES (owner,
               2026-09-19: "the magnifier should move to the left and the x
               stay").

               This one button used to be BOTH — a magnifier that became an X
               in the same 44px box. That is the three-click shape in its
               purest form: press the X, the field goes, and the magnifier
               materialises under the finger that is still on the pixel, so the
               next press re-opens what you just dismissed. Now it only ever
               opens, the dismiss lives inside the field where the owner put it
               on every other screen, and while the field is up this slot is
               held OPEN rather than filled with a different control — so the
               header does not shift and nothing tappable is standing where the
               magnifier is about to come back.

               Held open too while the list loads and when it is empty (prod-audit run 43691657529, page-settle
               0.032 at 375): with no slot the title had the row to itself, and when the saved Helprs arrived the
               magnifier took 44px, the title wrapped to a second line (34 -> 65px) and the list moved down 29px. */
          helpers.length > 0 && !searchOpen ? (
            // Owner 11-21 (pop-up, "just the icon"): the shared magnifier, the same plain icon as every header's.
            <SearchIconButton
              ref={searchTriggerRef}
              data-search-trigger
              onClick={() => setSearchOpen(true)}
              label={wordInLang("jt.saved.searchSavedHelprs", "Search saved Helprs")}
            />
          ) : (
            <SearchTriggerSlot />
          )
        }
      />
      <WhoItsFor tab="saved_helpers" />

      <div className="space-y-3">
        {/* FTU-0631 (fix queue 12-3 Q3-28): what Offer a job does (it opens Post a job aimed at that one Helpr). */}
        {helpers.length > 0 && (
          <p data-saved-offer-note="" className="font-sans text-ds-13 text-muted-foreground">
            {wordInLang("sh.saved.offerNote", "Offer a job sends it to that Helpr first, for a time you choose.")}
          </p>
        )}
        {/* FTU-0661: the opt-in nudge lives in Notifications; say so where saved Helprs are. */}
        {helpers.length > 0 && (
          <p className="font-sans text-ds-13">
            <Link to="/profile?tab=notifications" data-saved-nudge-link="" className="link-standard">
              {wordInLang("sh.saved.nudgeLink", "Get told when a saved Helpr opens new days")}
            </Link>
          </p>
        )}
        {helpers.length > 0 && (
          <div className="space-y-2">
            {/* ONE coherent control group, two rows instead of four lines.

                Before: an icon-only square search BUTTON, then a Filter pill,
                then a Recent-activity pill — three peers wearing two shapes,
                one of which was a text field disguised as a menu-sized
                button — and then the result count alone on a fourth line.

                After: search is a real inline FIELD spanning row 1 (the same
                shape BrowseSearchBar and the browse filter panel already use,
                so this screen stops being the one place search is a button),
                and the two menus sit on row 2 with the count right-aligned
                beside them as their readout. Measured: all three share row 2
                at 320 / 375 / 768 / 1440 (the count's top matches the pills'
                at every one). `flex-wrap` is the safety valve for the cases
                that are wider than any of those — senior mode's larger type,
                or a long selected filter next to "12 of 40 saved" — so the
                count drops to a second line instead of pushing a pill off
                the edge. The count reads "3 saved" rather than "3 saved
                Helprs": the noun is already the page title two rows up, and
                the shorter string is what lets it share this row at 320. */}
            {searchOpen && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              {/* Deliberately NOT autoFocus: the field is permanent now, so
                  focusing it on tab-open would throw the iOS keyboard over
                  the list the user came to read. Same call BrowseSearchBar
                  makes for the same reason. `pr-10` only when there is text
                  to clear, so an empty field carries no dead right lane. */}
              {/* Owner 11-21 (search is just the icon): the field exists only after a tap on the magnifier, so it takes
                  the focus then (never on tab-open). */}
              <input
                autoFocus
                type="search"
                aria-label={wordInLang("jt.saved.searchSavedHelprs", "Search saved Helprs")}
                placeholder={wordInLang("jt.saved.searchSavedHelprs2", "Search saved Helprs…")}
                enterKeyHint="search"
                inputMode="search"
                autoComplete="off"
                spellCheck={false}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                /* Escape is the keyboard's X — same single activation, same
                   return to the pre-open state, same focus hand-back. */
                onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); } }}
                className="w-full pl-9 pr-10 h-11 text-ds-13 rounded-ds-md glass-field focus:border-primary/30 focus:outline-none focus:ring-2 focus:ring-primary/10 transition-all placeholder:text-muted-foreground"
              />
              {/* ALWAYS PRESENT, because it is the way OUT of search — the
                  field exists only while `searchOpen`, so hiding the ✕ until
                  there was text to clear left an open search bar with no
                  visible dismiss and pushed people back to the header icon
                  (which is exactly the press that used to re-open it). One
                  press clears the query AND closes the field AND hands focus
                  back, the same single activation Escape performs and the same
                  contract every other expanding search in the app keeps.
                  `pr-10` is unconditional for the same reason: the lane the ✕
                  sits in is now always occupied.

                  `.ctl-exit` is the app's one exit shape. `!min-h-0 !min-w-0`
                  because index.css's bare 44px HIG floor on every `button`
                  otherwise wins over `h-7 w-7` and spills a 44px box past the
                  field's edges — the field itself is the 44px target; this is
                  a glyph inside it. */}
              <button
                type="button"
                onClick={closeSearch}
                aria-label={wordInLang("jt.saved.closeSearch", "Close search")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 !min-h-0 !min-w-0 h-7 w-7 ctl-exit inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/60 btn-press transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {/* Polish audit 11-27 #133: Filter + Sort for 2 people was more control than list. They show from
                  SAVED_TOOLS_FROM saved Helprs (and always while a filter is on, so it can be cleared); the count stays. */}
              {(helpers.length >= SAVED_TOOLS_FROM || !!categoryFilter) && (<>
              {/* Filter — narrows the list to a skill category, next to
                  the sort control (item 26). Highlighted when active so
                  a filtered view doesn't read as a shrinking list with
                  no explanation. An ACTIVE filter is a selected control, so
                  it wears the app's one selected treatment — glossy
                  `btn-grad-primary` — not a flat tint. */}
              <Popover>
                <PopoverTrigger asChild>
                  <PopoverPillTrigger
                    on={!!categoryFilter}
                    aria-label={categoryFilter ? wordInLang("jt.saved.filter", `Filter: ${skillWord(categoryFilter)}`, { skill: skillWord(categoryFilter) }) : wordInLang("jt.saved.filterBySkill", "Filter by skill")}
                  >
                    <ListFilter className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate max-w-[80px] sm:max-w-none">
                      {categoryFilter ? skillWord(categoryFilter) : wordInLang("jt.saved.filter2", "Filter")}
                    </span>
                  </PopoverPillTrigger>
                </PopoverTrigger>
                <PopoverContent
                  // role="dialog" with no name announces as bare "dialog".
                  aria-label={wordInLang("jt.saved.filterSavedHelprsBySkill", "Filter saved Helprs by skill")}
                  // One row per job category (25 with "All Helprs", ~930px):
                  // taller than a phone. Unbounded, the rows past the bottom
                  // edge could not be reached (press-every-control 39014836855
                  // leg 3, 375 wide: "Welding" to "Other" outside the
                  // viewport). Capped at the room Radix measures below the
                  // trigger, the list scrolls inside the panel instead.
                  className="w-[min(92vw,240px)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain rounded-2xl border border-border/40 shadow-2xl bg-card p-1.5"
                  align="start"
                >
                  <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-widest px-2 pt-1 pb-1.5">
                    {wordInLang("jt.saved.filterBySkill", "Filter by skill")}
                  </p>
                  {/* Selected row is glossy, exactly like the Sort menu's.
                      It used to be a flat `bg-primary` while its sibling
                      popover a few lines below used `btn-grad-primary` —
                      two menus on one row, selecting in two different
                      visual languages. */}
                  <button
                    aria-pressed={categoryFilter === null}
                    type="button"
                    onClick={() => setCategoryFilter(null)}
                    className={`w-full text-left px-2.5 h-9 rounded-md text-ds-13 font-sans font-medium transition-colors ${
                      categoryFilter === null ? "btn-grad-primary text-[hsl(var(--parchment))]" : "text-foreground hover:bg-secondary/70"
                    }`}
                  >
                    {wordInLang("jt.saved.allHelprs", "All Helprs")}
                  </button>
                  {CATEGORY_FILTER_OPTIONS.map(([value]) => (
                    <button
                      aria-pressed={categoryFilter === value}
                      key={value}
                      type="button"
                      onClick={() => setCategoryFilter(value)}
                      className={`w-full text-left px-2.5 h-9 rounded-md text-ds-13 font-sans font-medium transition-colors ${
                        categoryFilter === value ? "btn-grad-primary text-[hsl(var(--parchment))]" : "text-foreground hover:bg-secondary/70"
                      }`}
                    >
                      {skillWord(value)}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>
              <Popover>
                <PopoverTrigger asChild>
                  <PopoverPillTrigger aria-label={wordInLang("jt.saved.sort", `Sort: ${activeSortLabel}`, { sort: activeSortLabel })}>
                    <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                    {/* Truncate long label on SE (320 px) instead of hiding
                        it — the icon alone has no visible affordance for
                        sighted users unfamiliar with the sort state. The cap
                        clears the widest option ("Recently saved", 86px at
                        11px/600) so nothing clips at 375; only 320 truncates. */}
                    <span className="truncate max-w-[90px] sm:max-w-none">{activeSortLabel}</span>
                  </PopoverPillTrigger>
                </PopoverTrigger>
                <PopoverContent
                  // role="dialog" with no name announces as bare "dialog".
                  aria-label={wordInLang("jt.saved.sortSavedHelprs", "Sort saved Helprs")}
                  className="w-[min(92vw,220px)] rounded-2xl border border-border/40 shadow-2xl bg-card p-1.5"
                  align="start"
                >
                  <p className="text-ds-10 font-semibold text-muted-foreground uppercase tracking-widest px-2 pt-1 pb-1.5">
                    {wordInLang("jt.saved.sortBy", "Sort by")}
                  </p>
                  {sortOptions.map((opt) => {
                    const active = opt.value === sortBy;
                    return (
                      <button
                        aria-pressed={active}
                        key={opt.value}
                        type="button"
                        onClick={() => setSortBy(opt.value)}
                        className={`w-full text-left px-2.5 h-9 rounded-md text-ds-13 font-sans font-medium transition-colors ${
                          active ? "btn-grad-primary text-[hsl(var(--parchment))]" : "text-foreground hover:bg-secondary/70"
                        }`}
                      >
                        {savedSortWord(opt.value)}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
              </>)}
              {/* The list's own readout, on the row with the controls that
                  change it. `aria-live` so a filter or a query announces the
                  new result count instead of the list silently shrinking. */}
              <p
                aria-live="polite"
                className="ml-auto shrink-0 font-sans text-ds-12"
                style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              >
                {countLabel}
              </p>
            </div>
          </div>
        )}

        {loading ? (
          // The SAME placeholder the tab's chunk load showed a moment earlier
          // (Q169): one skeleton, not two. The three bone rows this replaced
          // sat where the filter/sort row later appears, so every card slid
          // 60px down when the list landed (CLS 0.022 at 375).
          <ProfileTabBodyReserve tab="saved_helpers" />
        ) : loadError ? (
          // A failed RPC fetch shows a recoverable retry surface instead
          // of the misleading "no saved helprs yet" empty state.
          <ErrorState
            variant="inline"
            title={
              wasOffline
                ? wordInLang("jt.saved.weCantReachTheNetwork", "We can't reach the network.")
                : wordInLang("jt.saved.weCouldntLoadYourSaved", "We couldn't load your saved Helprs.")
            }
            body={
              wasOffline
                ? wordInLang("jt.saved.checkYourConnectionAndTry", "Check your connection and try again — your saved Helprs are safe.")
                : wordInLang("jt.saved.tapTryAgainYourSaved", "Tap Try again. Your saved Helprs are safe — this is just a loading hiccup on our end.")
            }
            onRetry={loadSavedHelpers}
            // `retrying`, NOT `loading`. This branch only renders when
            // `loading` is false (it is the preceding arm of the same
            // ternary), so `retryDisabled={loading}` was dead — the button
            // never disabled, and a second tap hit a guard that dropped it
            // silently. `retrying` is the retry's own in-flight flag, so the
            // press is visibly acknowledged and the card stays put instead of
            // flashing back to the skeleton.
            retryDisabled={retrying}
            retryLabel={retrying ? wordInLang("jt.saved.tryingAgain", "Trying again…") : wordInLang("jt.saved.tryAgain", "Try again")}
            // FTU-0634: only Try again. "Post a job instead" left this tab's empty state 2026-09-24 and had no
            // business on a load error.
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            variant="inline"
            icon={Heart}
            // FTU-1142: the olive icon bubble every other empty state wears, and no period on the title.
            // FTU-0632: a skill filter with no matches (search empty) says so, and its button turns the filter off.
            title={helpers.length === 0 ? wordInLang("jt.saved.noSavedHelprsYet", "No saved Helprs yet") : categoryFilter && skillOnlyMiss ? noneForSkill(categoryFilter) : wordInLang("jt.saved.nothingMatchesThatSearch", "Nothing matches that search.")}
            body={
              helpers.length === 0
                // FTU-0631 (fix queue 12-3 Q3-28): any Helpr can be saved, and Offer a job sends them the job first.
                ? wordInLang("sh.saved.emptyBody", "Tap the heart on any Helpr's profile to save them here. Then tap Offer a job to send them a job first, for a time you choose.")
                : skillOnlyMiss ? wordInLang("sh.saved.noneForSkillBody", "Try another skill, or show everyone you saved.") : wordInLang("jt.saved.tryADifferentSearchTerm", "Try a different search term — your saved list is intact.")
            }
            // No Post a job on the never-saved state (owner, 2026-09-24: "Remove
            // post a job from this"). V-393: a quiet "How hiring works" link instead, so it is not a dead end;
            // only a search that matches nothing offers a way back.
            action={
              helpers.length === 0 ? (
                <Link to="/help" data-saved-how-hiring="" className="text-ds-13 font-semibold underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
                  {wordInLang("sh.saved.howHiring", "How hiring works")}
                </Link>
              ) : (
                skillOnlyMiss ? (
                  <BarkPillButton onClick={() => { setCategoryFilter(null); setSearch(""); }}>
                    {wordInLang("sh.saved.showAll", "Show all Helprs")}
                  </BarkPillButton>
                ) : (
                  <BarkPillButton onClick={() => setSearch("")}>
                    {wordInLang("jt.saved.clearSearch", "Clear search")}
                  </BarkPillButton>
                )
              )
            }
          />
        ) : (
          <div className="grid gap-3 items-start pb-2">
            {/* The count that used to head this list moved onto the controls
                row above — see `countLabel`. It said the same thing one line
                lower, and a single short phrase does not earn a line of its
                own between the controls and the first card.

                ONE COLUMN (owner, 2026-09-14, VN-42: "should be 1 column").
                This reverses the earlier responsive-grid ruling, which left
                two saved Helprs in the left two-thirds of a wide page with a
                dead third beside them. The grid's reason — "Offer a Job"
                stretching across a full-width card — is handled in
                SavedHelperCard: the CTA sizes to its content from md up. */}
            {filtered.map((h) => (
              <SavedHelperCard
                key={h.helper_id}
                h={h}
                editingNoteFor={editingNoteFor}
                noteDraft={noteDraft}
                setNoteDraft={setNoteDraft}
                savingNote={savingNote}
                openNoteEditor={openNoteEditor}
                cancelNoteEditor={cancelNoteEditor}
                saveNote={saveNote}
                handleRemove={handleRemove}
              />
            ))}
          </div>
        )}
      </div>
    </ProfileTabBody>
  );
}

export default SavedHelpersTab;
