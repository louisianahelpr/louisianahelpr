/**
 * OWNER REQUEST 11-14: new members saw Home once and left (prod, 14 days: 37 new members, 18 only ever loaded /home,
 * 5 opened Jobs and all 5 applied, none posted a job). Three parts, each red on the code before it:
 *   1. a new member's Home leads with real things near them (jobs, items for sale) and big starting actions;
 *   2. a Get started guide worded from the old start picks (the picker is gone since 11-24, C11), ticking itself from real rows, hideable;
 *   3. the Help tour points at today's chrome (dock Home/Jobs/Declutter, the top row's Messages, Create), finds
 *      each mark by path, never by words, and says "Home", never "Dashboard".
 *
 * @mutate src/components/tour/ShortTour.tsx |   messages: ['[data-testid="top-bar-inbox"]', '[data-sidebar-item="/messages"]'], |   messages: ['nav[aria-label="Bottom navigation"] button[aria-label$="Messages"]', '[data-sidebar-item="/messages"]'],
 * @mutate src/lib/i18n/enNewMember.ts |   "home.tour.home": "Home shows what needs you, and what's new near you", |   "home.tour.home": "Dashboard shows what needs you",
 * @mutate src/components/tour/ShortTour.tsx |   const declutterFirst = sells && (sell \|\| deal) && !earn && !hire; |   const declutterFirst = false;
 * @mutate src/components/tour/ShortTour.tsx |   return { left: centred, width: w, top: rect.top + rect.height + 16 }; |   return { left: rect.right + 16, top: rect.top, width: 320 };
 * @mutate src/components/tour/startPicks.ts |     if (Array.isArray(parsed)) picks = ALL.filter((p) => parsed.includes(p)); |     if (Array.isArray(parsed)) picks = parsed as StartPick[];
 * @mutate src/components/mobileNav/TabButton.tsx |     data-dock-tab={dockPath} | data-dock-x={dockPath}
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   apply: (f) => f.applied, |   apply: () => false,
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (steps.every((s) => s.done)) return null; |   void steps;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   const shown = !!userId && !state?.dismissed && (fresh \|\| recent); |   const shown = !!userId && (fresh \|\| recent);
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx |           .neq("seller_id", userId!) |           .neq("seller_id", "")
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx | ordered.filter((s) => cover.has(s.item.id)) | ordered
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx | const open = (rows ?? []).filter((r) => !blocked.has(r.seller_id)); | const open = rows ?? [];
 * @mutate src/pages/home/homeDashboard/NewMemberHome.tsx | const ForSaleNearYou = lazy(() => import("./ForSaleNearYou")); | import ForSaleNearYouNow from "./ForSaleNearYou";\nconst ForSaleNearYou = ForSaleNearYouNow;
 * Owner 2026-11-17 (signed-in tweaks, item 4): a quiet day (nothing needs you, nothing booked) shows "Near you" under
 * Coming up: up to 3 jobs and up to 4 items, from the same reads and rows, after the page settles.
 * @mutate src/pages/home/homeDashboard/NewMemberHome.tsx | <ForSaleNearYou userId={userId} max={4} /> | <ForSaleNearYou userId={userId} />
 * @mutate src/pages/home/HomeDashboard.tsx |             {nearYouDay && pageSettled && <NearYouBlock userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} appliedJobIds={summary.appliedJobIds} />} |             {nearYouDay && <NearYouBlock userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} appliedJobIds={summary.appliedJobIds} />}
 * @mutate src/pages/home/HomeDashboard.tsx | const nearYouDay = !welcome && firstJob !== null && !firstJobShown; | const nearYouDay = !welcome && firstJob !== null;
 * @mutate src/pages/home/HomeDashboard.tsx |             {welcome ? <NewMemberHome userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} guide={guide(true)} /> : ( |             {welcome ? null : (
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

/** Per-table answers for the mocked client; every chained filter is recorded. */
const db = vi.hoisted(() => ({
  counts: {} as Record<string, number>,
  rows: {} as Record<string, unknown[]>,
  calls: [] as { table: string; op: string; args: unknown[] }[],
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "neq", "in", "order", "limit", "or", "is"]) {
      c[op] = (...args: unknown[]) => { db.calls.push({ table, op, args }); return c; };
    }
    c.then = (ok: (v: unknown) => unknown) =>
      Promise.resolve({ data: db.rows[table] ?? [], count: db.counts[table] ?? 0, error: null }).then(ok);
    return c;
  };
  const storage = { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://photos.test/${p}` } }) }) };
  return { supabase: { from: (t: string) => chain(t), rpc: (fn: string) => Promise.resolve({ data: db.rows[`rpc:${fn}`] ?? [], error: null }), storage } };
});
const ageGate = vi.hoisted(() => ({ underAge: false, explain: vi.fn() }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: ageGate.explain, gate: (_k: string, go: () => void) => go, gatedProps: () => ({}) }),
}));
vi.mock("@/lib/haptics", () => { const n = () => {}; return { hapticLight: n, hapticMedium: n, hapticSuccess: n }; });

import { TARGETS, coachCardPosition, tourSteps } from "@/components/tour/ShortTour";
import { TabButton } from "@/components/mobileNav/TabButton";
import { readStartPicks } from "@/components/tour/startPicks";
import { GetStartedGuide, getStartedKey, guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import ForSaleNearYou from "@/pages/home/homeDashboard/ForSaleNearYou";
import { NearYouBlock, NewMemberHome } from "@/pages/home/homeDashboard/NewMemberHome";

const src = (f: string) => blankComments(readFileSync(f, "utf8"));
function Where() {
  return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
}
function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/home"]}>
        <Routes><Route path="*" element={<>{children}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  db.counts = {};
  db.rows = {};
  db.calls = [];
  localStorage.clear();
});
afterEach(cleanup);

describe("3. the Help tour points at today's chrome (owner 11-14)", () => {
  it("every mark is found by path or test id: dock tabs, the top row's Messages, Create; never the old bottom-bar Messages", () => {
    const all = Object.values(TARGETS).flat();
    expect(all.length).toBeGreaterThan(8);
    for (const sel of all) expect(sel, sel).not.toMatch(/aria-label/);
    expect(TARGETS.messages[0]).toBe('[data-testid="top-bar-inbox"]'); // the Inbox icon (owner 11-15)
    expect(TARGETS.home[0]).toBe('[data-dock-tab="/home"]');
    expect(TARGETS.jobs[0]).toBe('[data-dock-tab="/jobs"]');
    expect(TARGETS.declutter[0]).toBe('[data-dock-tab="/declutter"]');
    expect(TARGETS.shops).toEqual(['[data-dock-tab="/shops"]', '[data-sidebar-item="/shops"]']);
    // The chrome really carries those hooks.
    expect(src("src/components/sections/AppTopBar.tsx")).toContain("<TopBarInbox />");
    expect(src("src/components/inbox/InboxButton.tsx")).toContain('data-testid="top-bar-inbox"');
    expect(src("src/components/MobileNav.tsx")).toContain("dockPath={path}");
    expect(src("src/components/DesktopSidebarNav.tsx")).toContain('"data-sidebar-item": path');
    render(<nav><TabButton onTap={() => {}} onPrefetch={() => {}} ariaLabel="Trabajos" dockPath="/jobs" ariaCurrent={undefined} className="">x</TabButton></nav>);
    expect(document.querySelector(TARGETS.jobs[0])).not.toBeNull();
  });

  it("says Home, never Dashboard, and points at Jobs and Declutter, the picked section first", () => {
    const none = tourSteps([], true);
    expect(none.map((s) => s.target)).toEqual(["home", "jobs", "declutter", "create", "messages"]);
    expect(none.map((s) => s.text).join(" ")).not.toMatch(/Dashboard/);
    expect(none[0].text).toMatch(/^Home /);
    expect(tourSteps(["sell"], true).map((s) => s.target)).toEqual(["home", "declutter", "jobs", "create", "messages"]);
    expect(tourSteps(["deal"], true)[1].text).toBe("Find deals from your neighbors here");
    expect(tourSteps(["earn"], true)[1].text).toBe("Find jobs near you and apply here");
    // Declutter closed: never a mark for it.
    expect(tourSteps(["sell"], false).map((s) => s.target)).toEqual(["home", "jobs", "create", "messages"]);
    // SHO-010: Shops, once it is listed for the member, has its own mark after Declutter's and Create names it too.
    const shops = tourSteps([], true, false, true);
    expect(shops.map((s) => s.target)).toEqual(["home", "jobs", "declutter", "shops", "create", "messages"]);
    expect(shops[3].text).toBe("Order from local shops, or open your own, here");
    expect(shops[4].text).toBe("Post a job, sell an item or open a shop");
    // Phone: Money and settings under the photo; desktop: under You.
    expect(none[4].text).toContain("your photo");
    expect(tourSteps([], true, true)[4].text).toContain("under You");
  });

  it("a mark on the phone's top row puts its card below it, inside a 390 screen", () => {
    const top = { top: 10, left: 290, right: 334, width: 44, height: 44 };
    const p = coachCardPosition(top, 390, 844) as { left: number; width: number; top: number };
    expect(p.top).toBeGreaterThan(54);
    expect(p.left).toBeGreaterThanOrEqual(16);
    expect(p.left + p.width).toBeLessThanOrEqual(390 - 16);
    // The desktop rail still gets its card beside the row.
    const rail = coachCardPosition({ top: 200, left: 12, right: 236, width: 224, height: 44 }, 1440, 900) as { left: number };
    expect(rail.left).toBe(252);
  });

  it("picks a member made before the picker went are still read back, in order, junk dropped", () => {
    localStorage.setItem("helpr_first_run_picks_u1", JSON.stringify(["sell", "bogus", "earn"]));
    expect(readStartPicks("u1")).toEqual(["earn", "sell"]);
    expect(readStartPicks(undefined)).toEqual([]);
  });
});

describe("2. Get started guide (owner 11-14)", () => {
  it("is worded from the picks, the picked steps first, photo and alerts after", () => {
    expect(guideSteps(["hire"], true)).toEqual(["post", "photo"]);
    // FTU-0074 (fix queue 12-03): "Pick what you can do" right after "Apply to your first job".
    // FTU-0073: alerts are on by default, so the alerts step is only for a member who turned them off.
    expect(guideSteps(["earn"], true)).toEqual(["apply", "skills", "photo"]);
    expect(guideSteps(["earn"], true, true)).toEqual(["apply", "skills", "photo", "alerts"]);
    expect(guideSteps(["hire"], true, true)).toEqual(["post", "photo"]);
    expect(guideSteps(["sell", "deal"], true)).toEqual(["list", "save", "photo"]);
    expect(guideSteps([], true)).toEqual(["apply", "skills", "list", "post", "photo"]);
    expect(guideSteps([], true, true)).toEqual(["apply", "skills", "list", "post", "photo", "alerts"]);
    expect(guideSteps(["sell"], false)).toEqual(["apply", "skills", "post", "photo"]);
  });

  it("ticks steps from real rows, each row goes straight there, Hide puts it away, all done hides it", async () => {
    db.counts = { applications: 1, jobs: 0, declutter_items: 0, declutter_watchlist: 0 };
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("Get started");
    expect(card.textContent).toContain("1 of 5"); // applied; alerts on by default, so no alerts step (FTU-0073); skills is a step (FTU-0074)
    expect(card.querySelector('[data-checklist-step="apply"]')?.hasAttribute("data-done")).toBe(true);
    expect(card.querySelector('[data-checklist-step="list"]')?.hasAttribute("data-done")).toBe(false);
    // Reads only the member's own rows, a listed item never a draft.
    expect(db.calls).toContainEqual({ table: "applications", op: "eq", args: ["helper_id", "u1"] });
    expect(db.calls).toContainEqual({ table: "declutter_items", op: "neq", args: ["status", "draft"] });
    fireEvent.click(card.querySelector('[data-checklist-step="list"]')!);
    expect(screen.getByTestId("where").textContent).toMatch(/^\/declutter\/sell/);
    fireEvent.click(screen.getByText("Hide"));
    expect(screen.queryByTestId("get-started")).toBeNull();
    expect(JSON.parse(localStorage.getItem(getStartedKey("u1"))!).dismissed).toBe(true);
    cleanup();
    // Hidden stays hidden, even on the new-member block.
    render(wrap(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    // Settle past the reads (a waitFor on absence passes on the first paint and proves nothing).
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("get-started")).toBeNull();
  });

  it("goes when every step is done, and never shows for a member who never had the new-member block", async () => {
    db.counts = { applications: 1, jobs: 1, declutter_items: 1, declutter_watchlist: 1 };
    const { container } = render(wrap(<GetStartedGuide userId="u2" fresh declutterOpen hasPhoto hasSkills alertsOff={false} />));
    // Wait for the DATA (the last count read is made), then let it settle, then assert the absence.
    await waitFor(() => expect(db.calls.some((c) => c.table === "declutter_watchlist" && c.args[1] === "u2")).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-get-started-loading]")).toBeNull();
    expect(screen.queryByTestId("get-started")).toBeNull();
    cleanup();
    db.counts = {};
    render(wrap(<GetStartedGuide userId="u3" fresh={false} declutterOpen hasPhoto={false} alertsOff={false} />));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("get-started")).toBeNull();
  });
});

describe("1. a new member's Home leads with real things near them (owner 11-14)", () => {
  it("For sale near you: real live listings, never the member's own; nothing near draws nothing", async () => {
    db.rows = {
      declutter_items: [
        { id: "i1", seller_id: "s1", status: "live", title: "Oak rocking chair", category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 4000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: "2026-11-13" },
        { id: "i3", seller_id: "s-blocked", status: "live", title: "From someone blocked", category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 2000, current_price_cents: 2000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: "2026-11-13" },
        { id: "i2", seller_id: "s2", status: "live", title: "Photo not known yet", category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 1000, current_price_cents: 1000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: "2026-11-12" },
      ],
      // Every listing has a photo (posting requires one); the strip shows only listings whose photo is known.
      declutter_item_photos: [{ item_id: "i1", storage_path: "s1/i1/a.jpg", position: 0 }, { item_id: "i3", storage_path: "sb/i3/a.jpg", position: 0 }],
      // Review finding 4: a block hides the seller's listings (the server's list since SEC-07, 20261226052633).
      "rpc:my_closed_chat_partners": ["s-blocked"],
    };
    render(wrap(<ForSaleNearYou userId="me" />));
    // FTU-0069 (fix queue Q3-05): no place known here, so the row is "New on Declutter", never "near you".
    expect(await screen.findByText("New on Declutter")).toBeTruthy();
    expect(screen.getByText("Oak rocking chair")).toBeTruthy();
    expect(document.querySelector('a[href="/declutter/item/i1"]')).not.toBeNull();
    // Owner 11-27 ("One price, fee included"): $40 shows as the buyer's total, $42.70.
    expect(screen.getByText("$42.70")).toBeTruthy();
    expect(screen.queryByText("Photo not known yet")).toBeNull();
    expect(screen.queryByText("From someone blocked")).toBeNull();
    expect(document.querySelector('a[href="/declutter/item/i1"] img')?.getAttribute("src")).toContain("s1/i1/a.jpg");
    expect(db.calls).toContainEqual({ table: "declutter_items", op: "neq", args: ["seller_id", "me"] });
    expect(db.calls).toContainEqual({ table: "declutter_items", op: "eq", args: ["status", "live"] });
    cleanup();
    db.rows = {};
    const { container } = render(wrap(<ForSaleNearYou userId="me" />));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-home-for-sale]")).toBeNull();
  });

  it("NewMemberHome mounts the guide and the items strip, and no welcome card (vacuity: rendered as a whole)", async () => {
    db.rows = {
      declutter_items: [
        { id: "i1", seller_id: "s1", status: "live", title: "Oak rocking chair", category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 4000, current_price_cents: 4000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: "2026-11-13" },
      ],
      declutter_item_photos: [{ item_id: "i1", storage_path: "s1/i1/a.jpg", position: 0 }],
    };
    render(wrap(<NewMemberHome userId="me" sell guide={<p data-testid="guide-slot">guide</p>} />));
    expect(screen.queryByTestId("home-welcome")).toBeNull();
    expect(screen.queryByText("What brings you here?")).toBeNull();
    expect(screen.getByTestId("guide-slot")).toBeTruthy();
    // The lazy strip arrives on its own.
    expect(await screen.findByText("Oak rocking chair")).toBeTruthy();
    cleanup();
    db.rows = {};
    // Not selling: no items strip.
    render(wrap(<NewMemberHome userId="me" sell={false} guide={null} />));
    expect(screen.getByTestId("new-member-home")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-home-for-sale]")).toBeNull();
  });

  it("Home swaps the new-member block in (guide, jobs near, items for sale), the items strip loaded on its own", () => {
    const home = src("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain("{welcome ? <NewMemberHome userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} guide={guide(true)} /> : (");
    expect(home).toContain("{!welcome && !posterCardShows && guide(false)}"); // FTU-0075: one checklist, never two
    expect(home).toContain("withGuide={welcome}");
    const nm = src("src/pages/home/homeDashboard/NewMemberHome.tsx");
    expect(nm).toContain('const ForSaleNearYou = lazy(() => import("./ForSaleNearYou"));');
    expect(nm).not.toMatch(/^import .*ForSaleNearYou/m);
    // FTU-0070 (fix queue Q3-05): with fewer than three open jobs the items strip comes before the jobs strip.
    expect(nm).toMatch(/className="flex flex-col gap-section">\s*\{guide\}\s*\{fewJobs && forSale\}[\s\S]*<JobsNearYouList[\s\S]*\{!fewJobs && forSale\}/);
    expect(nm).not.toContain("WelcomeCard");
  });
});

describe("Home's quiet day: Near you under Coming up (owner 11-17, item 4)", () => {
  it("NearYouBlock: up to 3 open jobs and up to 4 items for sale, from the existing reads", async () => {
    db.rows = {
      "rpc:get_ranked_open_jobs": [1, 2, 3, 4, 5].map((n) => ({ id: `j${n}`, title: `Job number ${n}`, budget: 50, pricing_mode: "set_price", location: "Lafayette, LA", helpers_needed: 1 })),
      declutter_items: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `i${n}`, seller_id: "s1", status: "live", title: `Item number ${n}`, category: "furniture", condition_stars: 4, delivery_size: "small", price_cents: 1000, current_price_cents: 1000, area_label: "Mid City", area_lat: 30.45, area_lng: -91.15, live_at: `2026-11-1${n}` })),
      declutter_item_photos: [1, 2, 3, 4, 5, 6].map((n) => ({ item_id: `i${n}`, storage_path: `s1/i${n}/a.jpg`, position: 0 })),
    };
    const { container } = render(wrap(<NearYouBlock userId="me" sell />));
    expect(await screen.findByText("Job number 1")).toBeTruthy();
    expect((await screen.findAllByText(/Item number/)).length).toBeGreaterThan(0);
    const jobs = container.querySelectorAll("[data-home-jobs-near] button");
    expect(jobs.length).toBeGreaterThan(0);
    expect(screen.queryByText("Job number 4")).toBeNull();
    const items = container.querySelectorAll("[data-home-for-sale] li");
    expect(items.length).toBe(4);
  });

  it("Home draws it on every settled day (owner polish 11-20; was quiet days only), after the page settles, from the new-member chunk", () => {
    const home = src("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain("const NearYouBlock = newMemberBlock((m) => m.NearYouBlock);");
    expect(home).toContain("{nearYouDay && pageSettled && <NearYouBlock userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} appliedJobIds={summary.appliedJobIds} />}");
    // Not for a new member (their own blocks list what is near them), once that read has answered.
    expect(home).toContain("const firstJobShown = !!firstJob?.isNew && !summary.usesDeclutter && !summary.declutterPending;");
    expect(home).toContain("const nearYouDay = !welcome && firstJob !== null && !firstJobShown;");
    expect(home).not.toMatch(/^import .*NewMemberHome/m);
  });
});
