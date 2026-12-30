/**
 * Visit dates on a recurring series (Q407 (5), (6), pick-up addendum).
 *
 * The fold (pure) decides which dates a viewer holds, which are taken, which
 * were given up ("released") and which are open. The panel shows a Helpr on
 * the series "A date opened up: pick it up" for a date someone else gave up,
 * never for their own; the person who posted it can offer open dates to
 * someone who applied; nothing renders while the database lacks the tables.
 *
 * @mutate src/lib/seriesDates.ts |       if (holder && input.viewer && holder === input.viewer) return { date, state: "mine" as const, releasedBy: null, holder }; |       if (false) return { date, state: "mine" as const, releasedBy: null, holder };
 * @mutate src/lib/seriesDates.ts |     .filter((d) => d > input.firstVisit && d > input.today) |     .filter((d) => d > input.today)
 * @mutate src/components/series/SeriesDatesPanel.tsx | d.state === "released" && d.releasedBy !== userId && onSeries | d.state === "released" && onSeries
 * @mutate src/components/series/SeriesDatesPanel.tsx | const r = await claimSeriesDates(jobId, pickedOpen); | const r = await claimSeriesDates(jobId, picked);
 * @mutate src/lib/seriesDates.ts | alreadyYours: r.already_yours ?? [], | alreadyYours: [],
 * @mutate src/lib/seriesDates.ts |       if (isNotDeployedYet(r.error)) return null; |       if (false) return null;
 * @mutate src/components/series/SeriesDatesPanel.tsx |   const allDates = view.dates.length + (firstAhead ? 1 : 0); |   const allDates = view.dates.length;
 * @mutate src/components/series/SeriesDatesPanel.tsx |   const allHeld = held + (firstAhead && firstVisitHasHelpr ? 1 : 0); |   const allHeld = held;
 * @mutate src/components/series/JobSeriesCardControls.tsx |       firstVisitHasHelpr={!!job.helper_id} |       firstVisitHasHelpr={false}
 * @mutate src/lib/seriesDates.ts |       if (!holder && bookedTo && input.viewer && bookedTo === input.viewer) { |       if (false) {
 * @mutate src/lib/seriesDates.ts |     .map((v) => ({ date: v.date_needed as string, helper_id: (v.helper_id as string \| null) ?? null })); |     .map((v) => ({ date: v.date_needed as string, helper_id: null }));
 * @mutate src/components/series/SeriesDatesPanel.tsx |               <ul>{mine.map((d) => row(d, !d.booked))}</ul> |               <ul>{mine.map((d) => row(d, true))}</ul>
 * @mutate src/components/series/SeriesDatesPanel.tsx |     {step && <NextStep value={step} className="!text-ds-14 mb-1" />} |
 * @mutate src/components/series/SeriesDatesPanel.tsx |     : !nextStep |     : true
 * A3-44 (audit 11-01): on the job page (nextStep), the open dates are a next step: the Helpr "Next: pick the dates
 * you'll take · 2 open", the poster "Next: find a Helpr for the open visits · 2 still need a Helpr". Never on a card,
 * which has its own next-step line.
 * @mutate src/components/series/SeriesDatesPanel.tsx |       : `${mine.length} yours${takeable.length ? ` · ${takeable.length} open` : ""}`; |       : `${mine.length} upcoming dates are yours${takeable.length ? ` · ${takeable.length} open` : ""}`;
 *
 * A3-43 (audit 11-01): the standing Helpr's own BOOKED visit (its own job row, helper_id = the viewer, no hold row)
 * counted as "taken" by someone, so the panel read "0 upcoming dates are yours · 6 op…" (cut off at 375). It is now
 * "mine" (listed under Your dates, not pickable to give up: a booked visit is cancelled from its own card), and the
 * summary is the short "1 yours · 6 open".
 * @mutate src/components/series/SeriesDatesPanel.tsx | const offerable = splitOk ? openDates : openDates | const offerable = openDates ? openDates : openDates
 * @mutate src/components/series/SeriesDatesPanel.tsx | {openDates.length > 0 && !hiredOnce && ( | {false && (
 * @mutate src/lib/seriesDates.ts | if (res.error && isMissingRpcNamed(res.error, "series_offer_candidates")) { | if (false) {
 */
// @mutate src/components/series/SeriesDatesPanel.tsx | {wordInLang("jw.seriesVisits", "Visits")}{allOpen > 0 && | {allOpen > 0 &&
// JWO-20 (12-29): the open panel was English for a Spanish reader.
// @mutate src/components/series/SeriesDatesPanel.tsx | >{wordInLang("jw.seriesYourDates", "Your dates")}< | >Your dates<
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

type Rows = { data: unknown; error: unknown };
const tables = vi.hoisted(() => ({ value: {} as Record<string, Rows> }));
const rpc = vi.hoisted(() => vi.fn());
// Payout setup OPEN here (owner pause of 2026-10-23 is the `payout_setup` switch):
// this file tests the setup flow itself; the paused state is
// src/components/payouts/payoutSetupPaused.test.tsx.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const result = () => Promise.resolve(tables.value[table] ?? { data: [], error: null });
    const c: Record<string, unknown> = {};
    c.select = () => c;
    c.eq = () => c;
    c.then = (res: (v: Rows) => unknown, rej: (e: unknown) => unknown) => result().then(res, rej);
    return c;
  };
  return { supabase: { from: (t: string) => chain(t), rpc } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { SeriesDatesPanel } from "./SeriesDatesPanel";
import { fetchSeriesDates, foldSeriesDates } from "@/lib/seriesDates";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

const ME = "helpr-me";

/** Where the poster's Message took them (owner, 2026-10-11). */
function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.pathname + loc.search}</output>;
}
const OTHER = "helpr-other";

function renderPanel(props: Partial<React.ComponentProps<typeof SeriesDatesPanel>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
    <LocationProbe />
    <QueryClientProvider client={client}>
      <SeriesDatesPanel
        jobId="p1"
        jobTitle="Dog walks"
        dateNeeded="2054-09-02"
        recurrenceDays={[3]}
        recurrenceWeeks={4}
        userId={ME}
        isPoster={false}
        firstHelpr={null}
        splitOk
        hiredOnce
        {...props}
      />
    </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("foldSeriesDates", () => {
  const base = {
    schedule: ["2054-09-02", "2054-09-09", "2054-09-16", "2054-09-23"],
    firstVisit: "2054-09-02",
    today: "2054-09-05",
    viewer: ME,
    bookedDates: [] as string[],
  };
  it("never lists visit one or a past date, and classifies each future date", () => {
    const out = foldSeriesDates({
      ...base,
      holds: [{ visit_date: "2054-09-09", helper_id: ME }, { visit_date: "2054-09-16", helper_id: OTHER }],
      releases: [{ visit_date: "2054-09-23", helper_id: OTHER }],
    });
    expect(out.map((d) => [d.date, d.state])).toEqual([
      ["2054-09-09", "mine"],
      ["2054-09-16", "taken"],
      ["2054-09-23", "released"],
    ]);
  });
  it("booking ahead (today before visit one): visit one is still never listed", () => {
    const out = foldSeriesDates({ ...base, today: "2054-08-30", holds: [], releases: [] });
    expect(out.map((d) => d.date)).toEqual(["2054-09-09", "2054-09-16", "2054-09-23"]);
  });
  it("A3-43: the viewer's own booked visit is mine (booked); someone else's is taken", () => {
    const out = foldSeriesDates({
      ...base, holds: [], releases: [],
      bookedDates: [{ date: "2054-09-09", helper_id: ME }, { date: "2054-09-16", helper_id: OTHER }],
    });
    expect(out.find((d) => d.date === "2054-09-09")).toMatchObject({ state: "mine", booked: true });
    expect(out.find((d) => d.date === "2054-09-16")?.state).toBe("taken");
    expect(out.find((d) => d.date === "2054-09-23")?.state).toBe("open");
  });
  it("a booked visit nobody holds is taken, not open", () => {
    const out = foldSeriesDates({ ...base, holds: [], releases: [], bookedDates: ["2054-09-09"] });
    expect(out.find((d) => d.date === "2054-09-09")?.state).toBe("taken");
    expect(out.find((d) => d.date === "2054-09-16")?.state).toBe("open");
  });
});

describe("SeriesDatesPanel", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Pinned 28 years out (same weekdays and DST days as 2026), so no job day here ages into the present (jobDayFixtureTimezone).
    vi.setSystemTime(new Date("2054-09-05T17:00:00Z"));
    rpc.mockReset();
    tables.value = {};
  });
  afterEach(() => vi.useRealTimers());

  it.each([["the Helpr", false], ["the poster", true]])("JWO-20: the open panel is in Spanish for %s", async (_who, isPoster) => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [{ visit_date: "2054-09-16", helper_id: OTHER }], error: null },
      series_date_offers: { data: [{ helper_id: ME }], error: null }, jobs: { data: [], error: null },
    };
    rpc.mockResolvedValue({ data: [], error: null });
    setLang("es");
    await ensureLangLoaded();
    try {
      renderPanel({ isPoster, jobTitle: "Paseos" });
      fireEvent.click(await screen.findByRole("button", { name: /Fechas de visita/ }));
      await screen.findByText(isPoster ? /Visitas/ : "Sus fechas");
      if (!isPoster) {
        fireEvent.click(screen.getByRole("checkbox", { name: /^mié, 9 / }));
        fireEvent.click(screen.getByRole("button", { name: "Dejar 1 fecha" }));
        expect(await screen.findByText('¿Dejar 1 fecha de "Paseos"?')).toBeInTheDocument();
      }
      expect(document.body.textContent).not.toMatch(/\b(dates?|Your|yours|visit|Give|Pick|Open|open|Has|Cancel|series|the|card)\b/);
    } finally { setLang("en"); }
  });

  it("a Helpr on the series sees a date someone else gave up: 'A date opened up: pick it up', and picking calls claim_series_dates", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [{ visit_date: "2054-09-16", helper_id: OTHER }], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    rpc.mockResolvedValue({ data: { claimed: ["2054-09-16"], taken: [], refused: [] }, error: null });
    renderPanel();
    const toggle = await screen.findByRole("button", { name: /A date opened up: pick it up/ });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed, Sep 16" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick 1 date/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("claim_series_dates", { p_job_id: "p1", p_dates: ["2054-09-16"] }));
  });

  it("LOW-6: a double tap on your own date says it is already yours, not that it was taken", async () => {
    const { toast } = await import("sonner");
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [{ visit_date: "2054-09-16", helper_id: OTHER }], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    rpc.mockResolvedValue({ data: { claimed: [], taken: [], refused: [], already_yours: ["2054-09-16"] }, error: null });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: /A date opened up: pick it up/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed, Sep 16" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick 1 date/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That date is already yours."));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("A3-43: the standing Helpr's own booked visit reads as theirs ('1 yours · 2 open'), listed but not pickable to give up", async () => {
    tables.value = {
      series_visit_holds: { data: [], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [{ date_needed: "2054-09-09", status: "accepted", helper_id: ME }], error: null },
    };
    renderPanel({ firstHelpr: ME });
    fireEvent.click(await screen.findByRole("button", { name: /^Visit dates · 1 yours · 2 open$/ }));
    expect(screen.getByText("Yours · booked")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Wed, Sep 9" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Wed, Sep 16" })).toBeTruthy();
  });

  it("A3-44: on the job page, the Helpr's next step is picking the open dates; never on a card", async () => {
    tables.value = {
      series_visit_holds: { data: [], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [{ date_needed: "2054-09-09", status: "accepted", helper_id: ME }], error: null },
    };
    const first = renderPanel({ firstHelpr: ME, nextStep: true });
    await screen.findByRole("button", { name: /^Visit dates · 1 yours · 2 open$/ });
    expect(document.querySelector('[data-next-step="you"]')?.textContent).toBe("Next: pick the dates you'll take · 2 open");
    first.unmount();
    renderPanel({ firstHelpr: ME });
    await screen.findByRole("button", { name: /^Visit dates · 1 yours · 2 open$/ });
    expect(document.querySelector("[data-next-step]")).toBeNull();
  });

  it("A3-44: on the job page, the poster's next step is finding a Helpr for the open visits", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: OTHER }], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    renderPanel({ isPoster: true, userId: "poster-1", nextStep: true });
    await screen.findByRole("button", { name: /1 of 3 have a Helpr/ });
    expect(document.querySelector('[data-next-step="you"]')?.textContent).toBe("Next: find a Helpr for the open visits · 2 still need a Helpr");
  });

  it("never offers a Helpr the date they gave up themselves", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [{ visit_date: "2054-09-16", helper_id: ME }], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Visit dates · 1 yours$/ }));
    expect(screen.queryByRole("checkbox", { name: "Wed, Sep 16" })).toBeNull();
    expect(screen.queryByText(/pick it up/)).toBeNull();
  });

  it("giving dates up confirms first (24-hour strike named) and calls give_up_series_dates", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    rpc.mockResolvedValue({ data: { released: ["2054-09-09"], strike: false }, error: null });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Visit dates · 1 yours$/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed, Sep 9" }));
    fireEvent.click(screen.getByRole("button", { name: /Give up 1 date/ }));
    expect(await screen.findByText(/within 24 hours counts as a reliability strike/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Give up" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("give_up_series_dates", { p_job_id: "p1", p_dates: ["2054-09-09"] }));
  });

  it("the person who posted it offers the open dates to someone who applied", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: OTHER }], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    rpc.mockImplementation((name: string) =>
      Promise.resolve(
        name === "get_safe_profiles"
          ? { data: [{ user_id: "applicant-1", full_name: "Ada Lovelace" }, { user_id: "past-1", full_name: "Grace Hopper" }], error: null }
          : name === "series_offer_candidates"
          ? { data: [{ helper_id: "applicant-1", applied: true, waiting: true }, { helper_id: "past-1", applied: false, waiting: false }], error: null }
          : { data: { open_dates: 3 }, error: null },
      ),
    );
    renderPanel({ isPoster: true, userId: "poster-1" });
    fireEvent.click(await screen.findByRole("button", { name: /1 of 3 have a Helpr/ }));
    // Board 118 (restyle): a "Visits" list, each day with its real state under it, in sentence case.
    expect(screen.getByText("Visits")).toBeInTheDocument();
    // JOB-535 (audit 1216): the summary is short enough for 375; the open count sits on the list's header.
    expect(screen.getByRole("button", { name: /1 of 3 have a Helpr/ }).textContent).toBe("Visit dates · 1 of 3 have a Helpr");
    expect(document.querySelector("[data-series-open-count]")?.textContent).toBe(" · 2 still need a Helpr");
    expect(screen.getAllByText("Has a Helpr")).toHaveLength(1);
    expect(screen.getAllByText("Open")).toHaveLength(2);
    // JOB-500: a Helpr who finished a job for them before is listed too, and only the waiting applicant can be messaged.
    const offers = await screen.findAllByRole("button", { name: "Offer dates" });
    expect(offers).toHaveLength(2);
    expect(screen.getByText("Finished a job for you")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Message / })).toHaveLength(1);
    fireEvent.click(offers[0]);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("offer_series_dates", { p_job_id: "p1", p_helper_id: "applicant-1" }));
    // ...and can message them first (owner, 2026-10-11): the job's thread with that applicant.
    fireEvent.click(screen.getByRole("button", { name: /^Message / }));
    expect(screen.getByTestId("location").textContent).toBe("/messages?jobId=p1&userId=applicant-1");
  });

  const openSeries = () => ({
    series_visit_holds: { data: [], error: null },
    recurring_visit_releases: { data: [] as unknown[], error: null },
    series_date_offers: { data: [], error: null },
    jobs: { data: [], error: null },
  });
  it("JOB-520: before the first hire it says to hire first, and offers nobody the dates", async () => {
    tables.value = openSeries();
    rpc.mockResolvedValue({ data: [{ helper_id: "applicant-1", applied: true, waiting: true }], error: null });
    renderPanel({ isPoster: true, userId: "poster-1", hiredOnce: false, splitOk: false });
    fireEvent.click(await screen.findByRole("button", { name: /0 of 3 have a Helpr/ }));
    expect(screen.getByText("Hire someone from your applicants first. They get every visit.")).toBeInTheDocument();
    expect(screen.queryByText("Offer the open dates")).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("JOB-520: a one-Helpr series offers only a date its Helpr gave up; JOB-500: works before the list RPC is deployed", async () => {
    rpc.mockImplementation((name: string) => Promise.resolve(name === "get_safe_profiles"
      ? { data: [{ user_id: "applicant-1", full_name: "Ada Lovelace" }], error: null }
      : { data: null, error: { code: "PGRST202", message: "Could not find the function public.series_offer_candidates(p_job_id) in the schema cache" } }));
    tables.value = { ...openSeries(), applications: { data: [{ helper_id: "applicant-1" }], error: null } };
    const none = renderPanel({ isPoster: true, userId: "poster-1", splitOk: false });
    fireEvent.click(await screen.findByRole("button", { name: /0 of 3 have a Helpr/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Offer the open dates")).toBeNull();
    none.unmount();
    tables.value = { ...tables.value, recurring_visit_releases: { data: [{ visit_date: "2054-09-16", helper_id: OTHER }], error: null } };
    renderPanel({ isPoster: true, userId: "poster-1", splitOk: false });
    fireEvent.click(await screen.findByRole("button", { name: /0 of 3 have a Helpr/ }));
    expect(await screen.findByRole("button", { name: "Offer dates" })).toBeInTheDocument();
  });

  // Audit 2026-10-28 A2-C37: Review said 4 visits, the posted card "0 of 3 upcoming dates": the dates read lists only
  // the LATER visits. The poster's count now includes the first visit (the series' own job) while it is ahead.
  it("the poster's count includes the first visit while it is still ahead (4 visits, not 3)", async () => {
    tables.value = {
      series_visit_holds: { data: [], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [], error: null },
      jobs: { data: [], error: null },
    };
    const first = renderPanel({ isPoster: true, userId: "poster-1", dateNeeded: "2054-09-09" });
    expect(await screen.findByRole("button", { name: /0 of 4 have a Helpr/ })).toBeInTheDocument();
    first.unmount();
    renderPanel({ isPoster: true, userId: "poster-1", dateNeeded: "2054-09-09", firstVisitHasHelpr: true });
    expect(await screen.findByRole("button", { name: /1 of 4 have a Helpr/ })).toBeInTheDocument();
    // The card hands the panel whether the first visit has its Helpr (the series' own job row's helper_id).
    const { readFileSync } = await import("node:fs");
    const { blankComments } = await import("@/test/helpers/blankNonCode");
    const { resolve } = await import("node:path");
    const controls = blankComments(readFileSync(resolve(__dirname, "JobSeriesCardControls.tsx"), "utf8"));
    expect(controls).toContain("firstVisitHasHelpr={!!job.helper_id}");
  });

  it("picking sends only the open dates ticked, never one of the viewer's own", async () => {
    tables.value = {
      series_visit_holds: { data: [{ visit_date: "2054-09-09", helper_id: ME }], error: null },
      recurring_visit_releases: { data: [], error: null },
      series_date_offers: { data: [{ helper_id: ME }], error: null },
      jobs: { data: [], error: null },
    };
    rpc.mockResolvedValue({ data: { claimed: ["2054-09-16"], taken: [], refused: [] }, error: null });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Visit dates · 1 yours/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed, Sep 9" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed, Sep 16" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick 1 date/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("claim_series_dates", { p_job_id: "p1", p_dates: ["2054-09-16"] }));
  });

  it("the read treats a missing table as 'not deployed yet' (null), any other failure as an error", async () => {
    const args = { jobId: "p1", dateNeeded: "2054-09-02", recurrenceDays: [3], recurrenceWeeks: 4, viewer: ME, firstHelpr: null };
    tables.value = { series_visit_holds: { data: null, error: { code: "42P01", message: "relation does not exist" } } };
    await expect(fetchSeriesDates(args)).resolves.toBeNull();
    tables.value = { series_visit_holds: { data: null, error: { code: "08006", message: "connection reset" } } };
    await expect(fetchSeriesDates(args)).rejects.toBeTruthy();
  });

  it("renders nothing while the database does not have the series tables yet", async () => {
    tables.value = { series_visit_holds: { data: null, error: { code: "42P01", message: "relation does not exist" } } };
    const { container } = renderPanel();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-series-dates]")).toBeNull();
  });
});
