import { LinkProblemNote } from "./KeptPostNotes";
import { ListRow } from "@/components/ui/ListRow";
import { wordInLang } from "@/lib/i18n/inLang";
import { compressImage } from "@/lib/imageCompression";
import { report } from "@/lib/errorLogger";
import { useState, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FileText, ChevronRight } from "lucide-react";
import { START_ICON } from "@/lib/categoryEmoji";
import type { LucideIcon } from "lucide-react";
import { PostJobStepHeader } from "@/components/postjob/PostJobStepHeader";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";
import { sampleJobs } from "@/data/sampleJobs";
import { inSeasonJobs } from "@/data/seasonalJobs";
import { templateInLang } from "@/data/templatesEs";
import "@/lib/i18n/enPostJobMore";
import { usePostedBefore, useRecentPostedJobs } from "@/hooks/useRecentPostedJobs";
import { track } from "@/lib/analytics";
import { CategoryIcon } from "@/components/job/CategoryIcon";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { JobCategoryGroups } from "@/components/postjob/JobCategoryGroups";
import { AiJobBuilder } from "@/components/postjob/AiJobBuilder";
import { OfferToSavedHelpr, useSavedHelpersLite } from "./OfferToSavedHelpr";
import { OpenJobLimitNotice } from "./OpenJobLimitNotice";
import GiftCardTeaser from "./GiftCardTeaser";
import { useSpendableGiftCards } from "@/hooks/useSpendableGiftCards";
import { formatShortDate, formatPriceExact } from "@/lib/format";
import type { usePostJobForm } from "./usePostJobForm";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { useDraftCheckout } from "./useDraftCheckoutState";
import { useQueuedEntryTap, type EntryTapHandlers } from "./useQueuedEntryTap";

/**
 * The entry column while its data rows settle: one collapsed-card shell per
 * real card, the shape and height (104px) of the real rows, so the column
 * holds its place and hands over to the real cards in one step.
 *
 * Five cards, always. Owner, 2026-10-01: "Offer It to a Saved Helpr" renders
 * for everyone, including an account with no saved Helprs (it used to hide
 * itself, so the real column was 4 or 5 cards and this placeholder could match
 * only one of them — a 122px jump on arrival at 375).
 *
 * DATA-AWARE (owner, 2026-10-03, Q722): the skeleton draws the column the
 * KNOWN data says will land, not the populated one. Four cards always render
 * (Start from scratch, Use a template, Offer to a saved Helpr, Get help from AI); "Pick Up Your Draft" and "Repost" are each drawn only once their
 * read has landed and says the card will show. While a read is in flight it
 * counts as absent: a cold visit (nothing cached) is mostly a new account,
 * which has neither, so its column holds 4 cards from first paint to last.
 * The fixed 5 drew the populated column and collapsed 112px at 375 on both
 * test accounts (2026-10-05).
 *
 * JOB HISTORY DECIDES THE REPOST CARD (owner, 2026-10-17): a poster with past
 * jobs gets five bones, everyone else four, so nobody sees a jump. Drawing
 * four until the read landed grew a returning poster's column by the Repost
 * card, inserted second (loading-states-refresh 39008870955, poster-e2e at
 * 375: 452px -> 574px). The answer comes from the read once it lands and,
 * before that, from what this device learned last visit (usePostedBefore).
 * On a device that has never asked (a returning poster on a new device, a
 * cleared cache) the column draws the first-time default of FOUR (lead,
 * 2026-10-17): a blank region during load is the defect class we avoid, and
 * only that rare case then sees the Repost card arrive.
 */
/*
 * JA-41 (owner pick, 2026-11-01): the first screen IS the group grid ("What do you need done?"), and the other
 * ways to start (template, saved Helpr, AI, repost) are small links under it, so a tap is saved before the first
 * field. The grid is static, so the skeleton draws the real grid (inert) and bones only for the data-dependent
 * rows: the three links always, plus "Pick up your draft" and "Repost a recent job" once known. The counting rule
 * above (job history decides Repost) is unchanged; the base is now the three links.
 */
export const ENTRY_BASE_CARD_COUNT = 3;

/**
 * Audit 11-10 W2 F305: the "Pick up your draft" card never said WHICH draft. It now opens with the draft's own title
 * and price ("Clean the kitchen · $45. Continue the request...") when the draft has a title; an untitled draft keeps
 * the plain line. `budget` is the form's string field, so a blank or non-number adds nothing.
 */
/** W-DRAFTPHOTO: only a draft that had photos or a video asks for them again. */
export const draftHadMedia = (d: { photoCount?: number; hasVideo?: boolean }): boolean => (d.photoCount ?? 0) > 0 || d.hasVideo === true;

export function draftCardLine(draft: { title: string; budget: string }, line: string): string {
  const title = draft.title.trim();
  if (!title) return line;
  const budget = Number(draft.budget);
  const price = draft.budget.trim() && Number.isFinite(budget) && budget > 0 ? ` · $${formatPriceExact(budget)}` : "";
  return `${title}${price}. ${line}`;
}

/** Data-dependent rows (links, plus the draft card) the column will hold, from what is known so far. */
export function entryCardCount(known: { draftCard: boolean; repostCard: boolean; isGuest?: boolean }): number {
  // JOB-082: a guest gets only the template link (no saved Helprs, no AI builder), so their bones draw one row.
  const base = known.isGuest ? 1 : ENTRY_BASE_CARD_COUNT;
  return base + (known.draftCard ? 1 : 0) + (known.repostCard ? 1 : 0);
}

/** Audit 11-21 (S39): at 1440 the first screen stretched its search field and group cards across 1152px. It keeps a
 *  768px column (max-w-3xl, the /search and settings reading column), the same in its loading bones so nothing moves
 *  when it lands. FTU-0303: centred like every next step (POST_JOB_DESKTOP_GRID is lg:justify-center), so the content
 *  no longer jumps sideways after the first tap. */
const ENTRY_COLUMN = "flex flex-col gap-3 lg:mx-auto lg:w-full lg:max-w-3xl";

function EntryChoiceSkeleton({ draftCard, links, grid }: { draftCard: boolean; links: number; grid: ReactNode }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-busy="true" data-testid="entry-choice-skeleton">
      <span className="sr-only">{wordInLang("postJob.loading", "Loading…")}</span>
      {draftCard && (
        <div data-entry-bone="" className="rounded-2xl border border-border bg-card p-card flex items-center" style={{ minHeight: "104px" }} aria-hidden>
          <div className="flex items-center gap-4 w-full">
            <Skeleton className="w-11 h-11 rounded-full shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-40 rounded" />
              <Skeleton className="h-3 w-28 rounded mt-1.5" />
            </div>
          </div>
        </div>
      )}
      {/* The real grid, same tiles, same place, no jump. JOB-061: no longer inert. A tap while the column waits is
          kept and runs when it lands (useQueuedEntryTap); the search box takes typing. */}
      <div data-entry-waiting-grid="">{grid}</div>
      <div className="flex flex-col">
        {Array.from({ length: links }).map((_, i) => (
          <div key={i} data-entry-bone="" className="flex min-h-[44px] items-center" aria-hidden>
            <Skeleton className="h-4 w-44 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

interface EntryChoiceProps {
  form: ReturnType<typeof usePostJobForm>;
}

/** Short relative date phrase for the Repost tile labels. */
function shortRelativeDate(iso: string): string {
  if (!iso) return "";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days <= 0) return wordInLang("pjs.today", "today");
  if (days === 1) return wordInLang("pjs.yesterday", "yesterday");
  if (days < 7) return wordInLang("pjs.daysAgo", `${days}d ago`, { n: days });
  // Long enough ago — show a month + day.
  return formatShortDate(then);
}

/**
 * EntryChoice — Post a Job step 0, "How do you want to start?" (owner 2026-10-21; mock-up
 * helpr-postjob-flow-mockup.png): Start from scratch, Use a template, Offer to a saved Helpr, Get help
 * from AI, each a card with an olive-circle icon. Scratch goes to screen 1; the other three open in
 * place of the cards (usePostJobForm `entryPanel`), and back returns to the cards. A returning
 * poster's kept draft and recent jobs follow as the same card.
 *
 * Purely presentational — all transitions/handlers come from usePostJobForm.
 */
export function EntryChoice({ form }: EntryChoiceProps) {
  // Post a job in Spanish (A3-3): re-renders when the language or its words arrive.
  const { t, lang } = useLanguage();
  /* NO UNPAID JOBS HERE (owner, 2026-09-27): "Finish paying should not even
     be a thing." A job exists for the poster only once it is paid; a checkout
     they back out of returns them to their own local draft (useJobSubmit keeps
     it until /payment-success), never to a server row to pay for. */
  // Q769: the kept draft's last checkout — paid hides "Load Draft", a live
  // session warns that the poster may already have paid.
  const { state: draftCheckout, settled: draftCheckoutSettled, job: checkoutJob } = useDraftCheckout(form.hasDraft);
  // Quick-start templates pre-fill the form in one tap. We show the first
  // four by default and reveal the rest on "Show all" — the full set now
  // lives entirely on this entry step (the in-form template picker was
  // removed), so there's no longer a link that pushed into an empty form.
  // Q2016 Louisiana seasons: the in-season templates (storm prep, crawfish boils, ...) come first, marked
  // "In season". They carry no price (La. R.S. 29:732; src/data/seasonalJobs.ts).
  const inSeason = inSeasonJobs();
  const seasonalIds = new Set(inSeason.map((j) => j.id));
  const allTemplates = [...inSeason, ...sampleJobs];
  const quickTemplates = allTemplates.slice(0, 4);
  const [showAllTemplates, setShowAllTemplates] = useState(false);
  // JOB-061: the category search text, kept from the waiting grid to the ready one.
  const [gridQuery, setGridQuery] = useState("");
  const visibleTemplates = showAllTemplates ? allTemplates : quickTemplates;

  // Last 3 jobs this poster has created — shown as "Repost" tiles so a
  // returning user can spin up a near-duplicate request in one tap. The
  // hook returns `null` while loading and `[]` when the user has never
  // posted, so the row hides itself for first-time posters.
  const recentPosted = useRecentPostedJobs(3);
  const navigate = useNavigate();
  // The entry screen can be reached WITH state already in the URL — most
  // importantly `gift_card` (and its `budget`), because a gift recipient
  // lands here from "Use This Gift" and then picks how to start their post.
  // Rebuilding the query string from scratch silently dropped all of it, so
  // choosing "Repost" spent no gift and charged full price. Preserve what's
  // there and only ADD the new intent.
  const [searchParams, setSearchParams] = useSearchParams();

  // Repost + template lists are collapsed by default so "Start fresh" reads
  // as the primary action — the user opens a section only when they want it.
  /**
   * ONE section open at a time (owner: "I only used a template and the other
   * opened"). Each collapsible card used to own an independent boolean, so
   * opening Templates left Repost — and the AI builder — expanded underneath,
   * and in the two-column grid an open section stretched its neighbour to
   * match. A radio, not three checkboxes: these are alternative ways to start
   * the SAME post, so at most one can be the one you are using.
   */
  // Step 0's chosen way to start lives on the form (usePostJobForm `entryPanel`), so the page's back
  // arrow returns to the four cards. `?start=ai` opens the AI builder there.
  const panel = form.entryPanel;

  // Tap a Repost tile → reuse the existing `?rebook=<id>` deep-link the
  // form already handles, which prefills every field and skips the entry
  // step. Keeps this entry-screen logic thin.
  const handleRepost = (jobId: string) => {
    track("post_job_entry_choice", { choice: "repost_recent" });
    const next = new URLSearchParams(searchParams);
    next.set("rebook", jobId);
    // The rebook prefill supplies its own budget from the previous job, so a
    // `budget` seeded by a gift link would be overwritten a moment later
    // anyway. Drop it rather than leave a stale number racing the prefill.
    next.delete("budget");
    // JOB-089: Back from the form it opens returns here, not to Home.
    navigate(`/post-job?${next.toString()}`, { state: { fromPostEntry: true } });
  };

  const hasRecent = recentPosted && recentPosted.length > 0;
  const postedBefore = usePostedBefore(recentPosted);
  // Same predicate FormStep uses; `null` means the preflight count has not
  // landed yet, which must read as "not at the limit", never as a refusal.
  const atOpenJobLimit = form.openJobCount !== null && form.openJobCount >= 5;

  // ONE PAINT (Q169). Two rows here depend on data — the open-job cap notice
  // and "Repost" — and both sit ABOVE the static cards. Painted as each query
  // landed, measured at 375 on prod, rows arriving late shoved the static cards
  // down (CLS 0.32). The column holds a card-shaped skeleton until both have
  // settled, then renders once in its final order.
  // HOLD UNTIL DATA (owner, 2026-09-30, Q1654 P1): every read that adds,
  // removes or reshapes a card here (the kept draft and its checkout state,
  // the recent jobs, the open-job count, the saved helprs) is PRIMARY, so the
  // skeleton stays until all of them are in and the ARRIVAL_CAP_MS cap (which
  // only bounds secondary data) never paints a half-built column. Each read
  // settles on an error too, so a failure cannot hold the skeleton forever.
  // The saved-helprs card always renders now (owner, 2026-10-01), but the gate
  // still waits on its list so the card never opens onto "Loading…" (a
  // disabled query, no user, counts as settled). Same cache entry the card
  // reads, so no second request.
  const savedHelpers = useSavedHelpersLite();
  const savedHelpersSettled = savedHelpers.fetchStatus === "idle" || savedHelpers.status !== "pending";
  // A failed read keeps the link (the panel says it could not load), so only a real empty list hides it.
  const hasSavedHelpers = savedHelpers.isError || (savedHelpers.data?.length ?? 0) > 0;
  // The gift card banner sits at the very top of the column, so whether it is
  // there is primary data too (owner, 2026-10-01: moved here from /home).
  const giftCards = useSpendableGiftCards();
  const giftCardsSettled = giftCards.settled;
  // Already spending a gift (`?gift_card=` from "Use This Gift"): telling the
  // user a gift is waiting is noise, so the banner stays out of the way.
  const showGiftBanner = !!giftCards.userId && giftCards.ids.length > 0 && !searchParams.has("gift_card");
  const entryReady = useArrivalGate(
    form.draftLoaded && draftCheckoutSettled && recentPosted !== null && form.openJobCount !== null && savedHelpersSettled && giftCardsSettled,
    true,
  );
  // Job history not known yet on this device (postedBefore null): the
  // first-time default of four, never an empty column (see
  // ENTRY_BASE_CARD_COUNT).
  // The question paints with the screen; only the cards wait for their data.
  const startHeader = (
    <div className="mb-3">
      <PostJobStepHeader screen="groups" question={t("postJob.groupsQ")} helper={t("postJob.groupsH")} barAtEveryWidth />
      {/* FTU-0271 / V-117: a newcomer is told what this is, who does the work and how the money works before the grid.
          FTU-0153: a guest hears up front that an account comes before it goes live, and what they typed is kept. */}
      <p className="mt-2 font-sans text-ds-13 text-muted-foreground" data-post-job-how="">
        {t("postJob.howItWorks")}
        {form.isGuest ? ` ${t("postJob.guestNote")}` : ""}
      </p>
    </div>
  );
  // JA-41: a group tap starts the form at that group's kinds (screen 2); a one-category group or a search
  // match is the category and goes on to Details. The 5-open-job cap stops it here (its notice sits above).
  // Audit 11-20 night #18: at the cap a tile tap used to do nothing. It now brings the limit notice back into view
  // (and focus, so a screen reader hears it again) instead of failing silently.
  const showLimitNotice = () => {
    const notice = document.querySelector<HTMLElement>("[data-open-job-limit]");
    notice?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    notice?.focus({ preventScroll: true });
  };
  // FTU-0301: at the cap the other ways to start (template, saved Helpr, AI, repost, the kept draft) bring the notice
  // back too, instead of opening a whole form that stops at the end.
  const capped = (open: () => void) => () => (atOpenJobLimit ? showLimitNotice() : open());
  const liveTap: EntryTapHandlers = {
    setCategory: form.setCategory,
    setTitle: form.setTitle,
    setGroup: (g) => {
      if (atOpenJobLimit) return showLimitNotice();
      if (!g) return;
      form.startFresh({ keepCategory: false });
      form.setFormPage(1);
      form.setCategoryGroup(g);
    },
    onPicked: () => {
      if (atOpenJobLimit) return showLimitNotice();
      form.startFresh({ keepCategory: true });
      form.setFormPage(2);
    },
  };
  const firstTap = useQueuedEntryTap(entryReady, liveTap);
  const tapHandlers = entryReady ? liveTap : firstTap.waiting;
  const groupGrid = (
    <JobCategoryGroups
      category={entryReady ? form.category : firstTap.pressedCategory ?? form.category}
      setCategory={tapHandlers.setCategory}
      setTitle={tapHandlers.setTitle}
      group={null}
      setGroup={tapHandlers.setGroup}
      onPicked={tapHandlers.onPicked}
      query={gridQuery}
      setQuery={setGridQuery}
    />
  );
  if (!entryReady) {
    const draftCard = form.draftLoaded && draftCheckoutSettled && form.hasDraft && draftCheckout !== "paid";
    const count = entryCardCount({
      draftCard,
      repostCard: postedBefore === true,
      isGuest: form.isGuest,
    });
    return (
      <div className={ENTRY_COLUMN}>
        {startHeader}
        <EntryChoiceSkeleton draftCard={draftCard} links={count - (draftCard ? 1 : 0)} grid={groupGrid} />
      </div>
    );
  }

  // The shared first-step card (owner 2026-10-30: Declutter's "What do you want to sell?" uses the same one).
  const draftName = form.draft?.title?.trim() || checkoutJob?.title || t("postJob.draftUnnamed");
  const startCard = (key: string, icon: ReactNode, title: string, line: string, onClick: () => void, extra?: ReactNode) => (
    <ChoiceCard key={key} icon={icon} title={title} line={line} onClick={onClick} extra={extra} />
  );

  // A small link under the grid (JA-41): 44px tall, one line, the way-to-start emoji before it.
  const entryLink = (key: string, Icon: LucideIcon, label: string, onClick: () => void) => (
    <Button
      key={key}
      type="button"
      variant="link"
      size="sm"
      data-entry-link={key}
      onClick={onClick}
      className="w-fit px-0 items-center gap-2 font-sans text-ds-15 font-semibold text-[hsl(var(--bark))] underline-offset-2 hover:underline"
    >
      {/* Owner 2026-11-17: body size (16px, was 13px) with the 44px tap row (size sm, h-11). */}
      <Icon aria-hidden data-entry-glyph="" className="h-5 w-5 shrink-0" />
      {label}
    </Button>
  );

  // A way to start, opened in place of the cards (owner 2026-10-21: "tapping goes straight on"). The
  // page's back arrow returns to the cards (handlePostJobBack).
  if (panel) {
    const head = {
      templates: { q: t("postJob.templatesQ"), h: t("postJob.templatesH") },
      offer: { q: t("postJob.offerQ"), h: t("postJob.offerH") },
      ai: { q: t("postJob.aiQ"), h: t("postJob.aiH") },
      repost: { q: t("postJob.repost"), h: t("postJob.repostH") },
    }[panel];
    return (
      // JOB-085: the same 768px reading column as the screen it opens from (ENTRY_COLUMN), not the full 1,130px.
      <div className="space-y-section lg:max-w-3xl">
        <PostJobStepHeader screen="groups" question={head.q} helper={head.h} barAtEveryWidth />
        {panel === "templates" && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              {visibleTemplates.map((english) => templateInLang(english, lang)).map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => {
                    // A template fills category, title and description (never the price): it lands on Details (4 of 7).
                    form.useTemplate(() => form.applyTemplateFields(sample));
                    form.setFormPage(2);
                  }}
                  aria-label={t("pjm.useTemplate", { title: sample.title })}
                  className="w-full min-w-0 rounded-[20px] border border-border bg-card p-3 text-left transition-transform active:scale-[0.97]"
                >
                  {/* No "typical $45 · ~1 hr": that was a number typed into
                      src/data/sampleJobs.ts, not one measured from jobs (truth
                      rule, #54), so it is not shown. Area 03 L8 (design audit 11-18): the template's CATEGORY line icon,
                      the one the category tiles draw (owner 11-09, F113: line icons on Post a Job, replacing the
                      10-21 emoji); the emoji tiles sat beside line-icon links. Guard: src/test/area03JobsPosterPass2.test.tsx. */}
                  <span data-template-icon="" className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[hsl(var(--bark)/0.12)] text-[hsl(var(--bark))]" aria-hidden>
                    <CategoryIcon category={sample.category} aria-hidden className="h-4 w-4" />
                  </span>
                  <p className="font-sans text-ds-14 font-semibold leading-tight text-foreground">{sample.title}</p>
                  {seasonalIds.has(sample.id) && (
                    <p className="mt-1 font-sans text-ds-12 font-semibold text-[hsl(var(--bark))]">{t("postJob.inSeason")}</p>
                  )}
                </button>
              ))}
            </div>
            {allTemplates.length > quickTemplates.length && (
              <button
                type="button"
                onClick={() => setShowAllTemplates((v) => !v)}
                aria-expanded={showAllTemplates}
                className="min-h-[44px] font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]"
              >
                {showAllTemplates ? t("postJob.showFewer") : t("postJob.showAllTemplates", { count: allTemplates.length })}
              </button>
            )}
          </>
        )}
        {panel === "repost" && !hasRecent && (
          <p className="text-ds-14 text-muted-foreground">{t("postJob.noRecent")}</p>
        )}
        {panel === "repost" && hasRecent && (
          <ul className="space-y-2">
            {recentPosted!.map((job) => (
              <li key={job.id}>
                <ListRow variant="flush"
                  onClick={() => handleRepost(job.id)}
                  aria-label={`Repost ${job.title}`}
                  className="min-h-11 flex w-full items-center gap-3 rounded-[20px] border border-border bg-card p-3 text-left transition-transform active:scale-[0.98]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--bark)/0.12)] text-[hsl(var(--bark))]">
                    <CategoryIcon category={job.category} aria-hidden className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-sans text-ds-14 font-semibold leading-tight text-foreground">{job.title}</span>
                    <span className="mt-0.5 block font-sans text-ds-12 tabular-nums text-muted-foreground">
                      {shortRelativeDate(job.created_at)} · <span className="font-semibold text-[hsl(var(--accent-ink))]">${formatPriceExact(job.budget)}</span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </ListRow>
              </li>
            ))}
          </ul>
        )}
        {panel === "offer" && <OfferToSavedHelpr open headless onOpenChange={(next) => form.setEntryPanel(next ? "offer" : null)} />}
        {panel === "ai" && (
          <AiJobBuilder
            open
            headless
            onOpenChange={(next) => form.setEntryPanel(next ? "ai" : null)}
            onBlankForm={() => form.setEntryPanel(null)}
            locationContext=""
            onGenerated={(job, photo) => {
              form.applyAiJob(job);
              // FTU-0315: the photo used for the AI call is the job's first photo too; no picking it twice. Through the
              // picker's own compressImage (which strips EXIF: GPS, device), so it is cleaned like any picked photo.
              if (photo) {
                compressImage(photo, 1920, 0.8)
                  .then((clean) => form.addPrefillImages([clean]))
                  .catch((err: unknown) => {
                    // Not added: the poster can still pick it on Details. Never an uncleaned upload.
                    report(err, { severity: "warning", tags: { source: "EntryChoice.aiPhoto" } });
                  });
              }
              form.setEntryPanel(null);
              form.setStep("form");
              // The AI fills the details: it lands on Details (4 of 7).
              form.setFormPage(2);
            }}
          />
        )}
      </div>
    );
  }

  return (
    // Step 0 (owner 2026-10-21, mock-up helpr-postjob-flow-mockup.png): "How do you want to start?",
    // four cards, sentence case, an olive-circle icon each. A returning poster's kept draft and recent
    // jobs follow as the same card (counted by the skeleton above, so the column lands once).
    <div className={ENTRY_COLUMN}>
      {startHeader}
      <LinkProblemNote form={form} />
      {/* FTU-0141: back from a verified sign-up in a browser that doesn't have the guest's post. */}
      {form.resumeMissing && (
        <p className="font-sans text-ds-13 text-foreground" role="status" data-testid="post-resume-not-here">{t("postJob.resumeNotHere")}</p>
      )}
      {/* Q2003 (owner 2026-11-03): one notice at a time. At the 5-open-job cap the gift hint waits (nothing can be
          posted, so "ready to spend on your next job" is not true yet); it comes back once a job closes. */}
      {showGiftBanner && !atOpenJobLimit && giftCards.userId && (
        <GiftCardTeaser
          userId={giftCards.userId}
          ids={giftCards.ids}
          // JOB-090 (audit 12-03): one claimed gift goes straight onto this post, the same URL "Use This Gift" builds.
          useHereId={giftCards.cards.length === 1 && giftCards.cards[0].claimed ? giftCards.cards[0].id : null}
          onUseHere={(id) => {
            const next = new URLSearchParams(searchParams);
            next.set("gift_card", id);
            const gift = giftCards.cards.find((c) => c.id === id);
            if (gift && !next.has("budget")) next.set("budget", String(gift.amountCents / 100));
            setSearchParams(next, { replace: true });
          }}
        />
      )}

      {/* AT THE DOOR, not at the end of the wizard: the 5-open-job cap, before any work is done. */}
      {atOpenJobLimit && <OpenJobLimitNotice count={form.openJobCount ?? 5} />}


      {/* 5 — LOAD DRAFT: only when a saved draft exists, and never for a draft whose job is already paid;
          Q769 warns while its checkout is live. Above the grid: picking up where you left off saves the most. */}
      {form.hasDraft && draftCheckout !== "paid" && (
        startCard(
          "draft",
          <FileText className="h-5 w-5" />,
          // FTU-1707: a draft that went to the payment page is named, with whether money moved; a bank payment on its
          // way is not payable again. "You weren't charged" is said only once Stripe's page is known to be closed.
          draftCheckout === "bank"
            ? t("postJob.draftBankTitle", { job: draftName })
            : form.checkoutCancelled || draftCheckout === "open"
            ? t("postJob.draftUnpaidTitle", { job: draftName })
            : t("postJob.draftTitle"),
          draftCheckout === "bank"
            ? t("postJob.draftBankBody")
            // JOB-049: back from Stripe's page without paying, the page is closed (expire_checkout): say so plainly.
            : form.checkoutCancelled
            ? t("postJob.draftLeftCheckout")
            : draftCheckout === "open"
            ? t("postJob.draftOpenCheckout")
            // Audit 11-21 (P25): a guest cannot add a video, so their draft line asks only for the photos again.
            : draftCardLine(form.draft, draftHadMedia(form.draft) ? t(form.isGuest ? "postJob.draftBodyGuest" : "postJob.draftBody") : t("postJob.draftBodyPlain")),
          capped(() => {
            if (draftCheckout === "bank") return navigate("/posts");
            if (form.checkoutCancelled || draftCheckout === "open") return form.openUnpaidPost(checkoutJob?.id ?? null);
            // F25: a draft with its category picked opens at Details, as a template does.
            if (form.loadDraftAndContinue()) form.setFormPage(2);
          }),
        )
      )}
      {/* FTU-1707: the payment went through after all: say it is posted and where, with nothing to pay. */}
      {draftCheckout === "paid" && checkoutJob?.posted && startCard(
        "draft-posted",
        <FileText className="h-5 w-5" />,
        t("postJob.draftPostedTitle", { job: checkoutJob.title }),
        t("postJob.draftPostedBody"),
        () => navigate(`/posts?job=${encodeURIComponent(checkoutJob.id)}`),
      )}
      {/* JOB-083: a draft the poster doesn't want can be thrown away (else it stays 7 days and the server sends
          "Finish your job post?" about it). Outside the card: the card is itself a button. */}
      {form.hasDraft && draftCheckout !== "paid" && draftCheckout !== "bank" && (
        <Button
          type="button"
          variant="link"
          size="sm"
          data-testid="discard-draft"
          className="-mt-1 w-fit px-0 font-sans text-ds-13 text-muted-foreground underline-offset-2"
          onClick={() => form.discardDraft({ done: t("postJob.draftDiscarded"), undo: t("postJob.draftUndo") })}
        >
          {t("postJob.draftDiscard")}
        </Button>
      )}

      {/* 1 — START FRESH (the group grid; a tap starts the form) */}
      {/* JA-41 (owner pick 2026-11-01): the group grid is the first screen. */}
      {groupGrid}

      {/* The other ways to start, as small links (owner pick: "small links on that screen"). Each opens in place of
          the grid; the page's back arrow returns here (handlePostJobBack). */}
      <nav aria-label={t("postJob.otherWays")} className="flex flex-col" data-testid="entry-start-links">
        {/* V-119 (visual audit 12-03): the easiest way in for someone unsure of the category, "Describe it in your own
            words", came last of the links; it leads them now. */}
        {/* 4 — AI JOB BUILDER */}
        {/* Owner 11-20: a guest starting a post has no saved Helprs and no AI builder (both read the account). */}
        {!form.isGuest && entryLink("ai", START_ICON.ai, t("postJob.describeAi"), capped(() => form.setEntryPanel("ai")))}
        {/* 2 — USE A TEMPLATE */}
        {entryLink("templates", START_ICON.templates, t("postJob.useTemplate"), capped(() => {
          track("post_job_entry_choice", { choice: "use_template_open" });
          form.setEntryPanel("templates");
        }))}
        {/* 3 — OFFER TO A SAVED HELPR */}
        {/* FTU-1721 (audit 12-16): with no saved Helprs the link led to an empty list, a dead end for a first-time
            poster. It shows once there is someone to offer to (the same read OfferToSavedHelpr paints from). */}
        {!form.isGuest && hasSavedHelpers && entryLink("offer", START_ICON.offer, t("postJob.hireSaved"), capped(() => form.setEntryPanel("offer")))}
        {/* 6 — REPOST A RECENT TASK */}
        {hasRecent && entryLink("repost", START_ICON.repost, t("postJob.repost"), capped(() => {
          track("post_job_entry_choice", { choice: "repost_open" });
          form.setEntryPanel("repost");
        }))}
      </nav>
    </div>
  );
}
