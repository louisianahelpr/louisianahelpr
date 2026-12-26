/**
 * Final audit pass 12-21, lane v-1.
 *
 * V-051: the landing's jobs say who runs the app, right under the first real jobs.
 * V-163: the first screenful of Helprs loads its photos with the page, not on scroll.
 * V-171: "Declutter help" reads "Clearing out stuff" everywhere, while the saved skill keeps its old words.
 * V-269: the Inbox's Messages and Notifications tabs share one left-aligned desktop column.
 * V-514 / V-518: every search page answers its own questions, the same on the page and in the raw HTML.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |  \|\| guide.view?.rel === "search") && ( | ) && (
 * @mutate src/lib/guideQa.mjs |   if (search) return searchPageQa(search, rows, priced, today); |   if (search) return [];
 * @mutate src/components/inbox/InboxTabs.tsx | ${INBOX_GUTTER_CLASS} w-full max-w-2xl`; | ${INBOX_GUTTER_CLASS} w-full max-w-2xl mx-auto`;
 * @mutate src/components/UserAvatar.tsx | loading={eager ? "eager" : "lazy"} | loading="lazy"
 * @mutate src/pages/helprs/FindHelprs.tsx | eager={i < HELPRS_PAGE} | eager={false}
 * @mutate src/lib/jobCategories.ts | return saved.replace(/\bdeclutter help\b/gi, JOB_CATEGORY_LABELS.declutter_help); | return saved;
 * @mutate src/components/landing/LiveJobsSection.tsx | data-landing-built-here="" | data-x=""
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const rows = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }));
vi.mock("@/lib/jobColumns", () => ({ readJobsAheadOfDb: () => Promise.resolve({ data: rows.data, error: null }) }));

import { readFileSync } from "node:fs";
import { INBOX_COLUMN_CLASS, INBOX_GUTTER_CLASS } from "@/components/inbox/InboxTabs";
import UserAvatar from "@/components/UserAvatar";
import { matchesSkillFilter } from "@/components/profile/savedHelpersTab/useSavedHelpers";
import { categoriesMatchingSearch, jobCategoryLabel, skillChipLabel, skillWords } from "@/lib/jobCategories";
import { LiveJobsSection, forgetRecentLiveJobs } from "@/components/landing/LiveJobsSection";

import { STORES, guideBySlug, loadAllGuidePicks } from "@/content/giftGuideCatalog";
import kidTags from "@/content/giftGuideKidsTags.json";
import type { KidTags } from "@/content/giftGuideKidsFilter";
import { SEARCH_PAGES, searchPageBySlug } from "@/content/guideSearchPages.mjs";
import { searchPagePicks } from "@/content/guideSearchView";
import { catalogGuideQa, newestPriceDay, seoRowsToQaPicks, toStoreQaPick } from "@/lib/guideQa.mjs";
import { buildSeoData } from "@/prerender/seoData";

class SeeAll {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", SeeAll);
  forgetRecentLiveJobs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("V-051: the landing says it is built in Louisiana, by the jobs", () => {
  it("shows the line after the list of jobs", async () => {
    rows.data = [1, 2, 3].map((n) => ({
      id: `j${n}`, title: `Job ${n}`, budget: 50, date_needed: null, parish: "Iberia", category: null,
      pricing_mode: "fixed", urgent_fee: 0, helpers_needed: 1, is_group_job: false, helper_fee_flat_cents: null, helper_fee_percent: null,
    }));
    render(<MemoryRouter><LiveJobsSection /></MemoryRouter>);
    const job = await screen.findByText("Job 1");
    const line = document.querySelector("[data-landing-built-here]");
    expect(line?.textContent).toBe("Built and run in Delcambre, Louisiana.");
    expect(job.compareDocumentPosition(line as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("V-163: a list's first photos load with the page", () => {
  it("eager is off unless asked for", () => {
    const { container, rerender } = render(<UserAvatar userId="u1" name="Ann B." src="https://example.com/a.jpg" />);
    expect(container.querySelector("img")).toHaveAttribute("loading", "lazy");
    rerender(<UserAvatar userId="u1" name="Ann B." src="https://example.com/a.jpg" eager />);
    expect(container.querySelector("img")).toHaveAttribute("loading", "eager");
  });
  it("Find a Helpr asks for it on its first page of cards", () => {
    expect(readFileSync("src/pages/helprs/FindHelprs.tsx", "utf8")).toContain("eager={i < HELPRS_PAGE}");
  });
});

describe("V-171: Declutter help reads Clearing out stuff", () => {
  it("shows the plain words, keeps the saved ones", () => {
    expect(jobCategoryLabel("declutter_help")).toBe("Clearing out stuff");
    expect(skillChipLabel("declutter_help")).toBe("Declutter help");
    expect(skillWords("Yard work, Declutter help")).toBe("Yard work, Clearing out stuff");
  });
  it("both words find it", () => {
    expect(categoriesMatchingSearch("declutter")).toContain("declutter_help");
    expect(categoriesMatchingSearch("clearing")).toContain("declutter_help");
    expect(matchesSkillFilter({ skills: "Declutter help", job_categories: [] }, "declutter_help")).toBe(true);
  });
});

describe("V-269: both Inbox tabs share one desktop column", () => {
  it("Messages and Notifications draw their title and tabs in INBOX_COLUMN_CLASS, left-aligned", () => {
    expect(INBOX_COLUMN_CLASS.startsWith(INBOX_GUTTER_CLASS)).toBe(true);
    expect(INBOX_COLUMN_CLASS).not.toContain("mx-auto");
    expect(readFileSync("src/components/inbox/InboxNotifications.tsx", "utf8")).toContain("${INBOX_COLUMN_CLASS}`}>");
    expect(readFileSync("src/pages/messages/MessagesTwoPane.tsx", "utf8")).toContain("spanAll ? INBOX_COLUMN_CLASS : INBOX_GUTTER_CLASS");
    expect(readFileSync("src/components/NotificationPanelView.tsx", "utf8")).toContain('overflow-hidden w-full max-w-2xl"');
  });
});

describe("V-514 / V-518: the search pages answer their search", () => {
  it("the page and its raw HTML give the same answers, and each page has its own questions", async () => {
    await loadAllGuidePicks();
    const seo = await buildSeoData();
    expect(SEARCH_PAGES.length).toBeGreaterThan(30);
    for (const { slug } of SEARCH_PAGES) {
      const sp = searchPageBySlug(slug)!; // the words it shows today (SEO-10: the last-minute page changes on Dec 26)
      const picks = searchPagePicks(sp, (s) => guideBySlug(s)?.picks ?? [], (kidTags as unknown as { tags: KidTags }).tags);
      expect(picks.length, sp.slug).toBeGreaterThan(5);
      const today = newestPriceDay(picks) ?? "2026-12-21";
      const drawn = catalogGuideQa(sp.slug, picks.map((p) => toStoreQaPick(p, STORES[p.store]?.name)), today);
      expect(catalogGuideQa(sp.slug, seoRowsToQaPicks(seo.searchPages?.[sp.slug]), today), sp.slug).toEqual(drawn);
      const asked = drawn.map((x) => x.q);
      expect(asked[0].toLowerCase(), sp.slug).toBe(`what are good ${sp.h1.toLowerCase()}?`);
      expect(asked, sp.slug).toContain("Where can I buy these gifts?");
      expect(asked, sp.slug).toContain("How current are the prices?");
      expect(asked.includes("Which of these gifts are under $25?") && (sp.match.under ?? 99) <= 25, sp.slug).toBe(false);
    }
  });
  it("the guide page draws the section on a search page", () => {
    expect(readFileSync("src/pages/info/giftGuides/GiftGuideView.tsx", "utf8")).toContain('|| guide.view?.rel === "search") && (');
  });
});

describe("V-503: the UNO Artiste gift shows the whole front of the box", () => {
  it("uses the box picture, not the cutout that lost the O and the bottom half", async () => {
    const kids = (await import("@/content/giftGuidePicks/kids.json")).default as { picks: { name: string; image?: string }[] };
    const uno = kids.picks.find((p) => p.name === "UNO Artiste Vexx Card Game");
    expect(uno?.image).toMatch(/\/uno-artiste-vexx-box-[0-9a-f]{6}\.webp$/);
    const { existsSync } = await import("node:fs");
    expect(existsSync(`public${new URL(uno!.image!).pathname}`)).toBe(true);
  });
});
