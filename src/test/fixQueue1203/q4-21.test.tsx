/**
 * Fix queue 1203, Q4-21 (Jobs: HomeDashboard, FirstJobHome, useSaveJob). One test per finding, named by its id.
 * Findings: First-time user audit 1203/visual-findings.json (V-) and full-audit-findings-from-journal.json (FTU-).
 *
 * @mutate src/pages/home/homeDashboard/FirstJobHome.tsx |   return total > NEAR_SHOWN ? tr("home.fj.nearOf", { shown: NEAR_SHOWN, n }) : n; |   return n;
 * @mutate src/pages/home/homeDashboard/FirstJobHome.tsx |   return jobs.some((j) => !!j.distance_band && NEAR_BANDS.has(j.distance_band)) ? tr("home.fj.near") : tr("home.fj.nearLa"); |   return tr("home.fj.near");
 * @mutate src/pages/home/homeDashboard/comingUp.ts |   return day.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }); |   return day.toLocaleDateString(locale(), days < 7 ? { weekday: "short" } : { weekday: "short", month: "short", day: "numeric" });
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx | cents === 0 \|\| kind === "held" ? | cents === 0 ?
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx | .filter(({ item }) => !failedIds.has(item.id)) | .filter(() => true)
 * @mutate src/pages/home/homeDashboard/comingUp.ts | !ids.has(r.id) && | true &&
 * @mutate src/pages/home/homeDashboard/HomeMoreRows.tsx | .filter((r) => !skipJobId \|\| r.id !== `job-${skipJobId}`) | .filter(() => true)
 * @mutate src/pages/home/homeDashboard/homeFirstExtras.tsx | t("home.seeMore", { n: rest }) | t("home.seeAll", { n: rest })
 * @mutate src/pages/home/useSaveJob.ts |       if (!vars.saved) return; |       return;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (apply >= 0) out.splice(apply + 1, 0, "skills"); |   if (apply < -1) out.splice(apply + 1, 0, "skills");
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent, renderHook, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const loc = vi.hoisted(() => ({ current: null as { lat: number; lng: number } | null }));
vi.mock("@/lib/toast", () => ({ successToast: toasts.success, errorToast: toasts.error }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useUserLocation", () => ({ getCachedUserLocation: () => loc.current }));
vi.mock("@/components/mobileNav/useRecentConversationsPreview", () => ({ useRecentConversationsPreview: () => ({ recent: [] }) }));
const sale = vi.hoisted(() => ({
  items: [] as { id: string; title: string; seller_id: string; category: string; current_price_cents: number; area_label: string | null }[],
}));
vi.mock("@/lib/declutter/myReads", () => ({ readItems: () => Promise.resolve(sale.items) }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: () => Promise.resolve(new Set<string>()) }));
vi.mock("@/lib/declutter/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/api")>()),
  fetchPhotos: (ids: string[]) => Promise.resolve(ids.map((id) => ({ item_id: id, storage_path: `p/${id}.jpg` }))),
  photoCardUrl: (path: string) => `https://photos.test/${path}`,
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "delete", "order", "limit", "neq", "or", "in"]) chain[k] = () => chain;
  chain.upsert = () => Promise.resolve({ error: null });
  chain.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r);
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: [], error: null }) } };
});

import { nearCount, nearHeading, FirstJobHome, JobsNearYouList } from "@/pages/home/homeDashboard/FirstJobHome";
import { comingUpDay, notInNeedsYou, type ComingUpItem } from "@/pages/home/homeDashboard/comingUp";
import ForSaleNearYou from "@/pages/home/homeDashboard/ForSaleNearYou";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";
import HomeMoreRows from "@/pages/home/homeDashboard/HomeMoreRows";
import { NeedsYouList } from "@/pages/home/homeDashboard/homeFirstExtras";
import { guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import { useSaveJob } from "@/pages/home/useSaveJob";
import { SavedOnlyState } from "@/components/dashboard/SavedOnlyState";
import { welcomeJobsNear, WELCOME_COPY } from "../../../supabase/functions/_shared/welcomeEmail";
import { enHome } from "@/lib/i18n/enHome";
import { esHome } from "@/lib/i18n/esHome";
import { es } from "@/lib/i18n/es";
import { enHomeMore } from "@/lib/i18n/enHomeMore";
import { enNewMember } from "@/lib/i18n/enNewMember";
import { esNewMember } from "@/lib/i18n/esNewMember";
import { enMoneyTiles } from "@/lib/i18n/enMoneyTiles";
import { esMoneyTiles } from "@/lib/i18n/esMoneyTiles";

const ROOT = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const HOME = () => src("src/pages/home/HomeDashboard.tsx");

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);

beforeEach(() => {
  toasts.success.mockReset();
  loc.current = null;
});
afterEach(cleanup);

describe("Q4-21: Home, the first-job Home and saving a job", () => {
  it("V-078: the Jobs near you count says how many rows show out of how many, never a bare 4 over 3 rows", () => {
    expect(nearCount(4)).toBe("3 of 4");
    expect(nearCount(12)).toBe("3 of 12");
    expect(nearCount(20)).toBe("3 of 20+");
    expect(nearCount(3)).toBe("3");
    expect(nearCount(1)).toBe("1");
    expect(src("src/pages/home/homeDashboard/FirstJobHome.tsx")).toContain("{heading} · {nearCount(jobs.length)}");
    expect(esHome["home.fj.nearOf"]).toBe("{shown} de {n}");
  });

  it("V-079: the section chips' lines are short, stack full width on a phone, and Your sections is explained", () => {
    expect(enHome["home.c.openNear"]).toBe("{n} near you");
    expect(enHome["home.c.itemsNear"]).toBe("{n} for sale");
    expect(enHome["home.c.itemNear"]).toBe("{n} for sale");
    expect(esHome["home.c.itemsNear"]).toBe("{n} en venta");
    const home = HOME();
    expect(home).toContain('data-section-chips="" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1"');
    expect(home).not.toContain('data-section-chips="" className="grid grid-cols-2 gap-2"');
    expect(home).toContain('{t("home.sectionsHint")}');
    expect(enHome["home.sectionsHint"]).toBe("Pick which parts of Louisiana Helpr show here.");
    expect(esHome["home.sectionsHint"]).toBeTruthy();
  });

  it("V-080: a Coming up day past tomorrow carries its date, and the desktop row is one when column", () => {
    const now = new Date(2026, 11, 3, 10).getTime(); // Thu Dec 3
    expect(comingUpDay(new Date(2026, 11, 5), now)).toBe("Sat, Dec 5");
    expect(comingUpDay(new Date(2026, 11, 8), now)).toBe("Tue, Dec 8");
    expect(comingUpDay(new Date(2026, 11, 4), now)).toBe("Tomorrow");
    const home = HOME();
    expect(home).toContain('return [c.day, c.time].filter(Boolean).join(" · ");');
    expect(home).toContain("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4");
    expect(home).not.toContain("grid-cols-[6.5rem_4.5rem_minmax(0,1fr)_auto]");
    expect(home).toContain("<span data-coming-up-when");
  });

  it("V-080: a Coming up row already under Needs you (same to-do id, or the waiting job) is not repeated", () => {
    const row = (id: string, to: string): ComingUpItem => ({ id, section: "jobs", role: "posted", title: id, at: 0, day: "Sat, Dec 5", time: null, to });
    const rows = [row("p-j1", "/jobs/j1"), row("a-x9", "/jobs/j2"), row("p-j3", "/jobs/j3")];
    expect(notInNeedsYou(rows, ["p-j1"], null)).toEqual({ rows: [rows[1], rows[2]], inNeedsYou: 1 });
    expect(notInNeedsYou(rows, [], "j2")).toEqual({ rows: [rows[0], rows[2]], inNeedsYou: 1 });
    expect(notInNeedsYou(rows, ["s-o1"], null)).toEqual({ rows, inNeedsYou: 0 });
    const sum = src("src/pages/home/homeDashboard/useHomeSummary.ts");
    expect(sum).toContain("const agenda = notInNeedsYou(upcoming, todos.map((td) => td.id), waiting?.jobId ?? null);");
    expect(sum).toContain("upcoming: agenda.rows.slice(0, COMING_UP_MAX),");
    expect(HOME()).toContain('summary.hasBookedJob || summary.upcomingInNeedsYou > 0 ? t("home.nothingElse")');
  });

  it("V-081: a sale tile whose photo fails drops out, four or fewer cards sit whole on desktop, more fade at the edge", () => {
    const f = src("src/pages/home/homeDashboard/ForSaleNearYou.tsx");
    expect(f).toContain("onError={() => onPhotoFailed(item.id)}");
    expect(f).not.toMatch(/\{!failed && \(\s*<img/);
    expect(f).toContain("const whole = shown.length <= 4;");
    expect(f).toContain("lg:grid lg:grid-cols-4 lg:overflow-visible");
    expect(f).toContain("[mask-image:linear-gradient(to_right,black_85%,transparent)]");
  });

  it("V-081: when every sale photo fails, the whole For sale near you strip goes (no heading over an empty row)", async () => {
    sale.items = ["i1", "i2", "i3"].map((id) => ({ id, title: `Lamp ${id}`, seller_id: "s1", category: "home", current_price_cents: 500, area_label: null }));
    const { container } = render(wrap(<ForSaleNearYou userId="u1" />));
    await waitFor(() => expect(container.querySelectorAll("[data-for-sale-tile] img").length).toBe(3));
    const imgs = Array.from(container.querySelectorAll("[data-for-sale-tile] img"));
    fireEvent.error(imgs[0]);
    expect(container.querySelector("[data-home-for-sale]")).not.toBeNull();
    expect(container.querySelectorAll("[data-for-sale-tile]").length).toBe(2);
    fireEvent.error(imgs[1]);
    fireEvent.error(imgs[2]);
    expect(container.querySelector("[data-home-for-sale]")).toBeNull();
    sale.items = [];
  });

  it("V-083: the held payment says who holds it and that it is safe, in neutral ink, with a lock", () => {
    const { container } = render(wrap(
      <HomeMoneyTiles placement="main" money={{ coming: null, held: { cents: 2606, jobs: 1, only: { title: "Mow the yard", helper: "Hallie H." } } }} />,
    ));
    const tile = container.querySelector('[data-money-tile="held"]')!;
    expect(tile.textContent).toContain("We're holding this safely for Mow the yard");
    expect(tile.textContent).toContain("Hallie H. gets paid after you confirm the job is done");
    expect(tile.textContent).not.toContain("Held for");
    expect((tile.querySelector("[data-money-amount]") as HTMLElement).style.color).toBe("hsl(var(--ink-deep))");
    expect(tile.querySelector("[data-money-lock]")).not.toBeNull();
    expect(esMoneyTiles["mt.holdingFor"]).toContain("{title}");
    expect(enMoneyTiles["mt.getsPaidAfter"]).toContain("{name}");
  });

  it("V-085 + FTU-0072: How paying works is a card with the section label, one plain line, and both sides' words", () => {
    const { container } = render(wrap(<FirstJobHome profile={null} alertsOff={false} withGuide />));
    const card = container.querySelector("[data-how-paid]")!;
    expect(card.tagName).toBe("SECTION");
    expect(card.className).toContain("liquid-glass p-card");
    const label = card.querySelector("h2")!;
    expect(label.textContent).toBe("How paying works");
    expect(label.className).toContain("uppercase tracking-[0.08em] text-muted-foreground");
    expect(card.textContent).toContain(enHome["home.fj.paysShort"]);
    expect(card.textContent).toContain("If you hire: pay by card and you're only charged when you hire a Helpr.");
    expect(card.textContent).toContain("it reaches your wallet 3 days after the job is approved");
    expect(card.textContent).not.toContain("Helpr account");
    expect(card.querySelector("details")!.open).toBe(false);
    expect(esHome["home.fj.howPays"]).toBe("Cómo funcionan los pagos");
  });

  it("FTU-0075: one checklist, the poster card under Needs you, and the waiting job not listed twice", async () => {
    const home = HOME();
    const needsYouEnd = home.indexOf("</section>\n            )}", home.indexOf('data-testid="next-up"'));
    const poster = home.indexOf("<PosterFirstJobCard userId={user?.id} />");
    const guide = home.indexOf("{!welcome && !posterCardShows && guide(false)}");
    const held = home.indexOf("{holdBelowNextUp && <HeldBlocksSkeleton />}");
    expect(needsYouEnd).toBeGreaterThan(0);
    expect(poster).toBeGreaterThan(needsYouEnd);
    expect(guide).toBeGreaterThan(poster);
    expect(held).toBeGreaterThan(guide);
    expect(home.match(/<PosterFirstJobCard /g)?.length).toBe(1);
    expect(home).toContain("skipJobId={summary.waiting?.jobId ?? null}");
    expect(enHomeMore["home.more.jobOpen"]).toBe("No applicants yet");

    const from = { postedJobs: [{ id: "j1", title: "Move a couch", status: "open", payment_status: "escrow" }, { id: "j2", title: "Rake leaves", status: "open", payment_status: "escrow" }], pendingApplicantCounts: {}, items: [] };
    const { container } = render(wrap(<HomeMoreRows user={null} from={from} skipJobId="j1" />));
    await waitFor(() => expect(container.querySelector("[data-home-active]")).not.toBeNull());
    expect(container.textContent).toContain("Rake leaves");
    expect(container.textContent).not.toContain("Move a couch");
    expect(container.textContent).toContain("No applicants yet");
  });

  it("FTU-0077: a failed to-do read shows the error card in Needs you, never You're all caught up", () => {
    const home = HOME();
    const failed = home.indexOf(") : summary.todosFailed ? (");
    const caught = home.indexOf('{t("home.caughtUp")}');
    expect(failed).toBeGreaterThan(0);
    expect(caught).toBeGreaterThan(failed);
    expect(home.slice(failed, caught)).toContain('title={t("home.todosFailed")}');
    expect(src("src/pages/home/homeDashboard/useHomeSummary.ts")).toContain("todosFailed: !!(posted.loadError || applied.loadError),");
    expect(enHome["home.todosFailed"]).toBe("We couldn't check your to-dos.");
    expect(esHome["home.todosFailed"]).toBeTruthy();
  });

  it("FTU-0080: See more says how many more, and the rest opens under Needs you, above Get started", () => {
    const Icon = () => null;
    const todo = (id: string) => ({ id, section: "jobs", title: `Do ${id}`, meta: "", action: "Go" }) as unknown as Parameters<typeof NeedsYouList>[0]["todos"][number];
    const { getByTestId } = render(wrap(
      <NeedsYouList todos={[todo("a"), todo("b"), todo("c")]} total={5} rest={2} open={false} onToggle={() => undefined} sectionOf={() => ({ Icon, label: "Jobs" })} onGo={() => undefined} />,
    ));
    expect(getByTestId("next-up-see-all").textContent).toBe("See 2 more");
    const home = HOME();
    expect(home.indexOf('data-testid="todo-list"')).toBeLessThan(home.indexOf("{!welcome && !posterCardShows && guide(false)}"));
    expect(esHome["home.seeMore"]).toBe("Ver {n} más");
  });

  it("FTU-0356: saving a job confirms it and offers the saved list; unsaving says nothing; the empty state says where the bookmark is", async () => {
    const onShowSaved = vi.fn();
    const qc = new QueryClient();
    const W = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    const { result } = renderHook(() => useSaveJob({ user: { id: "u1" } as never, savedJobIds: new Set(), setSavedJobIds: () => undefined, onShowSaved }), { wrapper: W });
    act(() => result.current.handleToggleSave("j1", true));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledTimes(1));
    const [title, opts] = toasts.success.mock.calls[0];
    expect(title).toBe("Saved");
    expect(opts.description).toBe("Find it in Filters › Saved jobs only.");
    expect(opts.action.label).toBe("See saved");
    opts.action.onClick();
    expect(onShowSaved).toHaveBeenCalledTimes(1);

    act(() => result.current.handleToggleSave("j1", false));
    await new Promise((r) => setTimeout(r, 20));
    expect(toasts.success).toHaveBeenCalledTimes(1);

    const { container } = render(wrap(<SavedOnlyState savedRead={{ failed: false, onRetry: () => undefined, retrying: false, total: 0 }} />));
    expect(container.textContent).toContain("Open a job and tap the bookmark at the top to keep it here.");
    expect(src("src/pages/home/Dashboard.tsx")).toContain("useSaveJob({ user, savedJobIds, setSavedJobIds, onShowSaved: showSaved })");
    // The Save toast's words moved with their English to enJobs (land #5144 bundle sizes); their Spanish is in es.ts.
    expect(es["home.seeSaved"]).toBe("Ver guardados");
  });

  it("FTU-0074: Get started has a Pick what you can do step right after Apply to your first job", () => {
    // Q4-22 FTU-0073: the alerts step is only for a member who turned alerts off (third argument).
    expect(guideSteps(["earn"], true, true)).toEqual(["apply", "skills", "photo", "alerts"]);
    expect(guideSteps([], true, true)).toEqual(["apply", "skills", "list", "post", "photo", "alerts"]);
    const g = src("src/pages/home/homeDashboard/GetStartedGuide.tsx");
    expect(g).toContain("skills: () => navigate(SKILLS_FOCUS_PATH),");
    expect(g).toContain("skills: (f) => f.skills,");
    expect(HOME()).toContain('hasSkills={!!(profile?.skills ?? "").trim()}');
    expect(enNewMember["home.gs.skills"]).toBe("Pick what you can do");
    expect(esNewMember["home.gs.skillsSub"]).toBeTruthy();
  });

  it("FTU-1740: far or unknown jobs are Open jobs in Louisiana, on Home and in the welcome email, and the bands go past 30 mi", () => {
    const far = [{ distance_band: "30+ mi" }, { distance_band: "100+ mi" }];
    const near = [{ distance_band: "100+ mi" }, { distance_band: "5-15 mi" }];
    expect(nearHeading(far)).toBe("Open jobs in Louisiana");
    expect(nearHeading([{ distance_band: null }])).toBe("Open jobs in Louisiana");
    expect(nearHeading(near)).toBe("Jobs near you");
    // A saved profile place with no cached device fix: the server still banded the job, so it is near.
    loc.current = null;
    const { container } = render(wrap(<JobsNearYouList jobs={[{ id: "j1", title: "Rake leaves", distance_band: "Under 5 mi", budget: 40, location: "Lafayette, LA", parish: "Lafayette", date_needed: null, pricing_mode: "fixed", urgent_fee: 0, helpers_needed: 1, helper_fee_flat_cents: null, helper_fee_percent: null } as unknown as Parameters<typeof JobsNearYouList>[0]["jobs"][number]]} />));
    expect(container.querySelector("[data-home-jobs-near] h2")!.textContent).toContain("Jobs near you");
    expect(welcomeJobsNear(far.map((j) => j.distance_band), true)).toBe(false);
    expect(welcomeJobsNear(near.map((j) => j.distance_band), false)).toBe(false);
    expect(welcomeJobsNear(near.map((j) => j.distance_band), true)).toBe(true);
    expect(WELCOME_COPY.en[1].jobsHeadingFar).toBe("Open jobs in Louisiana");
    expect(WELCOME_COPY.es[3].jobsHeadingFar).toBe("Trabajos abiertos en Luisiana");
    expect(src("supabase/functions/_shared/email-templates/welcome.tsx")).toContain("heading={jobsNear ? copy.jobsHeading : copy.jobsHeadingFar}");
    const sender = src("supabase/functions/welcome-emails/index.ts");
    expect(sender).toContain('"100+ mi": "A más de 100 mi"');
    expect(sender).toContain("jobsNear: welcomeJobsNear(");
    // The NEWEST get_ranked_open_jobs (JOB-154 restated it after FTU-1740, bands kept verbatim).
    const mig = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("get_ranked_open_jobs")!.stmt;
    expect(mig).toContain("WHEN distance_miles < 50      THEN '30+ mi'");
    expect(mig).toContain("WHEN distance_miles < 100     THEN '50+ mi'");
    expect(mig).toContain("ELSE '100+ mi'");
    expect(mig).toContain("NOT EXISTS");
  });
});
