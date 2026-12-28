/**
 * Jobs find audit 12-27, the words and small rules: JFI-01, 04, 06, 08, 09, 10, 11, 12, 14, 18, 19, 22, 26.
 *
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | job.payment_status === "held" ? t(repeats ? "jw.page.payAtHireRepeats" : "jw.page.payAtHire") : null | job.payment_status === "held" ? t("jw.page.payHeld") : null
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const repeats = !job.parent_job_id && (job.recurrence_days?.length ?? 0) > 0; |   const repeats = false;
 * @mutate src/lib/savedSearches.ts |   return (JOB_CATEGORY_LABELS as Record<string, string>)[category] ?? categoryFilterLabel(category); |   return (JOB_CATEGORY_LABELS as Record<string, string>)[category] ?? category;
 * @mutate src/components/dashboard/SavedOnlyState.tsx | const copy = hiddenByFilters ? FILTERED_OUT() : | const copy =
 * @mutate src/lib/listingDeadline.ts |   const startMs = jobStartTarget(jobLastDay(job), job.start_time)?.getTime() ?? NaN; |   const startMs = jobStartTarget(job.date_needed, job.start_time)?.getTime() ?? NaN;
 * @mutate src/components/dashboard/GuestJobPreview.tsx |   if (crew > 1) facts.push( |   if (false) facts.push(
 * @mutate src/components/jobs/jobVisits/VisitTimesSheet.tsx |   return last ? days.filter((d) => d <= last) : days; |   return days;
 * @mutate src/components/header/useTitleBelowActions.ts |       setBelow(el.clientWidth > 0 && room < MIN_TITLE_ROOM_PX && needs > room); |       setBelow(false);
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ prefs: null as unknown, rpc: { data: null as unknown, error: null as unknown } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.prefs, error: null }) }) }) }),
    rpc: async () => db.rpc,
  },
}));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: null }) }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));

import { EmptyFeedActions } from "@/components/dashboard/EmptyFeedActions";
import { guestJobFacts, guestPayIsFor, type GuestJob } from "@/components/dashboard/GuestJobPreview";
import { JobStatTiles } from "@/components/dashboard/jobDetailDialog/JobStatTiles";
import { SavedOnlyState } from "@/components/dashboard/SavedOnlyState";
import type { EnrichedJob } from "@/components/dashboard/types";
import { useTitleBelowActions } from "@/components/header/useTitleBelowActions";
import { visitDays } from "@/components/jobs/jobVisits/VisitTimesSheet";
import { LicensedJobState } from "@/components/jobs/LicensedJobState";
import { GuestListEnd } from "@/components/sections/GuestListEnd";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { useJobNeedsLicense } from "@/hooks/useJobNeedsLicense";
import { listingChip } from "@/lib/listingDeadline";
import { defaultName, filterWords } from "@/lib/savedSearches";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { HelprMoneyNotes } from "@/pages/jobs/jobPage/JobPageParts";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const src = (p: string) => readFileSync(p, "utf8");
beforeEach(() => __resetLangForTests());
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); db.prefs = null; db.rpc = { data: null, error: null }; __resetLangForTests(); });

describe("JFI-04: what is held is said as it is, for each way to pay", () => {
  const line = (payment_status: string, over: Partial<JobPageRow> = {}) => {
    show(<HelprMoneyNotes job={{ ...over, id: "j", budget: 70, status: "open", payment_status, urgent_fee: 0, is_group_job: false, helper_fee_flat_cents: 70, helper_fee_percent: 10 } as unknown as JobPageRow} hired={false} />);
    return document.querySelector("[data-helpr-pay-held]")?.textContent;
  };
  it("a saved or held card is charged at the hire; money already in says so", () => {
    expect(line("held")).toBe("When you're hired, the person who posted this job is charged. Helpr then holds the pay, and you're paid 3 days after the job is approved.");
    cleanup();
    expect(line("escrow")).toContain("already held by Helpr");
    cleanup();
    expect(line("unpaid")).toBeUndefined();
  });
  it("a repeating job says it is the first visit's pay, and the later ones are paid one at a time", async () => {
    const weekly = { recurrence_days: [6] };
    expect(line("escrow", weekly)).toBe("The pay for the first visit is already held by Helpr. Each later visit is paid for on its own, a few days before it. You're paid 3 days after each visit is approved.");
    cleanup();
    expect(line("held", weekly)).toMatch(/charged for the first visit\. Helpr then holds that pay/);
    cleanup();
    // One visit of a series is its own paid job.
    expect(line("escrow", { ...weekly, parent_job_id: "p" })).toContain("The pay for this job is already held");
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    expect(line("escrow", weekly)).toMatch(/primera visita.*cada visita siguiente por separado/);
    cleanup();
    expect(line("held", weekly)).toMatch(/primera visita.*Cada visita siguiente se paga por separado/);
  });
});

describe("JFI-06: a saved search for a group is named in words", () => {
  it.each([["moving_errands", "Moving & errands in Jobs"], ["home", "Home in Jobs"], ["yard_work", "Yard work in Jobs"]])("%s", (category, name) => {
    expect(defaultName({ section: "jobs", query: "", category })).toBe(name);
  });
  it("and in Spanish in the list", async () => {
    setLang("es");
    await ensureLangLoaded();
    const words = filterWords({ section: "jobs", category: "moving_errands", min_budget: null, max_budget: null, radius_miles: null });
    expect(words[0]).not.toMatch(/moving|_/i);
  });
});

describe("JFI-08 and JFI-19: empty lists say what is so", () => {
  it("a saved job hidden by another filter is not called filled or closed", () => {
    const clear = vi.fn();
    show(<SavedOnlyState savedRead={{ failed: false, retrying: false, onRetry: vi.fn(), total: 1 }} hiddenByFilters onClearFilters={clear} />);
    expect(screen.getByText("None of your saved jobs match these filters")).toBeTruthy();
    expect(document.body.textContent).not.toContain("filled");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(clear).toHaveBeenCalled();
  });
  it("alerts already on: told so, not asked again", async () => {
    db.prefs = { job_matches: true, push_enabled: true };
    show(<EmptyFeedActions userId="u" onNotify={async () => {}} />);
    await waitFor(() => expect(screen.getByText("Job alerts are on.")).toBeTruthy());
    expect(screen.queryByText("Get job alerts")).toBeNull();
    cleanup();
    db.prefs = { job_matches: true, push_enabled: false };
    show(<EmptyFeedActions userId="u" onNotify={async () => {}} />);
    expect(screen.getByText("Get job alerts")).toBeTruthy();
  });
});

describe("JFI-09: an any-day job counts to its last day", () => {
  it("no red 'Starts · 1 hour left' on the evening of its first day", () => {
    const job = { date_needed: "2054-12-27", date_window_end: "2055-01-02", start_time: null, expires_at: "2055-01-10T00:00:00Z" };
    expect(listingChip(job, new Date("2054-12-28T05:00:00Z"))).toBeNull();
    expect(listingChip(job, new Date("2055-01-03T01:00:00Z"))?.text).toMatch(/^Starts · /);
  });
});

describe("JFI-10 and JFI-11: the sheet's tiles", () => {
  const job = (over = {}) => ({ id: "j", title: "Set up a fair", description: "x", category: "events", budget: 300, date_needed: jobLocalDateISO(3), start_time: "08:00", location: "Lafayette, LA", customer_id: "p", status: "open", expires_at: null, is_group_job: true, helpers_needed: 3, crew_spots_open: 2, ...over }) as unknown as EnrichedJob;
  it("a Helpr reads the price as their share; the poster reads that it is split", () => {
    show(<JobStatTiles job={job()} distanceText="~7.8 mi" drivingLabel="17 min drive" viewerUserId="h" />);
    expect(screen.getByText("Your share, 3 Helprs in all")).toBeTruthy();
    expect(screen.queryByText("Pay is split")).toBeNull();
    // Two lines, and nothing on a tile is ever cut with dots.
    expect(screen.getByText("17 min drive")).toBeTruthy();
    expect(screen.getByText("~7.8 mi")).toBeTruthy();
    expect(document.querySelectorAll('[class*="grid-cols"] .truncate')).toHaveLength(0);
    expect(document.querySelector('[class*="grid-cols"]')!.className).toContain("grid-cols-2 sm:grid-cols-4");
    cleanup();
    show(<JobStatTiles job={job()} distanceText={null} drivingLabel={null} viewerUserId="p" />);
    expect(screen.getByText("Pay is split")).toBeTruthy();
  });
});

describe("JFI-14: a visitor is told about visits and shares", () => {
  const job = (over = {}) => ({ id: "j", title: "House cleaning", category: "cleaning", budget: 100, location: "Lafayette, LA", helper_fee_flat_cents: 70, helper_fee_percent: 10, date_needed: "2054-12-30", ...over }) as GuestJob;
  const weekly = { is_recurring: true, recurrence_interval: "weekly", recurrence_days: [3], recurrence_weeks: 6 };
  const crew = { is_group_job: true, helpers_needed: 3 };
  it("the facts and what the pay is for", () => {
    expect(guestJobFacts(job(weekly)).find((f) => f.label === "Visits")?.value).toMatch(/Wed · 6 visits/);
    expect(guestJobFacts(job(crew)).find((f) => f.label === "Crew")?.value).toBe("3 Helprs");
    expect(guestJobFacts(job()).some((f) => f.label === "Visits" || f.label === "Crew")).toBe(false);
    expect(guestPayIsFor(job())).toBe("What you take home for this job.");
    expect(guestPayIsFor(job(weekly))).toBe("What you take home for each visit.");
    expect(guestPayIsFor(job(crew))).toBe("Your share of a job for 3 Helprs.");
    expect(guestPayIsFor(job({ ...weekly, ...crew }))).toBe("Your share for each visit. 3 Helprs in all.");
  });
  it("the shared page reads the series columns", () => {
    expect(src("src/pages/jobs/JobDetail.tsx")).toMatch(/is_recurring, recurrence_interval, recurrence_days, recurrence_weeks, recurrence_end_date/);
  });
});

describe("JFI-18: a visit is before the job", () => {
  // 6 PM Sunday, Dec 27 in Louisiana.
  const now = new Date("2054-12-28T00:00:00Z");
  it("the days stop at the job's last day, 30 days out at most", () => {
    expect(visitDays({ date_needed: "2054-12-30" }, now)).toEqual(["2054-12-27", "2054-12-28", "2054-12-29", "2054-12-30"]);
    expect(visitDays({ date_needed: "2054-12-27", date_window_end: "2054-12-29" }, now)).toHaveLength(3);
    expect(visitDays({ date_needed: "2055-06-01" }, now)).toHaveLength(30);
    expect(visitDays({ date_needed: "2054-12-26" }, now)).toEqual([]);
  });
  it("late in the evening today is gone, by Louisiana's clock", () => {
    expect(visitDays({ date_needed: "2054-12-30" }, new Date("2054-12-28T05:00:00Z"))[0]).toBe("2054-12-28");
  });
});

describe("JFI-22: widening goes to the next distance", () => {
  it.each([[5, "Widen to 10 mi"], [10, "Widen to 25 mi"], [25, "Widen to 50 mi"], [50, "Any distance"]])("at %i miles", (nearbyMiles, label) => {
    show(<GuestListEnd filters={{ nearbyMiles, nearbyApplied: true, setLocationFilter: vi.fn() } as unknown as ReturnType<typeof useDashboardFilters>} onNotify={vi.fn()} />);
    expect(screen.getByRole("button", { name: label })).toBeTruthy();
  });
  it("one rule in both lists", () => {
    for (const f of ["src/components/sections/GuestListEnd.tsx", "src/components/dashboard/BrowseTasksFeed.tsx"]) {
      expect(src(f)).toContain("nextRadiusRung(");
      expect(src(f)).not.toMatch(/miles < 5 \?/);
    }
  });
});

describe("JFI-26: a licensed job's link", () => {
  const Probe = () => { const l = useJobNeedsLicense("j", true, null); return <p>{l.checking ? "checking" : String(l.needs)}</p>; };
  it("says who it is for, with a way to add a license", () => {
    show(<LicensedJobState needs={2} signedIn={false} />);
    expect(screen.getByText("This job is for licensed pros")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/isn't open|filled/);
    cleanup();
    show(<LicensedJobState needs={3} signedIn />);
    expect(screen.getByText("This job is for licensed and insured pros")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a license" })).toBeTruthy();
  });
  it("asks the server; a closed job, or a server without the function, keeps the old words", async () => {
    db.rpc = { data: 2, error: null };
    show(<Probe />);
    await waitFor(() => expect(screen.getByText("2")).toBeTruthy());
    cleanup();
    db.rpc = { data: null, error: { code: "PGRST202", message: "x", hint: null } };
    show(<Probe />);
    await waitFor(() => expect(screen.getByText("null")).toBeTruthy());
  });
});

describe("JFI-01: a short title moves under the buttons when they leave it no room", () => {
  const Row = ({ title }: { title: string }) => {
    const r = useTitleBelowActions(true, title);
    return <div ref={r.row} data-below={String(r.below)}><span data-w="44" /><div><h1 ref={(el) => { r.heading.current = el; }}>{title}</h1></div><span data-w="250" /></div>;
  };
  const measure = (row: number, needs: number) => {
    vi.stubGlobal("innerWidth", row + 40);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(row);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(needs);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) { return { width: Number(this.dataset.w ?? 0) } as DOMRect; });
  };
  afterEach(() => vi.unstubAllGlobals());
  it.each([[335, 260, "true"], [280, 260, "true"], [335, 12, "false"], [900, 260, "false"]])("row %i, title %i: %s", (row, needs, below) => {
    measure(row, needs);
    render(<Row title="Clean out a garage" />);
    expect(document.querySelector("[data-below]")!.getAttribute("data-below")).toBe(below);
  });
});

describe("filters that are on show in their own row (JFI-03, JFI-12)", () => {
  it("the computer's chips are not in the tabs row, and visitors get every chip and the no-location line", () => {
    const member = src("src/pages/home/Dashboard.tsx");
    const end = member.slice(member.indexOf("const desktopBrowseEnd ="), member.indexOf("const desktopBrowseChips ="));
    expect(end.length).toBeGreaterThan(300);
    expect(end).not.toContain("<JobActiveFilters");
    expect(member).toMatch(/\{desktopBrowseChips\}\s*<WantsQuotesSlot/);
    const guest = src("src/pages/home/DashboardGuest.tsx");
    expect(guest).toContain("<JobActiveFilters filters={filters}");
    expect(guest).toContain("<NearbyUnavailableLine flush unavailable={filters.nearbyUnavailable}");
  });
});
