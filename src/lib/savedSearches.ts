import { wordInLang } from "@/lib/i18n/inLang";
/**
 * Saved searches for every section (Q2275, board 91). One table,
 * public.saved_searches (migration 20261021042132): a `section`, the filters
 * (query, category, min/max_budget in whole dollars, radius_miles), the row's
 * own on/off (`notify_enabled`, in the app), the email channel
 * (`notify_email`, at most once a day and only when something new matched) and
 * `last_seen_at`, from which saved_search_new_counts() counts "N new".
 *
 * Text messages are not a channel: there is no text-alert sender yet (board
 * 88), so nothing here offers one (truth rule).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { mutationErrorMessage, unwrapMutation } from "@/lib/mutationResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { offerPushAfterAction } from "@/hooks/useNotificationPermissionPrompt";
// JOB_CATEGORY_LABELS straight from its source (activityConstants re-exports it as categoryLabels): importing
// activityConstants from a src/lib module pulled that 16.7 KB module into app-shared, on every page's boot path
// (/login 284 -> 286 KB gz, over the Q178 budget; TRAIN A, 2026-10-21).
import { JOB_CATEGORY_LABELS } from "@/lib/jobCategories";
import { categoryFilterLabel, isJobCategoryGroupId } from "@/lib/jobCategoryGroups";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import { splitFreeWords } from "@/lib/declutter/freeWords";

/** The sections a member can save a search in today (Shops and Homes open later). */
export type SavedSearchSection = "jobs" | "declutter";

export const SECTION_LABEL: Record<SavedSearchSection, string> = { jobs: "Jobs", declutter: "Declutter" };

export interface SavedSearch {
  id: string;
  name: string;
  section: string;
  query: string | null;
  category: string | null;
  min_budget: number | null;
  max_budget: number | null;
  radius_miles: number | null;
  parish: string | null;
  location_keyword: string | null;
  notify_enabled: boolean;
  notify_email: boolean;
  last_seen_at: string | null;
  created_at: string;
  /** BUY-13 (20261031222115): Declutter Browse's other filters. Absent on a row read before they were deployed. */
  free_only?: boolean;
  porch_only?: boolean;
  drops_only?: boolean;
  conditions?: number[];
  /** DEC-009 (20261204085617): Open to trades and the "How you get it" ways besides porch. Absent before deploy. */
  trades_only?: boolean;
  ways?: string[];
  /** DEC-010: where the radius measures from (BUY-49, 20261031023451). Absent on a row read without them. */
  origin_lat?: number | null;
  origin_lng?: number | null;
}

/** DEC-009: Browse's "How you get it" ways besides porch (browseFilters OTHER_WAYS; the saved_searches CHECK). */
const SAVED_WAYS = ["meetup", "seller_delivery", "delivery"] as const;
type SavedWay = (typeof SAVED_WAYS)[number];

/** BUY-13: the Declutter filters beyond words, category, price and distance. All off = none. */
export interface DeclutterExtras {
  freeOnly: boolean;
  porchOnly: boolean;
  dropsOnly: boolean;
  /** Condition stars, 1 to 5; empty = any. */
  conditions: number[];
  /** DEC-009: only listings Open to trades. Absent = off. */
  tradesOnly?: boolean;
  /** DEC-009: the ways besides porch picked under "How you get it". Absent = none. */
  ways?: readonly string[];
}

const NO_EXTRAS: DeclutterExtras = { freeOnly: false, porchOnly: false, dropsOnly: false, conditions: [], tradesOnly: false, ways: [] };

const sortedWays = (w: readonly string[] | null | undefined): SavedWay[] => SAVED_WAYS.filter((x) => (w ?? []).includes(x));

const sortedStars = (c: readonly number[] | null | undefined) => [...new Set(c ?? [])].filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort((a, b) => a - b);

/** A row's extras (a row from before 20261031222115 has none). */
function rowExtras(s: Pick<SavedSearch, "free_only" | "porch_only" | "drops_only" | "conditions" | "trades_only" | "ways">): Required<DeclutterExtras> {
  return { freeOnly: !!s.free_only, porchOnly: !!s.porch_only, dropsOnly: !!s.drops_only, conditions: sortedStars(s.conditions), tradesOnly: !!s.trades_only, ways: sortedWays(s.ways) };
}

export function hasExtras(e: DeclutterExtras | null | undefined): boolean {
  return !!e && (e.freeOnly || e.porchOnly || e.dropsOnly || e.conditions.length > 0 || !!e.tradesOnly || (e.ways?.length ?? 0) > 0);
}

/** What a "Save this search" sheet is asked to save. */
export interface SearchDraft {
  section: SavedSearchSection;
  query: string;
  category: string | null;
  minDollars: number | null;
  maxDollars: number | null;
  radiusMiles: number | null;
  /** Where the radius measures from (BUY-49): Browse's own device or ZIP position. */
  origin?: { lat: number; lng: number } | null;
  /** BUY-13: Declutter only. Absent = none. */
  extras?: DeclutterExtras | null;
}

const COLUMNS =
  "id,name,section,query,category,min_budget,max_budget,radius_miles,parish,location_keyword,notify_enabled,notify_email,last_seen_at,created_at";
/** BUY-13's columns (20261031222115). */
const EXTRA_COLUMNS = ",free_only,porch_only,drops_only,conditions";
/** DEC-009's columns (20261204085617) and the origin (20261031023451) for DEC-010's `near=`. */
const NEWER_COLUMNS = ",trades_only,ways,origin_lat,origin_lng";

function categoryWord(section: string, category: string): string {
  // DBR-19: Declutter's own category words, in the reader's language.
  if (section === "declutter") return CATEGORY_LABEL[category] ? wordInLang(`decl.cat.${category}`, CATEGORY_LABEL[category]) : category;
  // Browse saves a group ("moving_errands") or, on an older search, one category (JFI-06).
  return (JOB_CATEGORY_LABELS as Record<string, string>)[category] ?? categoryFilterLabel(category);
}

function sectionWord(section: string): string {
  return SECTION_LABEL[section as SavedSearchSection] ?? section;
}

/**
 * DBR-05 (audit 12-27): the alert watches what the search showed. "free toys" shows free toys, so it is saved as "toys"
 * with Free on; it was saved as the words, and alerted on paid items whose text says "free" and never on a free one.
 * Declutter only: in Jobs the words are just words. The same draft twice gives the same answer.
 */
export function alertDraft(d: SearchDraft): SearchDraft {
  if (d.section !== "declutter") return d;
  const { query, free } = splitFreeWords(d.query);
  return free ? { ...d, query, extras: { ...(d.extras ?? NO_EXTRAS), freeOnly: true } } : d;
}

/**
 * DBR-05: whether an alert on this search could ever tell the member something it should. Not for a ZIP code alone (no
 * listing says it, so it would never fire), and not for an emoji or single letters ("h&m" is "h" and "m"): those match
 * nearly everything.
 */
export function canAlertOn(d: SearchDraft): boolean {
  if (d.section !== "declutter") return true;
  const q = alertDraft(d).query.trim();
  const words = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/i).filter(Boolean);
  return !/^\d{5}$/.test(q) && (q === "" || words.some((w) => w.length > 1));
}

/** The longest search kept (the saved_searches_query_length CHECK); a longer one is saved by its first 200 characters. */
const SAVED_QUERY_MAX = 200;
const savedQuery = (q: string | null | undefined): string | null =>
  Array.from((q ?? "").trim()).slice(0, SAVED_QUERY_MAX).join("").trim() || null;

/** A saved search's longest default name. */
const NAME_MAX = 60;

/** `"chair" in Declutter` / `Yard work in Jobs` / `Everything in Jobs`. */
export function defaultName(d: Pick<SearchDraft, "section" | "query" | "category" | "extras">): string {
  const q = d.query.trim();
  // DBR-19: "lamp" en Declutter, for a Spanish reader.
  const where = wordInLang("ss.nameIn", " in {section}", { section: wordInLang(`nav.${d.section}`, sectionWord(d.section)) });
  const free = !!d.extras?.freeOnly && !q && !d.category;
  const what = q ? `“${q}”` : d.category ? categoryWord(d.section, d.category) : free ? wordInLang("ss.nameFree", "Free items") : wordInLang("ss.nameAll", "Everything");
  if (what.length + where.length <= NAME_MAX || !q) return `${what}${where}`.slice(0, NAME_MAX);
  // SS-7: a long search is cut at a word, with "…" and its closing quote, never mid-word ("…eight matching chai").
  const room = NAME_MAX - where.length - 3;
  const cut = q.slice(0, room + 1);
  const atWord = cut.lastIndexOf(" ");
  const words = (atWord > 0 ? cut.slice(0, atWord) : q.slice(0, room)).trimEnd();
  return `“${words}…”${where}`;
}

/** DEC-036: the condition words Filters uses, best first: `Like new or Lightly used`. */
function starWords(c: number[]): string {
  const words = [...c].sort((a, b) => b - a).map((n) => wordInLang(`decl.cond.${n}`, DEFAULT_COND[n] ?? `${n}`));
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(", ")} ${wordInLang("ss.or", "or")} ${words[words.length - 1]}`;
}
const DEFAULT_COND: Record<number, string> = { 1: "For parts or repair", 2: "Heavy wear or a fault", 3: "Used, some wear", 4: "Lightly used", 5: "Like new" };

/** The filters in plain words: `Within 25 mi · under $100 · Furniture · free · porch pickup`. */
export function filterWords(s: { section: string; category: string | null; min_budget: number | null; max_budget: number | null; radius_miles: number | null } & Partial<Pick<SavedSearch, "free_only" | "porch_only" | "drops_only" | "conditions" | "trades_only" | "ways">>, withCategory = true): string[] {
  const out: string[] = [];
  if (s.radius_miles) out.push(wordInLang("ss.within", `within ${s.radius_miles} mi`, { n: s.radius_miles }));
  if (s.min_budget && s.max_budget) out.push(wordInLang("ss.range", `$${s.min_budget} to $${s.max_budget}`, { min: s.min_budget, max: s.max_budget }));
  else if (s.max_budget) out.push(wordInLang("ss.under", `under $${s.max_budget}`, { max: s.max_budget }));
  else if (s.min_budget) out.push(wordInLang("ss.andUp", `$${s.min_budget} and up`, { min: s.min_budget }));
  if (withCategory && s.category) {
    const word = categoryWord(s.section, s.category);
    out.push(s.section === "jobs" ? wordInLang(isJobCategoryGroupId(s.category) ? `postJob.group.${s.category}` : `jc.${s.category}`, word) : word);
  }
  // BUY-13: the Declutter filters the search keeps, so the row says what it alerts on.
  const e = rowExtras(s);
  if (e.freeOnly) out.push(wordInLang("ss.free", "free"));
  if (e.porchOnly) out.push(wordInLang("ss.porch", "porch pickup"));
  if (e.dropsOnly) out.push(wordInLang("ss.drops", "price drops"));
  if (e.conditions.length > 0) out.push(starWords(e.conditions));
  // DEC-009: Open to trades and the ways it keeps.
  if (e.tradesOnly) out.push(wordInLang("ss.trades", "open to trades"));
  if (e.ways.includes("meetup")) out.push(wordInLang("ss.meetup", "meet at a safe spot"));
  if (e.ways.includes("seller_delivery")) out.push(wordInLang("ss.sellerDelivery", "seller delivers"));
  if (e.ways.includes("delivery")) out.push(wordInLang("ss.helprDelivery", "Helpr delivery"));
  return out;
}

/** A draft's extras as a row's columns (BUY-13), for filterWords and sameSearch. */
export function extrasAsColumns(e: DeclutterExtras | null | undefined): Pick<SavedSearch, "free_only" | "porch_only" | "drops_only" | "conditions" | "trades_only" | "ways"> {
  const x = e ?? NO_EXTRAS;
  return { free_only: x.freeOnly, porch_only: x.porchOnly, drops_only: x.dropsOnly, conditions: sortedStars(x.conditions), trades_only: !!x.tradesOnly, ways: sortedWays(x.ways) };
}

/**
 * BUY-54: the same search saved twice sent every alert twice and used up the 10-search cap. Same section, words (any
 * case), category, price and distance = the same search (the origin is a rounded position; it does not make it new).
 */
export function sameSearch(s: Pick<SavedSearch, "section" | "query" | "category" | "min_budget" | "max_budget" | "radius_miles"> & Partial<Pick<SavedSearch, "free_only" | "porch_only" | "drops_only" | "conditions" | "trades_only" | "ways">>, asked: SearchDraft): boolean {
  const d = alertDraft(asked);
  const words = (q: string | null | undefined) => (savedQuery(q) ?? "").toLowerCase();
  // BUY-13: Free, porch, drops and condition make it another search.
  const a = rowExtras(s), b = rowExtras(extrasAsColumns(d.extras));
  return s.section === d.section && words(s.query) === words(d.query) && (s.category ?? null) === (d.category ?? null)
    && (s.min_budget ?? null) === (d.minDollars ?? null) && (s.max_budget ?? null) === (d.maxDollars ?? null)
    && (s.radius_miles ?? null) === (d.radiusMiles ?? null)
    && a.freeOnly === b.freeOnly && a.porchOnly === b.porchOnly && a.dropsOnly === b.dropsOnly && a.conditions.join(",") === b.conditions.join(",")
    // DEC-009: trades and the ways make it another search too.
    && a.tradesOnly === b.tradesOnly && a.ways.join(",") === b.ways.join(",");
}

/** A saved row's line under its name: `Email · within 25 mi · under $100`. */
export function rowSummary(s: SavedSearch, paused = false): string {
  // "Pause all alerts" stops every search's alerts, so a row never claims a channel then.
  // Audit 12-1 #46: the row's words follow the member's language (enAccount "ss.*").
  const channel = paused ? wordInLang("ss.paused", "Paused") : !s.notify_enabled ? wordInLang("ss.alertsOff", "Alerts off") : s.notify_email ? wordInLang("ss.email", "Email") : wordInLang("ss.appOnly", "App only");
  // The name already says the category when it was named after it.
  const named = !s.query?.trim() && !!s.category;
  // FTU-0234: a name typed by hand may not say where it searches, so the row says it.
  const section = new RegExp(` (in|en) (${Object.values(SECTION_LABEL).join("|")}|Trabajos)$`).test(s.name ?? "") ? [] : [wordInLang(`nav.${s.section}`, sectionWord(s.section))];
  return [...section, channel, ...filterWords(s, !named)].join(" · ");
}

/** DEC-031: Edit filters: Declutter Browse with the search's filters on and ?edit=<id>, where the pill becomes
 *  "Update saved search" (SaveSearchButton). */
export function editFiltersPath(s: SavedSearch): string {
  const path = resultsPath(s);
  return `${path}${path.includes("?") ? "&" : "?"}edit=${encodeURIComponent(s.id)}`;
}

/** Where tapping a saved search goes: that section's Browse with the filters on. */
export function resultsPath(s: SavedSearch): string {
  const p = new URLSearchParams();
  if (s.query?.trim()) p.set("q", s.query.trim());
  if (s.category) p.set("cat", s.category);
  if (s.section === "declutter") {
    if (s.max_budget) p.set("max", String(s.max_budget));
    if (s.min_budget) p.set("min", String(s.min_budget));
    if (s.radius_miles) p.set("mi", String(s.radius_miles));
    // BUY-13: Browse's own params for the filters the search keeps (browseStateFromParams).
    const e = rowExtras(s);
    if (e.freeOnly) p.set("free", "1");
    if (e.porchOnly) p.set("porch", "1");
    if (e.dropsOnly) p.set("drops", "1");
    if (e.conditions.length > 0) p.set("cond", e.conditions.join(","));
    // DEC-009: Browse's trades= and ways= (browseStateFromParams).
    if (e.tradesOnly) p.set("trades", "1");
    if (e.ways.length > 0) p.set("ways", e.ways.join(","));
    // DEC-010: the radius measures from where the search was saved, as its count and alerts do (COALESCE(s.origin_lat, ...)).
    if (s.radius_miles && typeof s.origin_lat === "number" && typeof s.origin_lng === "number") p.set("near", `${s.origin_lat},${s.origin_lng}`);
    // BUY-53: what "N new" counted (live_at after the last look, saved_search_new_counts), so Browse can mark them.
    const since = s.last_seen_at ?? s.created_at;
    if (since) p.set("new", since);
    const qs = p.toString();
    return `/declutter${qs ? `?${qs}` : ""}`;
  }
  if (s.min_budget) p.set("min", String(s.min_budget));
  if (s.max_budget) p.set("max", String(s.max_budget));
  if (s.radius_miles) p.set("loc", `nearby:${s.radius_miles}`);
  // JOB-037: as Declutter does: what "N new" counted (created_at after the last look), so Browse can mark those jobs.
  const jobsSince = s.last_seen_at ?? s.created_at;
  if (jobsSince) p.set("new", jobsSince);
  // Named, because /jobs?q= with no tab is an old My Jobs link and opens Working (resolveJobsTab, audit SS-1).
  return `/jobs?${new URLSearchParams([["tab", "browse"], ...p]).toString()}`;
}

/**
 * BUY-13 + DEC-009: the extras as insert columns. trades_only and ways go only when one is on, so a search without them
 * still saves before 20261204085617 is deployed; one with them on is never saved without them (it would alert on more).
 */
function savedExtraColumns(e: DeclutterExtras | null | undefined) {
  const { trades_only, ways, ...rest } = extrasAsColumns(e);
  return { ...rest, ...(trades_only ? { trades_only } : {}), ...(ways && ways.length > 0 ? { ways } : {}) };
}

/** The columns before 20261021042132, for the minutes between this bundle and db-deploy. */
const OLD_COLUMNS = "id,name,query,category,min_budget,max_budget,radius_miles,parish,location_keyword,notify_enabled,created_at";

export async function fetchSavedSearches(userId: string): Promise<SavedSearch[]> {
  const read = (cols: string) =>
    supabase
      .from("saved_searches")
      .select(cols)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      // enforce_saved_search_limit caps a member at 10; the bound is stated here too.
      .limit(50);
  // BUY-13: before its columns are deployed (42703), the rows read without them: no row has any yet.
  let res = await read(COLUMNS + EXTRA_COLUMNS + NEWER_COLUMNS);
  // DEC-009: before trades_only and ways are deployed, the rows read with BUY-13's columns.
  if (res.error?.code === "42703") res = await read(COLUMNS + EXTRA_COLUMNS);
  if (res.error?.code === "42703") res = await read(COLUMNS);
  if (res.error?.code === "42703") {
    // The new columns are not deployed yet: every row is still a Jobs search
    // that emails, which is what the migration will make it.
    const old = (unwrap(await read(OLD_COLUMNS)) ?? []) as unknown as Omit<SavedSearch, "section" | "notify_email" | "last_seen_at">[];
    return old.map((r) => ({ ...r, section: "jobs", notify_email: true, last_seen_at: null }));
  }
  return (unwrap(res) ?? []) as unknown as SavedSearch[];
}

/**
 * search id -> matches since the member last looked. An empty map while the
 * RPC is not deployed yet (PGRST202): no badge is better than a wrong one.
 */
export async function fetchNewCounts(): Promise<Map<string, number>> {
  const res = await supabase.rpc("saved_search_new_counts");
  if (isMissingRpcNamed(res.error, "saved_search_new_counts")) return new Map();
  const rows = unwrap(res) ?? [];
  return new Map(rows.map((r) => [r.search_id, r.new_count]));
}

/**
 * NIGHT-SAVEDS1-SS-3: the 11th saved search is refused by the saved_searches trigger (migration 20260426132214,
 * "You can save up to 10 searches. Delete one to add another."), and both save screens said "Please try again",
 * which can never work. The limit is said instead; anything else keeps the caller's fallback.
 */
export const SAVED_SEARCH_CAP_COPY = "You can save up to 10 searches. Delete one in You › Settings › Saved searches, then save this one.";
export function savedSearchSaveError(err: unknown, fallback: string): string {
  const message = typeof err === "object" && err !== null && "message" in err ? String((err as { message: unknown }).message) : "";
  if (/save up to 10 searches/i.test(message)) return SAVED_SEARCH_CAP_COPY;
  return mutationErrorMessage(err, fallback);
}

export async function createSavedSearch(userId: string, asked: SearchDraft, email: boolean): Promise<string> {
  const d = alertDraft(asked);
  const row = {
    user_id: userId,
    name: defaultName(d),
    section: d.section,
    query: savedQuery(d.query),
    category: d.category,
    min_budget: d.minDollars,
    max_budget: d.maxDollars,
    radius_miles: d.radiusMiles,
    notify_enabled: true,
    notify_email: email,
    // BUY-13: only a Declutter search with one of them on sends the columns, so every other save works before they are
    // deployed. A search with one on is never saved without it (it would alert on more than was asked).
    ...(d.section === "declutter" && hasExtras(d.extras) ? savedExtraColumns(d.extras) : {}),
  };
  // Two decimals, about half a mile: enough to measure a radius, and no home address kept on the row.
  const origin = d.origin && d.radiusMiles ? { origin_lat: Math.round(d.origin.lat * 100) / 100, origin_lng: Math.round(d.origin.lng * 100) / 100 } : null;
  let res = await supabase.from("saved_searches").insert({ ...row, ...origin }).select("id");
  // PGRST204: the columns are not deployed yet; the search still saves and measures from the profile.
  if (origin && res.error?.code === "PGRST204") res = await supabase.from("saved_searches").insert(row).select("id");
  const id = unwrapMutation(res, { action: "save this search" })[0].id;
  // PUSH-REACH: a saved search exists to alert on new matches, so a push alert is the point; the website's push ask.
  // FTU-1573: a Declutter search names itself; a jobs search keeps the general (jobs) words.
  offerPushAfterAction(d.section === "declutter" ? "search" : undefined);
  return id;
}

/** DEC-031: a saved search's name, trimmed and at most this long. */
export const SAVED_SEARCH_NAME_MAX = 60;

export async function updateSavedSearch(userId: string, id: string, patch: { notify_enabled?: boolean; notify_email?: boolean; name?: string }): Promise<void> {
  unwrapMutation(
    await supabase.from("saved_searches").update(patch).eq("id", id).eq("user_id", userId).select("id"),
    { action: "update this alert", rejectedMessage: "That saved search is no longer there. Refreshing the list." },
  );
}

/**
 * DEC-031: a saved search's filters changed in place, from Browse opened with ?edit=<id> (Edit filters in its sheet).
 * Its alerts, email and "N new" stay. A name the member never changed follows the new words; one they typed stays.
 * Every filter column is written, so a filter turned off is cleared too.
 */
export async function updateSavedSearchFilters(userId: string, search: SavedSearch, asked: SearchDraft): Promise<void> {
  const d = alertDraft(asked);
  const renamed = search.name !== defaultName({ section: d.section, query: search.query ?? "", category: search.category, extras: { ...NO_EXTRAS, freeOnly: !!search.free_only } });
  const patch = {
    query: savedQuery(d.query),
    category: d.category,
    min_budget: d.minDollars,
    max_budget: d.maxDollars,
    radius_miles: d.radiusMiles,
    ...(renamed ? {} : { name: defaultName(d) }),
    ...(d.section === "declutter" ? extrasAsColumns(d.extras) : {}),
    // As createSavedSearch: two decimals, no home address. No distance, no origin; a distance with no position keeps
    // the one saved.
    ...(!d.radiusMiles
      ? { origin_lat: null, origin_lng: null }
      : d.origin ? { origin_lat: Math.round(d.origin.lat * 100) / 100, origin_lng: Math.round(d.origin.lng * 100) / 100 } : {}),
  };
  unwrapMutation(
    await supabase.from("saved_searches").update(patch).eq("id", search.id).eq("user_id", userId).select("id"),
    { action: "update this search", rejectedMessage: "That saved search is no longer there. Refreshing the list." },
  );
}

/** The member opened the results: "N new" starts again from now. */
export async function markSeen(userId: string, id: string): Promise<void> {
  unwrapMutation(
    await supabase.from("saved_searches").update({ last_seen_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).select("id"),
    { action: "open this search" },
  );
}

export async function deleteSavedSearch(userId: string, id: string): Promise<void> {
  unwrapMutation(
    await supabase.from("saved_searches").delete().eq("id", id).eq("user_id", userId).select("id"),
    { action: "delete this search", rejectedMessage: "That saved search was already gone. Refreshing the list." },
  );
}

/** "Pause all alerts" (notification_preferences.saved_searches_paused). */
export async function fetchPaused(userId: string): Promise<boolean> {
  const res = await supabase.from("notification_preferences").select("saved_searches_paused").eq("user_id", userId).maybeSingle();
  // Not deployed yet (42703): nothing can be paused before the column exists.
  if (res.error?.code === "42703") return false;
  return !!unwrap(res)?.saved_searches_paused;
}

export async function setPaused(userId: string, paused: boolean): Promise<void> {
  // notification_preferences always has a row per member (20260903012715).
  unwrapMutation(
    await supabase.from("notification_preferences").update({ saved_searches_paused: paused }).eq("user_id", userId).select("user_id"),
    { action: paused ? "pause your alerts" : "turn your alerts back on" },
  );
}
