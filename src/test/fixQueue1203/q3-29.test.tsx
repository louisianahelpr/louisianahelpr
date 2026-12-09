/**
 * Fix queue 12-03, packet Q3-29: Search and Find a Helpr.
 *
 * FTU-0193 (same problem: FTU-1683, FTU-0044): /search never showed Helprs, so someone who wanted to hire got other
 * people's jobs and no way to hire. Words naming a job category list up to three Helprs with that skill (profile
 * links) and a way on to all of them; every search shows "Need this done? Post a job or find a Helpr"; the empty
 * state offers Post a job and Find a Helpr first; the start screen has a "Hire a Helpr" chip row.
 * FTU-0194: the public top bar links Find a Helpr on desktop; Home's "Helprs near you" keeps its See all.
 * V-088: the start screen's rows say what they are ("Jobs people posted", "Used items for sale").
 * V-089: a search says where results come from ("Results from all over Louisiana.").
 * V-090: the box never names Shops, and a guest and a member read the same words.
 * V-165: each Find a Helpr card has a "See profile and reviews" link; the name underlines on hover (link-standard).
 * V-166 (count part): the list says how many Helprs it holds, and in which town.
 *
 * @mutate src/pages/search/SearchPage.tsx |         {q && <SearchHireLine helprsHref={helprsHref} />}\n |
 * @mutate src/pages/search/SearchPage.tsx |         {q && section === "all" && helprCount > 0 && ( |         {false && (
 * @mutate src/pages/search/SearchPage.tsx | && shopCount === 0 && helprCount === 0 && ( | && shopCount === 0 && (
 * @mutate src/pages/search/SearchPage.tsx |                 <Button asChild variant="primary" size="sm"><Link to="/post-job" data-search-empty-post="" onClick={(e) => { if (ageGate.underAge) { e.preventDefault(); ageGate.explain("post"); } }} {...ageGate.gatedProps("post")}>{t("srch.postJob")}</Link></Button>\n |
 * @mutate src/pages/search/SearchPage.tsx |   const fieldLabel = t(declutterOn ? "srch.fieldJI" : "srch.fieldJ"); |   const fieldLabel = t(declutterOn ? (shopsOn ? "srch.field" : "srch.fieldJI") : shopsOn ? "srch.fieldJS" : "srch.fieldJ");
 * @mutate src/pages/search/useHelprHits.ts |     if (word.length < 4) continue; |     if (word.length < 4 \|\| true) continue;
 * @mutate src/pages/search/useHelprHits.ts |   return category ? `/helprs?skill=${encodeURIComponent(skillChipLabel(category))}` : "/helprs"; |   return category ? `/helprs?skill=${category}` : "/helprs";
 * @mutate src/pages/search/SearchStart.tsx | { key: "jobs", title: t("srch.startJobs") | { key: "jobs", title: t("nav.jobs")
 * @mutate src/pages/search/SearchStart.tsx |     { key: "hire", title: | //    { key: "hire", title:
 * @mutate src/pages/search/SearchHelprs.tsx |       {t("srch.where")} {t("srch.hireLead")}{" "} |       {t("srch.hireLead")}{" "}
 * @mutate src/components/Navbar.tsx | <Link to="/helprs" data-testid="nav-find-helpr"> | <Link to="/" data-testid="nav-find-helpr">
 * @mutate src/pages/helprs/FindHelprs.tsx |                         {w("pub.helprs.seeProfile", "See profile and reviews")}\n |
 * @mutate src/pages/helprs/FindHelprs.tsx | text-ds-16 font-bold text-foreground link-standard"> | text-ds-16 font-bold text-foreground">
 * @mutate src/pages/helprs/FindHelprs.tsx |   return line.replace("{n}", shown).replace("{town}", town); |   return line;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";

const HELPRS = [
  { user_id: "11111111-2222-4333-8444-555566667777", full_name: "Rita T.", avatar_url: null, skills: "Yard work, Cleaning", town: "Lafayette", parish: "Lafayette", is_id_verified: false },
  { user_id: "21111111-2222-4333-8444-555566667777", full_name: "Sam B.", avatar_url: null, skills: "Yard work", town: null, parish: "Vermilion", is_id_verified: false },
];

const state = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  shopsOn: true,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => false,
  useFeatureStatus: (key: string) => ({ on: key === "declutter" || (key === "shops" && state.shopsOn), settled: true }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: state.user, profile: state.user ? { skills: "Cleaning", latitude: null, longitude: null } : null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter", ...(state.shopsOn ? ["shops"] : [])]), settled: true }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/hooks/usePageTitle", () => ({ usePageTitle: () => undefined }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/lib/userBlocks", () => ({ getBlockedUserIds: async () => new Set<string>() }));
vi.mock("@/lib/hideUnopenedInApp", () => ({ hideUnopenedInApp: () => false }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/savedSearches/SaveSearchButton", () => ({ SaveSearchButton: () => null }));
vi.mock("@/lib/declutter/api", () => ({ fetchPhotos: async () => [], photoPublicUrl: () => null }));
vi.mock("@/pages/search/useShopHits", () => ({ SHOP_HITS_MAX: 60, useShopHits: () => ({ data: [], isPending: false, isError: false, refetch: () => {} }) }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "ilike", "not", "neq", "in", "or", "order", "limit", "eq", "is"]) b[m] = () => b;
    b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(res);
    return b;
  };
  return {
    supabase: {
      from: () => rows(),
      rpc: async (name: string, args: Record<string, unknown>) => {
        state.calls.push({ name, args });
        if (name === "find_helprs") return { data: HELPRS, error: null };
        if (name === "get_public_profile_stats") return { data: [{ user_id: HELPRS[0].user_id, review_count: 3, avg_rating: 4.7, completed_jobs_as_helper: 3 }], error: null };
        return { data: [], error: null };
      },
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
    },
  };
});

import SearchPage from "@/pages/search/SearchPage";
import FindHelprs from "@/pages/helprs/FindHelprs";
import Navbar from "@/components/Navbar";
import { helprCategoryFor, helprsHrefFor } from "@/pages/search/useHelprHits";

function mount(url: string, page: ReactNode = <SearchPage />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="*" element={page} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  state.user = { id: "u1" };
  state.shopsOn = true;
  state.calls = [];
});
afterEach(cleanup);

describe("Q3-29 Search and Find a Helpr", () => {
  it("FTU-0193 FTU-1683 FTU-0044: words naming a skill list Helprs to hire, each opening their profile, and a way to all of them", async () => {
    mount("/search?q=yard%20work");
    const group = await screen.findByRole("region", { name: "Helprs you can hire" });
    const rows = within(group).getAllByRole("link");
    expect(rows.length).toBe(HELPRS.length);
    expect(rows[0]).toHaveAttribute("href", `/user/${HELPRS[0].user_id}`);
    expect(rows[0].textContent).toContain("Rita T.");
    expect(rows[0].textContent).toContain("Lafayette");
    expect(rows[0].textContent).toContain("4.7 (3 reviews)");
    expect(rows[1].textContent).toContain("Vermilion Parish");
    const all = document.querySelector("[data-search-helprs-all]");
    expect(all).toHaveAttribute("href", "/helprs?skill=Yard%20work");
    expect(all?.textContent).toBe("See all Helprs for yard work");
    const read = state.calls.find((c) => c.name === "find_helprs");
    expect(read?.args).toMatchObject({ p_skill: "Yard work", p_limit: 3 });
  });

  it("FTU-0193: a word inside a longer phrase still finds the skill; words naming none read no Helprs", async () => {
    expect(helprCategoryFor("house cleaning")).toBe("cleaning");
    expect(helprCategoryFor("yard")).toBe("yard_work");
    expect(helprCategoryFor("zzqx")).toBeNull();
    expect(helprsHrefFor("moving")).toBe("/helprs?skill=Moving%20help");
    expect(helprsHrefFor(null)).toBe("/helprs");
    mount("/search?q=zzqx");
    await screen.findByText(/Nothing matches/);
    expect(state.calls.some((c) => c.name === "find_helprs")).toBe(false);
  });

  it("FTU-0193 FTU-1683 V-089: every search says where results come from and how to hire; no results offers Post a job and Find a Helpr first", async () => {
    mount("/search?q=zzqx");
    const line = document.querySelector("[data-search-hire-line]");
    expect(line?.textContent).toBe("Results from all over Louisiana. Need this done? Post a job or find a Helpr.");
    expect(line?.querySelector("[data-search-hire-post]")).toHaveAttribute("href", "/post-job");
    expect(line?.querySelector("[data-search-hire-helprs]")).toHaveAttribute("href", "/helprs");
    await screen.findByText(/Nothing matches/);
    const post = document.querySelector("[data-search-empty-post]");
    const helprs = document.querySelector("[data-search-empty-helprs]");
    expect(post).toHaveAttribute("href", "/post-job");
    expect(helprs).toHaveAttribute("href", "/helprs");
    const browse = screen.getByRole("link", { name: "Browse all jobs" });
    // The hire ways come before the browse ones.
    expect(post!.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(helprs!.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FTU-0193: with Helprs found, the page never says nothing matches", async () => {
    mount("/search?q=cleaning");
    await screen.findByRole("region", { name: "Helprs you can hire" });
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
    expect(document.querySelector("[data-search-hire-helprs]")).toHaveAttribute("href", "/helprs?skill=Cleaning");
  });

  it("V-088 FTU-0193: the start screen's rows say what they open, and a Hire a Helpr row opens Find a Helpr by skill", async () => {
    mount("/search");
    const cats = await screen.findByRole("region", { name: "Browse by category" });
    const heads = [...cats.querySelectorAll("[data-category-group] h3")].map((h) => h.textContent);
    expect(heads).toEqual(["Jobs people posted", "Used items for sale", "Hire a Helpr"]);
    const hire = cats.querySelector('[data-category-group="hire"]') as HTMLElement;
    expect(within(hire).getByRole("link", { name: "Hire a Helpr for cleaning" })).toHaveAttribute("href", "/helprs?skill=Cleaning");
    expect(within(hire).getByRole("link", { name: "Hire a Helpr for moving" })).toHaveAttribute("href", "/helprs?skill=Moving%20help");
    expect(within(hire).getAllByRole("link").map((a) => a.textContent)).toEqual(["Cleaning", "Yard work", "Handyman", "Moving", "Errands"]);
  });

  it("V-090: the box never names Shops, and a member with Shops on reads what a guest reads", () => {
    mount("/search?q=zzqx");
    const member = screen.getByRole("searchbox").getAttribute("placeholder");
    cleanup();
    state.user = null;
    mount("/search?q=zzqx");
    const guest = screen.getByRole("searchbox").getAttribute("placeholder");
    expect(member).toBe("Search jobs and items");
    expect(guest).toBe(member);
    expect(member).not.toMatch(/shop/i);
  });

  it("FTU-0194: the public top bar links Find a Helpr on desktop, and Home's Helprs near you keeps See all", () => {
    state.user = null;
    mount("/browse", <Navbar />);
    const link = screen.getByTestId("nav-find-helpr");
    expect(link).toHaveAttribute("href", "/helprs");
    expect(link.textContent).toBe("Hire local help"); // V-647 (Q3-17): the words say what the directory is for
    expect(link.closest("a")?.className).toMatch(/\bxl:inline-flex\b/);
    const near = readFileSync(join(__dirname, "..", "..", "pages", "home", "homeDashboard", "HelprsNearYou.tsx"), "utf8");
    expect(near).toMatch(/<Link to="\/helprs"[^>]*data-helprs-see-all/);
  });

  it("V-165 V-166: each Helpr card links to the profile and reviews, the name underlines on hover, and the list says how many", async () => {
    mount("/helprs", <FindHelprs />);
    const cards = await screen.findAllByTestId("find-helprs-card");
    expect(cards.length).toBe(HELPRS.length);
    expect(cards.length).toBeGreaterThan(1);
    for (const [i, card] of cards.entries()) {
      const link = card.querySelector("[data-helpr-profile-link]");
      expect(link?.textContent).toBe("See profile and reviews");
      expect(link).toHaveAttribute("href", `/user/${HELPRS[i].user_id}`);
      const name = within(card).getByText(HELPRS[i].full_name).closest("a");
      // The shared hover underline (link-standard), never a hand-rolled one (q248HoverUnderlineRatchet).
      expect(name?.className).toMatch(/\blink-standard\b/);
    }
    expect(document.querySelector("[data-helprs-count]")?.textContent).toBe("2 Helprs");
  });

  it("V-166: a picked town is named in the count", async () => {
    mount("/helprs?town=Lafayette", <FindHelprs />);
    await screen.findAllByTestId("find-helprs-card");
    expect(document.querySelector("[data-helprs-count]")?.textContent).toBe("2 Helprs in Lafayette");
  });
});
