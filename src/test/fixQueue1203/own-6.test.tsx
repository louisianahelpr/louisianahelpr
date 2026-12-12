/**
 * OWN-6 (owner, Dec 11, on showing open deliveries on Jobs as well as on Deliver: "Yes, show in both"). The Jobs list
 * shows the Deliver tab's own open deliveries as a small group: same read, so the same server rules and the same areas;
 * a card leads to the Deliver tab, where it is accepted; Jobs never waits for it or breaks with it.
 *
 * @mutate src/components/dashboard/JobsDeliveries.tsx |   const tasks = open.isError ? [] : deliveriesForJobs(open.data ?? [], filters); |   const tasks = open.isError ? [] : (open.data ?? []);
 * @mutate src/components/dashboard/JobsDeliveries.tsx | to={`${DELIVER_TAB}&task=${t.task_id}`} | to={`/jobs?task=${t.task_id}`}
 * @mutate src/components/dashboard/JobsDeliveries.tsx |     queryKey: ["helpr-tasks", "open", "jobs", |     queryKey: ["jobs-deliveries", "open", "jobs",
 * @mutate src/components/dashboard/JobsDeliveries.tsx | wordInLang("jh.dlv.kind", "Delivery") | "Delivery"
 * @mutate src/components/dashboard/JobsDeliveriesSlot.tsx |   if (!userId \|\| !deliveriesFitFilters(rest.filters, savedOnly)) return null; |   if (!userId) return null;
 * @mutate src/components/dashboard/JobsDeliveriesSlot.tsx |   loadModule(() => import("./JobsDeliveries")).then((m) => m ?? { default: Nothing }, () => ({ default: Nothing })), |   loadModule(() => import("./JobsDeliveries")).then((m) => m ?? { default: Nothing }),
 * @mutate src/lib/helprTasks/jobsBoard.ts |   return f.activeFilterCount <= answered; |   return true;
 * @mutate src/lib/helprTasks/jobsBoard.ts |     if (f.nearbyApplied && f.nearbyMiles !== null | if (false && f.nearbyMiles !== null
 * @mutate src/components/dashboard/MainFeedSection.tsx |       {split.ordered.length <= deliveriesAt && deliveries} |       {deliveries}
 * @mutate src/components/dashboard/MainFeedSection.tsx |           {i === deliveriesAt && deliveries} |           {i === 0 && deliveries}
 * @mutate src/components/dashboard/BrowseTasksFeed.tsx |       <div className="px-0 lg:px-4 empty:hidden">{deliveries}</div> |       <div />
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |     if (el && new URLSearchParams(window.location.search).get("task") === t.task_id) |     if (false)
 */
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, waitForElementToBeRemoved } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ open: [] as unknown[], fail: false, asked: [] as unknown[], chunk: "ok" as "ok" | "gone", feeKnown: true }));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "maybeSingle"]) chain[k] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, count: 0, error: null }).then(res);
  return { supabase: { from: () => chain, storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }) }) } } };
});
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/lib/helprTasks/deliverFirstPay", () => ({ useDeliverFirstPayFee: () => ({ feeCents: 0, feeKnown: state.feeKnown }) }));
vi.mock("@/hooks/useNotifyWhenWorkLands", () => ({ useNotifyWhenWorkLands: () => vi.fn() }));
vi.mock("@/components/dashboard/EmptyFeedActions", () => ({ EmptyFeedActions: () => null }));
vi.mock("@/components/dashboard/JobsEndCard", () => ({ JobsEndCard: () => <p>END</p> }));
vi.mock("@/components/dashboard/feedCards", () => ({
  JobFeedCard: ({ job }: { job: { id: string } }) => <div data-job={job.id}>{job.id}</div>,
  CompactFeedCard: ({ job }: { job: { id: string } }) => <li data-job={job.id}>{job.id}</li>,
}));
vi.mock("@/components/dashboard/VirtualizedJobList", () => ({
  VirtualizedJobList: ({ items, renderItem }: { items: { id: string }[]; renderItem: (j: { id: string }, i: number) => ReactNode }) => <>{items.map((j, i) => <div key={j.id}>{renderItem(j, i)}</div>)}</>,
}));
vi.mock("@/lib/loadModule", async () => {
  const real = await vi.importActual<typeof import("@/lib/loadModule")>("@/lib/loadModule");
  return { ...real, loadModule: (f: () => Promise<unknown>) => (state.chunk === "gone" ? Promise.reject(new Error("chunk")) : real.loadModule(f)) };
});
vi.mock("@/lib/helprTasks/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api")),
  fetchOpenTasks: async (where: unknown) => {
    state.asked.push(where);
    if (state.fail) throw new Error("helpr_tasks_open_near failed");
    return state.open;
  },
}));

import { deliveriesFitFilters, deliveriesForJobs, type JobsBoardFilters } from "@/lib/helprTasks/jobsBoard";
import type { OpenTask } from "@/lib/helprTasks/api";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { OpenTaskRow } from "@/components/declutter/DeliverOpenTaskRow";
import { invalidateTasks } from "@/components/declutter/useTaskSteps";

const task = (id: string, over: Partial<OpenTask> = {}): OpenTask => ({
  task_id: id, source_kind: "declutter_delivery", size: "small", title: `Lamp ${id}`, pickup_area: "Scott", dropoff_area: "Lafayette",
  trip_miles: 7, miles_to_pickup: 4, take_home_cents: 405, open_until: "2026-12-20T18:00:00Z", latest_pickup_at: "2026-12-20T18:00:00Z", photo_path: null, ...over,
});
const filters = (over: Record<string, unknown> = {}) => ({
  filteredJobs: [], nearbyJobs: [], hasFilters: false, sortBy: "newest", userLoc: null, nearbyMiles: null, nearbyApplied: false, nearbyUnavailable: false,
  selectedCategory: null, locationFilter: "", boostedOnly: false, mapFilter: {}, searchQuery: "", activeFilterCount: 0, clearFilters: vi.fn(), setLocationFilter: vi.fn(), ...over,
});
const jobs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `job-${i}`, title: `Job ${i}`, category: "yard_work", created_at: "2026-12-01T00:00:00Z", budget: 50 }));

async function showFeed(f = filters(), over: Record<string, unknown> = {}) {
  const { BrowseTasksFeed } = await import("@/components/dashboard/BrowseTasksFeed");
  const noop = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = {
    view: "list", density: "comfortable", filters: f, user: { id: "u1" }, allJobs: f.filteredJobs, loadError: false, offline: false, refresh: noop,
    recommendedJobs: [], recommendedLoading: false, effectiveFee: 10, handleApplyRequest: noop, handleDismissRequest: noop, handleToggleSave: noop,
    expandedCardId: null, setExpandedCardId: noop, savedJobIds: new Set(), setReportJobId: noop, setDetailJob: noop, containerRef: { current: null },
    pullDistance: 0, refreshing: false, isPulling: false, loadMoreRef: { current: null }, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: noop, ...over,
  };
  render(<QueryClientProvider client={qc}><MemoryRouter><BrowseTasksFeed {...(props as unknown as Parameters<typeof BrowseTasksFeed>[0])} /></MemoryRouter></QueryClientProvider>);
  return qc;
}
const group = () => document.querySelector("[data-jobs-deliveries]");
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)); });

beforeEach(() => { Object.assign(state, { open: [task("a")], fail: false, asked: [], chunk: "ok", feeKnown: true }); vi.resetModules(); });
afterEach(() => { cleanup(); __resetLangForTests(); window.history.replaceState(null, "", "/"); });

describe("OWN-6: which deliveries a Jobs filter keeps", () => {
  const f = (over: Partial<JobsBoardFilters>) => filters(over) as unknown as JobsBoardFilters;
  it("no filter, the search words, the distance and delivery's own category can show one; nothing else can", () => {
    expect(deliveriesFitFilters(f({}), false)).toBe(true);
    expect(deliveriesFitFilters(f({ searchQuery: "lamp", activeFilterCount: 1 }), false)).toBe(true);
    expect(deliveriesFitFilters(f({ nearbyMiles: 10, nearbyApplied: true, activeFilterCount: 1 }), false)).toBe(true);
    expect(deliveriesFitFilters(f({ selectedCategory: "moving_errands", activeFilterCount: 1 }), false)).toBe(true);
    expect(deliveriesFitFilters(f({ selectedCategory: "yard_work", activeFilterCount: 1 }), false)).toBe(false);
    // Urgent, boosted, a day, a price, my hours or a parish: one more filter on than a delivery can answer.
    expect(deliveriesFitFilters(f({ activeFilterCount: 1 }), false)).toBe(false);
    expect(deliveriesFitFilters(f({ searchQuery: "lamp", activeFilterCount: 2 }), false)).toBe(false);
    expect(deliveriesFitFilters(f({}), true)).toBe(false);
  });
  it("search reads the title, the areas and the word delivery; distance is to the pickup", () => {
    const all = [task("a"), task("b", { title: "Desk", pickup_area: "Houma", miles_to_pickup: 60 }), task("c", { title: "Rug", miles_to_pickup: null })];
    const ids = (over: Partial<JobsBoardFilters>) => deliveriesForJobs(all, f(over)).map((t) => t.task_id);
    expect(ids({})).toEqual(["a", "b", "c"]);
    expect(ids({ searchQuery: "houma" })).toEqual(["b"]);
    expect(ids({ searchQuery: "Lamp" })).toEqual(["a"]);
    expect(ids({ searchQuery: "delivery" })).toEqual(["a", "b", "c"]);
    expect(ids({ searchQuery: "mow" })).toEqual([]);
    expect(ids({ nearbyMiles: 10, nearbyApplied: true })).toEqual(["a"]);
  });
});

describe("OWN-6: the deliveries on the Jobs list", () => {
  it("a card says it is a delivery, area to area, the size and the take-home, and opens the Deliver tab on it", async () => {
    await showFeed(filters({ filteredJobs: jobs(2) }));
    const card = await screen.findByRole("link", { name: /Lamp a/ });
    expect(card.textContent).toContain("Delivery");
    expect(card.textContent).toContain("Scott to Lafayette · Fits in a car");
    // FTUD-114: the pickup day and the trip's miles show before a tap (2026-12-20 18:00Z is Sunday noon in Louisiana).
    // @mutate src/components/dashboard/JobsDeliveries.tsx | <span className="block text-ds-12 text-muted-foreground" data-jobs-delivery-by="">{pickupByLine(t.latest_pickup_at, t.trip_miles)}</span> | 
    expect(card.querySelector("[data-jobs-delivery-by]")?.textContent).toBe("Pick up by Sun · 7 mi");
    expect(card.querySelector("[data-jobs-delivery-pay]")?.textContent).toBe("Your pay $4.05");
    expect(card.getAttribute("href")).toBe("/declutter?tab=deliver&task=a");
    // No way to take it here.
    expect(group()!.querySelector("button")).toBeNull();
  });

  it("sits after the first four jobs, or under the last job and above the end card", async () => {
    const order = () => [...document.querySelectorAll("[data-job],[data-jobs-deliveries]")].map((e) => e.getAttribute("data-job") ?? "DELIVERIES");
    await showFeed(filters({ filteredJobs: jobs(6) }));
    await waitFor(() => expect(order()).toEqual(["job-0", "job-1", "job-2", "job-3", "DELIVERIES", "job-4", "job-5"]));
    cleanup();
    await showFeed(filters({ filteredJobs: jobs(2) }));
    await waitFor(() => expect(order()).toEqual(["job-0", "job-1", "DELIVERIES"]));
    expect(group()!.compareDocumentPosition(screen.getByText("END")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    await showFeed(filters({ filteredJobs: jobs(2) }), { density: "compact" });
    await waitFor(() => expect(order()).toEqual(["job-0", "job-1", "DELIVERIES"]));
  });

  it("no jobs: the deliveries show, and the empty words still say there are no JOBS", async () => {
    await showFeed();
    await waitFor(() => expect(group()).toBeTruthy());
    expect(screen.getByText("No open jobs right now.")).toBeTruthy();
  });

  it("a filter no delivery can answer, only saved jobs, and signed out: not even read", async () => {
    // Control: with no filter the read happens inside the same wait, so an empty list below is not a slow import.
    await showFeed(filters({ filteredJobs: jobs(2) }));
    await settle();
    expect(state.asked.length).toBe(1);
    cleanup();
    state.asked = [];
    await showFeed(filters({ filteredJobs: jobs(2), activeFilterCount: 1, urgentOnly: true }));
    await settle();
    cleanup();
    await showFeed(filters({ filteredJobs: jobs(2) }), { savedOnly: true, savedJobIds: new Set(["job-0", "job-1"]) });
    cleanup();
    await showFeed(filters({ filteredJobs: jobs(2) }), { user: null });
    await settle();
    expect(document.querySelectorAll("[data-job]").length).toBe(2);
    expect(state.asked).toEqual([]);
  });

  it("a search narrows the group the same as the jobs", async () => {
    state.open = [task("a"), task("b", { title: "Desk" })];
    await showFeed(filters({ filteredJobs: jobs(1), searchQuery: "desk", activeFilterCount: 1 }));
    await screen.findByRole("link", { name: /Desk/ });
    expect(screen.queryByRole("link", { name: /Lamp a/ })).toBeNull();
  });

  it("a failed read, a refusal, none open, or code that will not load: the jobs alone, and no error words", async () => {
    for (const set of [{ fail: true }, { open: [] }, { chunk: "gone" as const }]) {
      Object.assign(state, { open: [task("a")], fail: false, chunk: "ok" }, set);
      vi.resetModules();
      await showFeed(filters({ filteredJobs: jobs(2) }));
      await settle();
      expect(document.querySelectorAll("[data-job]").length).toBe(2);
      expect(group()).toBeNull();
      expect(document.body.textContent).not.toMatch(/Can't load|went wrong|Try again/i);
      cleanup();
    }
  });

  it("one that was taken leaves the list with the Deliver tab's own refresh", async () => {
    const qc = await showFeed(filters({ filteredJobs: jobs(2) }));
    await waitFor(() => expect(group()).toBeTruthy());
    state.open = [];
    act(() => invalidateTasks(qc));
    await waitForElementToBeRemoved(() => group());
  });

  it("shows three, then a link to the rest; no pay figure until the setup fee is known", async () => {
    state.open = ["a", "b", "c", "d"].map((id) => task(id));
    state.feeKnown = false;
    await showFeed(filters({ filteredJobs: jobs(2) }));
    const all = await screen.findByRole("link", { name: "See all 4 deliveries" });
    expect(all.getAttribute("href")).toBe("/declutter?tab=deliver");
    expect(document.querySelectorAll("[data-jobs-delivery]").length).toBe(3);
    expect(document.querySelector("[data-jobs-delivery-pay]")).toBeNull();
  });

  it("reads in Spanish", async () => {
    const lang = await import("@/lib/i18n/language");
    lang.setLang("es");
    await lang.ensureLangLoaded();
    state.open = [task("a", { size: "xl" })];
    await showFeed(filters({ filteredJobs: jobs(2) }));
    await waitFor(() => expect(group()).toBeTruthy());
    expect(group()!.textContent).toContain("Entregas que puede tomar");
    expect(group()!.textContent).toContain("EntregaLamp aScott a Lafayette · Necesita camioneta y dos personas");
    lang.__resetLangForTests();
  });
});

describe("OWN-6: the Deliver tab opens on the delivery that was tapped", () => {
  it("scrolls to that card only", async () => {
    setLang("en");
    await ensureLangLoaded();
    window.history.replaceState(null, "", "/declutter?tab=deliver&task=b");
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent ?? ""); };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ul><OpenTaskRow t={task("a")} /><OpenTaskRow t={task("b")} /></ul></MemoryRouter></QueryClientProvider>);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("Lamp b");
  });
});
