/**
 * Fix queue 12-03, packet Q4-77: the screens (Find a Helpr, the Save this search sheet and its "3 new" pill, the Jobs
 * Saved searches dialog, a profile photo that failed once). The pure and SQL half is q4-77.test.ts.
 *
 * @mutate src/pages/helprs/FindHelprs.tsx |                       variant="outline"\n                      size="sm"\n                      className="flex-1 lg:flex-none" |                       variant="primary"\n                      size="sm"\n                      className="flex-1"
 * @mutate src/pages/helprs/FindHelprs.tsx | pixelSize={56} eager={i < HELPRS_PAGE} retryOnce aria-hidden className="h-14 w-14" | pixelSize={48} aria-hidden className="h-12 w-12"
 * @mutate src/pages/helprs/FindHelprs.tsx | <li key={s} className="rounded-full border border-foreground/40 px-2.5 py-0.5 text-ds-13 text-foreground" data-helpr-skill=""> | <li key={s} className="rounded-full border border-border/70 px-2.5 py-0.5 text-ds-12 text-foreground" data-helpr-skill="">
 * @mutate src/pages/helprs/FindHelprs.tsx |                       {w("pub.helprs.offerJob", "Offer a job")} |                       Offer a job
 * @mutate src/components/UserAvatar.tsx |     if (retryOnce && retries === 0) { |     if (false) {
 * @mutate src/components/UserAvatar.tsx |           loading={eager ? "eager" : "lazy"} |           loading="lazy"
 * @mutate src/components/savedSearches/SaveSearchSheet.tsx |             {t("srch.ss.saveBtn")} |             Save search
 * @mutate src/components/savedSearches/SavedSearchNewPill.tsx |       {t("srch.ss.newCount", { n })} |       {n} new
 * @mutate src/components/SavedSearches.tsx |                   onClick={() => setConfirmId(s.id)} |                   onClick={() => remove(s.id)}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { es } from "@/lib/i18n/es";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));

const deletes: string[] = [];
const helprs = Array.from({ length: 14 }, (_, i) => ({
  user_id: `u${i}`, full_name: `Helpr ${i}`, avatar_url: `https://example.com/a${i}.png`, skills: "Yard work, Cleaning, Painting, Errands, Moving help",
  town: "Abbeville", parish: "Vermilion", is_id_verified: false,
}));
const rows = [{ id: "s1", name: "Lawn care", category: null, parish: null, max_budget: null, min_budget: null, location_keyword: null, query: "lawn", radius_miles: null, notify_enabled: true, created_at: "2026-12-01" }];
function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "delete", "update"]) c[m] = () => c;
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res);
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => name === "find_helprs" ? { data: helprs, error: null }
      : name === "get_public_profile_stats" ? { data: [{ user_id: "u0", review_count: 3, avg_rating: 4.8, completed_jobs_as_helper: 5 }], error: null }
      : { data: null, error: null },
    from: () => {
      const c = chain({ data: rows, error: null });
      c.delete = () => { deletes.push("s1"); return chain({ data: [{ id: "s1" }], error: null }); };
      return c;
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  },
}));
vi.mock("@/lib/savedSearches", async (orig) => ({
  ...(await orig<typeof import("@/lib/savedSearches")>()),
  fetchPaused: async () => false,
  fetchSavedSearches: async () => [],
}));

import FindHelprs from "@/pages/helprs/FindHelprs";
import { SaveSearchSheet } from "@/components/savedSearches/SaveSearchSheet";
import { SavedSearchNewPill } from "@/components/savedSearches/SavedSearchNewPill";
import { SavedSearches } from "@/components/SavedSearches";
import UserAvatar from "@/components/UserAvatar";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/helprs"]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);
async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

describe("Q4-77 Find a Helpr cards", () => {
  it("V-164: Offer a job is an outline button (no wall of dark stripes); the photo is 56px", async () => {
    wrap(<FindHelprs />);
    const offers = await screen.findAllByRole("button", { name: "Offer a job" });
    expect(offers.length).toBe(12);
    for (const b of offers) expect(b.className).not.toContain("btn-grad-primary");
    const card = screen.getAllByTestId("find-helprs-card")[0];
    expect(card.querySelector("span.h-14.w-14")).not.toBeNull();
  });

  it("V-163: the first page's photos load eagerly, not lazily", async () => {
    const { container } = wrap(<FindHelprs />);
    await screen.findAllByTestId("find-helprs-card");
    const imgs = [...container.querySelectorAll("[data-testid='find-helprs-card'] img")];
    expect(imgs.length).toBe(12);
    for (const img of imgs) expect(img.getAttribute("loading")).toBe("eager");
  });

  it("V-163: a photo that fails is asked for once more before the initials show (retryOnce)", () => {
    const { container } = render(<UserAvatar userId="u1" src="https://example.com/x.png" name="Ana B" retryOnce />);
    const fail = () => fireEvent.error(container.querySelector("img")!);
    fail(); // CORS try -> plain
    fail(); // plain -> one more try
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("img")!.getAttribute("crossorigin")).toBe("anonymous");
    fail(); // the retry's CORS try -> plain
    fail(); // the last failure is the verdict
    expect(container.querySelector("img")).toBeNull();
    // Without retryOnce, two failures are the verdict, as before.
    cleanup();
    const plain = render(<UserAvatar userId="u1" src="https://example.com/x.png" name="Ana B" />);
    fireEvent.error(plain.container.querySelector("img")!);
    fireEvent.error(plain.container.querySelector("img")!);
    expect(plain.container.querySelector("img")).toBeNull();
  });

  it("V-168: skill tags and '+N more' read at 13px with a darker edge; '+N more' is a chip that opens the rest", async () => {
    const { container } = wrap(<FindHelprs />);
    await screen.findAllByTestId("find-helprs-card");
    const card = container.querySelector("[data-testid='find-helprs-card']")!;
    const tags = [...card.querySelectorAll("[data-helpr-skill]")];
    expect(tags.length).toBe(4);
    for (const t of tags) { expect(t.className).toContain("text-ds-13"); expect(t.className).toContain("border-foreground/40"); }
    const more = card.querySelector("[data-helpr-more-skills]") as HTMLElement;
    expect(more.className).toContain("text-ds-13");
    expect(more.className).toContain("rounded-full border border-foreground/40");
    fireEvent.click(more);
    expect(card.querySelectorAll("[data-helpr-skill]").length).toBe(5);
  });

  it("FTU-0204: in Spanish the cards, Search, the placeholder and the loading line are Spanish", async () => {
    wrap(<FindHelprs />);
    await screen.findAllByTestId("find-helprs-card");
    await spanish();
    expect(screen.getAllByRole("button", { name: es["pub.helprs.offerJob"] }).length).toBe(12);
    expect(screen.queryByRole("button", { name: "Offer a job" })).toBeNull();
    expect(screen.getByText("4.8 (3 reseñas)")).toBeTruthy();
    expect(screen.getByText("5 trabajos hechos")).toBeTruthy();
    expect(screen.getAllByText(es["pub.helprs.new"]).length).toBe(11);
    fireEvent.click(screen.getByRole("button", { name: es["pub.helprs.byTown"] }));
    expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe(es["pub.helprs.townPh"]);
    expect(screen.getByRole("button", { name: new RegExp(`^${es["pub.helprs.search"]}$`) })).toBeTruthy();
  });
});

describe("Q4-77 saved searches", () => {
  const draft = { section: "jobs" as const, query: "lawn", category: null, minDollars: null, maxDollars: null, radiusMiles: null };

  it("FTU-0204: the Save this search sheet and the '3 new' pill are Spanish for a Spanish reader", async () => {
    await spanish();
    wrap(<><SaveSearchSheet open onOpenChange={() => {}} draft={draft} userId="me" /><SavedSearchNewPill n={3} /></>);
    const sheet = await screen.findByTestId("save-search-sheet");
    for (const k of ["srch.save", "srch.ss.tellMe", "srch.ss.inApp", "srch.ss.email", "srch.ss.emailLine", "srch.ss.saveBtn"] as const) {
      expect(sheet.textContent, k).toContain(es[k]);
    }
    for (const english of ["Save this search", "Tell me about new matches by", "In the app", "Once a day", "Save search"]) {
      expect(sheet.textContent, english).not.toContain(english);
    }
    expect(screen.getByTestId("saved-search-new").textContent).toBe("3 nuevos");
  });

  it("FTU-0203: the Jobs Saved searches dialog has no save form of its own, points at Settings, and asks before deleting", async () => {
    deletes.length = 0;
    wrap(<SavedSearches open onOpenChange={() => {}} userId="me" onApplySearch={() => {}}
      currentFilters={{ selectedCategory: null, minBudget: "", maxBudget: "", locationFilter: "", searchQuery: "lawn" }} />);
    await screen.findByText("Lawn care");
    expect(document.querySelector("#search-name")).toBeNull();
    expect(screen.queryByText("Save current filters")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save filter set" })).toBeNull();
    expect(document.querySelector("[data-saved-searches-settings]")?.getAttribute("href")).toBe("/profile?tab=saved_searches");
    fireEvent.click(screen.getByRole("button", { name: "Delete saved search" }));
    expect(deletes).toEqual([]);
    expect(screen.getByText("Delete this search? Its alerts stop, and it can't be brought back.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.getByText("Lawn care")).toBeTruthy();
    expect(deletes).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Delete saved search" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deletes).toEqual(["s1"]));
  });
});
