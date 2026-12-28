import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, MapPin, Search, Send, Star, X } from "lucide-react";
import { SearchIconButton } from "@/components/ui/SearchIconButton";
import AppPage from "@/components/AppPage";
import TellUsNeed from "@/components/jobs/TellUsNeed";
import { usePageMeta } from "@/hooks/usePageMeta";
import UserAvatar from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { ID_VERIFIED_DESCRIPTION, ID_VERIFIED_LABEL, ID_VERIFIED_PILL_STYLE, IdVerifiedShield } from "@/components/profile/IdVerifiedPill";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { ErrorState } from "@/components/ui/ErrorState";
import { ResultsAnnouncer } from "@/components/ui/ResultsAnnouncer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { useAgeGate } from "@/hooks/useAgeGate";
import { JOB_CATEGORY_VALUES, skillChipLabel, skillWords } from "@/lib/jobCategories";
import { directoryCardFacts, directoryProfilePath, namedHelprs, type DirectoryHelpr, type DirectoryStats } from "./findHelprsModel";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { offerJobLabel } from "@/lib/offerJobLabel";
import { useLanguage } from "@/lib/i18n/language";
import { useCurrentUser } from "@/hooks/useCurrentUser";

/**
 * /helprs — "Find a Helpr" (Q2437, owner-approved 2026-10-27).
 *
 * A poster browses Helprs by skill and town and offers a job to one through
 * the existing direct-offer flow (/post-job?offerTo=<id>), at THE POSTER'S
 * price (owner: "the whole point is for the poster to say their price, not for
 * a Helpr to set their rate"). So this page shows no rate of any kind.
 *
 * Who is listed is the server's decision (public.find_helprs: guests may look (F071),
 * members who show skills, first name + last initial, never blocked, banned,
 * under-18 or test accounts). Ratings and jobs done come from the same
 * get_public_profile_stats the profile page reads, so the two never disagree.
 */
const SKILL_VALUES = JOB_CATEGORY_VALUES.filter((v) => v !== "other");
const SKILL_CHIPS = SKILL_VALUES.map((v) => skillChipLabel(v));
/** Walk 12-1 #163: a chip's words in the reader's language. The URL keeps the saved English label (?skill=Cleaning). */
const chipText = (label: string) => {
  const v = SKILL_VALUES.find((c) => skillChipLabel(c) === label);
  return v ? w(`jc.${v}`, skillWords(label)) : label;
};
/** Audit 11-21 (S33): at 1440 all 25 skill chips wrapped to three rows. Desktop shows these first, then "More skills". */
const SKILL_CHIPS_FIRST = 9;
/** Audit 11-21 (S33): 30 cards (about 3600px) with no "more"; the list shows this many, then "Show more Helprs". */
const HELPRS_PAGE = 12;
/** FTU-0229: the most find_helprs sends back in one read. */
const HELPRS_MAX = 30;

async function fetchDirectory(skill: string, town: string): Promise<{ helprs: DirectoryHelpr[]; stats: Map<string, DirectoryStats>; notReady?: boolean; full?: boolean }> {
  const res = await supabase.rpc("find_helprs", { p_skill: skill || undefined, p_town: town || undefined, p_limit: HELPRS_MAX });
  // A build ahead of its migration (PGRST202 until db-deploy runs) says so, not "something went wrong".
  if (isMissingRpcNamed(res.error, "find_helprs")) return { helprs: [], stats: new Map(), notReady: true };
  const helprs = namedHelprs((unwrap(res) ?? []) as DirectoryHelpr[]);
  const stats = new Map<string, DirectoryStats>();
  if (helprs.length > 0) {
    const rows = (unwrap(await supabase.rpc("get_public_profile_stats", { p_user_ids: helprs.map((h) => h.user_id) })) ?? []) as DirectoryStats[];
    for (const r of rows) stats.set(r.user_id, r);
  }
  // A full read is told from what the server sent: leaving out a nameless row must not turn "30+" into "29".
  return { helprs, stats, full: (res.data ?? []).length >= HELPRS_MAX };
}

/** V-166: "12 Helprs", "1 Helpr in Abbeville"; a full read (HELPRS_MAX) reads "30+". */
function helprsCountLine(n: number, town: string): string {
  const shown = n >= HELPRS_MAX ? `${HELPRS_MAX}+` : String(n);
  const vars = { n: shown, town };
  // wordInLang hands an English reader the English as given, so the numbers go in here for both languages.
  const line = town
    ? n === 1 ? w("pub.helprs.countOneIn", "1 Helpr in {town}", vars) : w("pub.helprs.countIn", "{n} Helprs in {town}", vars)
    : n === 1 ? w("pub.helprs.countOne", "1 Helpr", vars) : w("pub.helprs.count", "{n} Helprs", vars);
  return line.replace("{n}", shown).replace("{town}", town);
}

/** GRO-14: the count, "more" only when some are listed above it, and " in Lafayette" only when a town was typed. */
const appliedVars = (n: number, town: string, someListed: boolean) => ({
  n,
  who: someListed ? w("pub.helprs.appliedMore", "more neighbors") : w("pub.helprs.appliedWho", "neighbors"),
  where: town ? w("pub.helprs.appliedIn", " in {town}", { town }) : "",
});

export default function FindHelprs() {
  // The tab reads "Find a Helpr — Helpr": AppPage names it (F137, owner UI audit 11-09); a bare title here ran after
  // AppPage's and dropped the "— Helpr". Guard: src/test/pageTitlesEndInHelpr.test.ts.
  const navigate = useNavigate();
  // Audit 11-21 (P14): the page had no description or canonical of its own (it kept the home page's).
  usePageMeta({
    title: "Find a Helpr — Helpr",
    description: "Find a Louisiana Helpr by skill and town, see their reviews, and offer them a job at your price.",
    canonical: "https://www.louisianahelpr.com/helprs",
  });
  useLanguage(); // design audit areas 11-18 #1: re-render when the Spanish words arrive
  // FTU-0221 (fix queue 1203): find_helprs lists only members with skills; a signed-in member with none is told so.
  const { profile: me } = useCurrentUser();
  const meNoSkills = !!me && !(me.skills ?? "").trim();
  const [params, setParams] = useSearchParams();
  const skill = params.get("skill") ?? "";
  const town = params.get("town") ?? "";
  const [townDraft, setTownDraft] = useState(town);
  const [allSkills, setAllSkills] = useState(false);
  // Exec review 12-07 E8: the cards whose "+N more" skills are open.
  const [openSkills, setOpenSkills] = useState<ReadonlySet<string>>(() => new Set());
  const toggleSkills = (id: string) => setOpenSkills((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const [shownHelprs, setShownHelprs] = useState(HELPRS_PAGE);
  useEffect(() => setShownHelprs(HELPRS_PAGE), [skill, town]);
  useEffect(() => setTownDraft(town), [town]);
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();

  const q = useQuery({
    queryKey: ["find-helprs", skill, town],
    queryFn: () => fetchDirectory(skill, town),
    staleTime: 60_000,
  });
  const category = SKILL_VALUES.find((v) => skillChipLabel(v) === skill);
  const applied = useQuery({
    queryKey: ["helprs-applied", category ?? "", town],
    enabled: q.isSuccess,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await supabase.rpc("helprs_applied_count", { p_category: category, p_town: town || undefined });
      // An extra line: before its migration, or on a failed read, the page simply does not say it.
      return res.error || typeof res.data !== "number" ? 0 : res.data;
    },
  });
  // Q571: offline with nothing loaded is "You're offline", never "No Helprs match".
  const phase = useFeedPhase({ status: q.status, fetchStatus: q.fetchStatus });

  const setParam = (key: "skill" | "town", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const submitTown = (e: FormEvent) => {
    e.preventDefault();
    setParam("town", townDraft.trim().slice(0, 60));
  };
  // Owner 11-21 (pop-up, "just the icon"): the town search starts as the shared magnifier on the title row; a tap opens
  // the form where it sat, its field focused. Escape or its X clears the town and folds it back; a town in the address
  // (?town=) or words in the field keep it open. Guard: src/test/searchIsAnIconEverywhere1121.test.tsx.
  const [townOpen, setTownOpen] = useState(false);
  const townShown = townOpen || !!town || !!townDraft;
  const townInputRef = useRef<HTMLInputElement>(null);
  const townIconRef = useRef<HTMLButtonElement>(null);
  const townFocus = useRef<"field" | "icon" | null>(null);
  useEffect(() => {
    const target = townFocus.current;
    townFocus.current = null;
    if (target === "field") townInputRef.current?.focus({ preventScroll: true });
    else if (target === "icon") townIconRef.current?.focus({ preventScroll: true });
  }, [townShown]);
  const closeTown = () => {
    setTownDraft("");
    if (town) setParam("town", "");
    townFocus.current = "icon";
    setTownOpen(false);
  };
  const townLabel = w("pub.helprs.town", "Town or parish");

  return (
    // L005 (landing audit 11-09): a cold-opened link had no in-app entry behind it, so back went to about:blank.
    // Audit 11-21 (P23): mid-scroll the page collapsed to the title-only compact bar with no back arrow. The title row
    // (back + title) stays pinned instead, as on the Declutter item page (AppPage stickyHeader).
    <AppPage title={w("pub.helprs.title", "Find a Helpr")} stickyHeader topLevelForGuests onBack={() => (hasInAppHistory() ? navigate(-1) : navigate("/", { replace: true }))}
      titleActions={townShown ? undefined : <SearchIconButton ref={townIconRef} label={w("pub.helprs.byTown", "Find a Helpr by town")} data-helprs-search-icon="" onClick={() => { townFocus.current = "field"; setTownOpen(true); }} />}>
      <div className="space-y-4 pb-6" data-testid="find-helprs">
        <p className="text-ds-14 text-muted-foreground">
          {w("pub.helprs.intro", "Pick a skill, add your town, then offer someone your job at your price. If they pass, it opens to everyone.")}
        </p>
        {/* V-161 (first-time audit 12-03): the page said "at your price" but never what it costs to use. Words from the
            Fees page and the town pages (members see no fee rate for jobs: membersSeeNoFeeWords). */}
        <p className="text-ds-13 text-muted-foreground" data-helprs-cost="">
          {w("pub.helprs.cost", "Looking is free. You set the price, see the full total before you pay, and your payment is held safely until the work is done.")}{" "}
          <Link to="/fees" className="link-standard font-semibold" data-helprs-fees-link="">{w("pub.helprs.feesLink", "See fees")}</Link>
        </p>

        {townShown && <form onSubmit={submitTown} className="flex max-w-xl items-end gap-2" role="search" aria-label={w("pub.helprs.byTown", "Find a Helpr by town")} data-search-open=""
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !townDraft && !town) setTownOpen(false); }}>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="helpr-town">{townLabel}</Label>
            <Input ref={townInputRef} id="helpr-town" type="search" enterKeyHint="search" value={townDraft} maxLength={60} onChange={(e) => setTownDraft(e.target.value)} placeholder={w("pub.helprs.townPlaceholder", "e.g. Lafayette")} autoComplete="address-level2"
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); closeTown(); } }} />
          </div>
          {/* Design audit 11-17 #31: md (48px), the input's own height; the default 56px stood taller than the field. */}
          <Button type="submit" variant="outline" size="md">
            <Search className="h-4 w-4" aria-hidden />
            Search
          </Button>
          {/* md (48px) like the field and Search beside it, square (size icon is 56px: it stood 8px taller, its centre 4px off the
              field's; the press spec measures the centre). */}
          <Button type="button" variant="ghost" size="md" aria-label={w("pub.helprs.closeSearch", "Close search")} onClick={closeTown} className="ctl-exit w-12 shrink-0 px-0 text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </form>}

        <div className="space-y-1.5">
          <p id="helpr-skill-label" className="text-ds-13 font-semibold text-foreground">{w("pub.helprs.skill", "What do you need help with?")}</p>
          {/* Phone: one sideways row (as before). Desktop: the first chips and "More skills" (the picked one always shows).
              V-170: on a phone the row fades out at the right edge, so a cut-off chip reads as "scroll for more", not broken. */}
          <div role="radiogroup" aria-labelledby="helpr-skill-label" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_85%,transparent)] lg:[mask-image:none] lg:flex-wrap lg:overflow-visible" data-helpr-skills="">
            {["", ...SKILL_CHIPS].map((label, i) => {
              const on = (label || "") === skill;
              const folded = !allSkills && i > SKILL_CHIPS_FIRST && !on;
              return (
                <ChoicePill key={label || "any"} selected={on} onClick={() => setParam("skill", label)} className={`shrink-0 whitespace-nowrap${folded ? " lg:hidden" : ""}`} data-skill-folded={folded ? "" : undefined}>
                  {label ? chipText(label) : w("pub.helprs.anySkill", "Any skill")}
                </ChoicePill>
              );
            })}
            {/* V-169: "More skills" is the row's last chip, the same shape and edge as the chips beside it (it sat alone,
                indented, as plain text). The shared Button (size sm = the chips' 44px), flat ghost, with ChoicePill's edge. */}
            <Button type="button" variant="ghost" size="sm" className="hidden lg:inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-foreground/70 bg-card px-4 font-sans text-ds-13 font-semibold text-foreground" onClick={() => setAllSkills((v) => !v)} aria-expanded={allSkills} data-more-skills="">
              {allSkills ? w("pub.helprs.fewerSkills", "Fewer skills") : w("pub.helprs.moreSkills", "More skills")}
              <ChevronDown className={`h-4 w-4${allSkills ? " rotate-180" : ""}`} aria-hidden />
            </Button>
          </div>
        </div>

        {/* A plain line, not card bones: until the list arrives nobody knows how
            many cards it holds, so bones would promise a size and shape the list
            may not have (loadingStateShape). */}
        {q.isLoading && (
          <p role="status" className="text-ds-14 text-muted-foreground" data-testid="find-helprs-loading">{w("pub.helprs.loading", "Finding Helprs…")}</p>
        )}
        {/* A refusal the server words (signed out, restricted, unconfirmed email, too long) says so; anything else is the retry card. */}
        {q.isError && (rpcErrorMessage("find_helprs", q.error) ? (
          <p role="alert" className="text-ds-14 text-[hsl(var(--destructive-ink))]" data-testid="find-helprs-refused">
            {rpcErrorMessage("find_helprs", q.error)}
          </p>
        ) : (
          // Audit 11-21 (P16): it said the generic "We couldn't load this."; it names what did not load, as /browse does.
          <ErrorState variant="inline" title={w("pub.helprs.loadFailed", "We couldn't load Helprs.")} body={w("pub.retryBody", "Try again. If it sticks, our end is having a hiccup, not yours.")} retryLabel={w("core.tryAgain", "Try again")} onRetry={() => { void q.refetch(); }} />
        ))}
        {q.data?.notReady && (
          <p className="text-ds-14 text-muted-foreground" data-testid="find-helprs-not-ready">
            {w("pub.helprs.notReady", "Find a Helpr is still being switched on. Try again in a few minutes.")}
          </p>
        )}
        {phase === "offline-empty" && (
          <OfflineEmptyState body={w("pub.helprs.offline", "Helprs near you show up here once you’re back online.")} onRetry={() => { void q.refetch(); }} />
        )}
        {phase === "ready" && q.data && !q.data.notReady && q.data.helprs.length === 0 && (
          <EmptyState
            icon={Search}
            title={w("pub.helprs.noneTitle", "No Helprs match yet")}
            body={w("pub.helprs.noneBody", "Try another skill or a nearby town. You can also post the job to everyone.")}
            action={<Button asChild variant="outline"><Link to="/post-job">{w("pub.postJob", "Post a job")}</Link></Button>}
          />
        )}
        <ResultsAnnouncer text={!q.data || q.data.notReady ? null
          : q.data.helprs.length === 0 ? w("pub.helprs.noneTitle", "No Helprs match yet")
          : [skill ? chipText(skill) : "", helprsCountLine(q.data.full ? HELPRS_MAX : q.data.helprs.length, town), shownHelprs > HELPRS_PAGE ? w("said.nShown", "Showing {n}", { n: Math.min(shownHelprs, q.data.helprs.length) }) : ""].filter(Boolean).join(". ")} />
        {/* V-166: how many Helprs the list holds, and in which town when one is picked. */}
        {q.data && q.data.helprs.length > 0 && (
          <p className="text-ds-13 text-muted-foreground" data-helprs-count="">
            {helprsCountLine(q.data.full ? HELPRS_MAX : q.data.helprs.length, town)}
          </p>
        )}
        {/* V-167 (visual audit 12-3): nothing said who checked the ID or what was checked. The pill's own one claim. */}
        {q.data && q.data.helprs.slice(0, shownHelprs).some((h) => h.is_id_verified) && (
          <p className="flex items-center gap-1.5 text-ds-13 text-muted-foreground" data-helprs-id-key="">
            <IdVerifiedShield className="h-3.5 w-3.5 shrink-0" />
            <span><span className="font-semibold text-foreground">{w("yp.badge.id", ID_VERIFIED_LABEL)}:</span> {w("yp.badge.idWhat", ID_VERIFIED_DESCRIPTION).split(". ")[0].replace(/\.$/, "")}.</span>
          </p>
        )}
        {q.data && q.data.helprs.length > 0 && (
          <ul className="grid gap-3 lg:grid-cols-2" data-testid="find-helprs-list">
            {q.data.helprs.slice(0, shownHelprs).map((h, i) => {
              const f = directoryCardFacts(h, q.data.stats.get(h.user_id));
              const skillsOpen = openSkills.has(h.user_id);
              return (
                <li key={h.user_id} className="rounded-2xl border border-border/60 bg-card p-4 shadow-[var(--card-shadow)]" data-testid="find-helprs-card">
                  <div className="flex items-start gap-3">
                    {/* SPQ-18: the name beside it is the same link, so the photo is for the eye and the finger only (its
                        initials were read as a name that did not match, and it was a second stop per card). */}
                    <Link to={directoryProfilePath(h, memberProfilePath)} className="shrink-0" aria-hidden tabIndex={-1} data-helpr-photo-link="">
                      <UserAvatar userId={h.user_id} src={h.avatar_url} name={f.name} pixelSize={56} eager={i < HELPRS_PAGE} aria-hidden className="h-14 w-14" />
                    </Link>
                    <div className="min-w-0 flex-1">
                      {/* Polish 12-02 #188: the name is the profile link; tap-44 gives it a 44px hit area (it was about
                          24px) without growing the card row the way min-h-11 would. */}
                      <Link to={directoryProfilePath(h, memberProfilePath)} className="tap-44 inline-flex flex-wrap items-center gap-1.5 font-sans text-ds-18 font-bold text-foreground link-standard">
                        {f.name}
                        {h.is_id_verified && (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-ds-11 font-semibold" style={ID_VERIFIED_PILL_STYLE}>
                            <IdVerifiedShield className="h-3 w-3" />{w("yp.badge.id", ID_VERIFIED_LABEL)}
                          </span>
                        )}
                      </Link>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ds-13 text-muted-foreground">
                        {f.place && (
                          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{f.place}</span>
                        )}
                        {/* Design audit 11-17 #31: "☆ New" with an empty star read like a zero rating; New is a chip. */}
                        {f.rating === "New" ? (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-ds-12 font-semibold text-foreground" data-helpr-new="">{w("pub.helprs.noReviews", "No reviews yet")}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Star className="h-3.5 w-3.5" aria-hidden />
                            {f.rating}
                          </span>
                        )}
                        {f.jobsDone && <span>{f.jobsDone}</span>}
                      </p>
                      {/* V-165: nothing said the photo and name open the profile; a plain link says it and where. */}
                      <Link to={directoryProfilePath(h, memberProfilePath)} className="tap-44 mt-1 inline-block text-ds-13 font-semibold text-foreground underline underline-offset-2" data-helpr-profile-link="">
                        {w("pub.helprs.seeProfile", "See profile and reviews")}
                      </Link>
                      {f.skills.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={w("pub.helprs.skills", "Skills")}>
                          {(skillsOpen ? f.allSkills : f.skills).map((s) => (
                            <li key={s} className="rounded-full border border-foreground/30 px-2.5 py-0.5 text-ds-13 text-foreground">{chipText(s) === s ? skillWords(s) : chipText(s)}</li>
                          ))}
                          {/* Exec review 12-07 E8: "+8 more" was plain text with nothing to tap; it opens the rest. */}
                          {f.moreSkills > 0 && (
                            <li>
                              <InlineTextButton className="tap-44 rounded-full border border-foreground/30 px-2.5 py-0.5 text-ds-13 font-semibold text-foreground underline decoration-current underline-offset-2"
                                aria-expanded={skillsOpen} onClick={() => toggleSkills(h.user_id)} data-helpr-more-skills="">
                                {skillsOpen ? w("pub.helprs.fewerCardSkills", "Fewer") : w("pub.helprs.moreCardSkills", "+{n} more", { n: f.moreSkills }).replace("{n}", String(f.moreSkills))}
                              </InlineTextButton>
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  </div>
                  {/* Audit 11-21 (S33): two buttons a card (60 on the page). The photo and the name already open the
                      profile, so the card keeps its one action. */}
                  <div className="mt-3 flex gap-2">
                    {/* V-164 (visual audit 12-3): twelve full-width filled buttons read as stripes and hid the people;
                        an outline button lets the photo and name lead the card. */}
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 lg:flex-none"
                      onClick={ageGate("post", () => navigate(`/post-job?offerTo=${h.user_id}`))}
                      {...ageGatedProps("post")}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden />
                      {/* JOB-182 (Q22): the one name for this action, with the Helpr's first name. */}
                      {offerJobLabel(f.name)}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {/* FTU-0229: the server sends at most HELPRS_MAX; once all of those show, say so instead of just stopping. */}
        {q.data && q.data.full && shownHelprs >= q.data.helprs.length && (
          <p className="text-center text-ds-14 text-muted-foreground" data-helprs-capped="">
            {w("pub.helprs.capped", "Showing 30. Add your town or a skill to narrow it down.")}
          </p>
        )}
        {q.data && q.data.helprs.length > shownHelprs && (
          <div className="flex justify-center">
            <Button type="button" variant="outline" onClick={() => setShownHelprs((n) => n + HELPRS_PAGE)} data-more-helprs="">
              {w("pub.helprs.showMore", "Show more Helprs")}
            </Button>
          </div>
        )}
        {/* GRO-14: people who applied for this work but never asked to be listed are counted, never named. */}
        {phase === "ready" && q.data && !q.data.notReady && !!applied.data && (
          <p className="text-center text-ds-14 text-foreground" data-helprs-applied="">
            {category ? w("pub.helprs.applied", "{n} {who}{where} have applied for this kind of work. Post the job and they can apply.", appliedVars(applied.data, town, q.data.helprs.length > 0))
              : w("pub.helprs.appliedAny", "{n} {who}{where} have applied for jobs. Post yours and they can apply.", appliedVars(applied.data, town, q.data.helprs.length > 0))}
          </p>
        )}
        {phase === "ready" && q.data && <TellUsNeed key={town} town={town} />}
        {meNoSkills && (
          <p className="text-center text-ds-13 text-muted-foreground" data-helprs-join="">
            {w("pub.helprs.joinLead", "Want to show up here?")}{" "}
            <Link to="/profile?tab=profile&focus=skills" className="font-semibold text-foreground underline underline-offset-2">{w("pub.helprs.joinLink", "Add your skills")}</Link>
          </p>
        )}
      </div>
    </AppPage>
  );
}
