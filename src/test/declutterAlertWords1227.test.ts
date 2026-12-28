/**
 * DBR-05 (audit 2026-12-27): "free toys" saved as words alerted on 12 paid items and no free one; "sofa" missed two couches; an
 * alert was offered for a ZIP code (never fires) and an emoji (matches everything). DBR-13, DBR-15: suggestions that are
 * half a phrase, and $12.50 read as $1,250.
 *
 * @mutate src/lib/savedSearches.ts |   return free ? { ...d, query, extras: { ...(d.extras ?? NO_EXTRAS), freeOnly: true } } : d; |   return d;
 * @mutate src/lib/savedSearches.ts |   return !/^\d{5}$/.test(q) && (q === "" |   return (q === ""
 * @mutate src/lib/declutter/titleSuggest.ts |         if (!endsWell(w[end - 1])) continue; |
 * @mutate src/lib/declutter/titleSuggest.ts | const SPLIT = /[^a-z0-9']+/; | const SPLIT = /[^a-z0-9]+/;
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx | .split(/[.,]/)[0] |
 * @mutate supabase/migrations/20261228122954_declutter_search_drops_every_accent.sql |              ('sofa couch loveseat settee'), |
 * @mutate src/lib/declutter/searchMatch.ts | const MAX_QUERY = 200; | const MAX_QUERY = 200000;
 * @mutate src/lib/declutter/searchMatch.ts | const MAX_LETTERS = 40; | const MAX_LETTERS = 40000;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";
import { alertDraft, canAlertOn, defaultName, sameSearch, type SearchDraft } from "@/lib/savedSearches";
import { titleSuggestions } from "@/lib/declutter/titleSuggest";
import { guestAlertHref } from "@/lib/declutter/guestAlert";
import { rememberSignupRedirect, takeSignupRedirect, loginUrlFor } from "@/lib/jobIntent";
import { browseMatchStrength, searchWords } from "@/lib/declutter/searchMatch";
import { wholeDollars } from "@/components/declutter/DeclutterFilterPanel";

const draft = (query: string, over: Partial<SearchDraft> = {}): SearchDraft => ({ section: "declutter", query, category: null, minDollars: null, maxDollars: null, radiusMiles: null, ...over });

describe("an alert watches what the search showed", () => {
  it("a free word becomes the Free filter, in Declutter only", () => {
    const d = alertDraft(draft("free toys"));
    expect([d.query, d.extras?.freeOnly, defaultName(d)]).toEqual(["toys", true, "“toys” in Declutter"]);
    expect(alertDraft(draft("gratis")).query).toBe("");
    expect(alertDraft(draft("free toys", { section: "jobs" })).query).toBe("free toys");
    expect(sameSearch({ section: "declutter", query: "toys", category: null, min_budget: null, max_budget: null, radius_miles: null, free_only: true }, draft("free toys"))).toBe(true);
  });
  it("none is offered that could never fire, or would fire for everything", () => {
    expect(["70560", "🪑", "free 70560", "h&m", "a b"].map((q) => canAlertOn(draft(q)))).toEqual([false, false, false, false, false]);
    expect(["crib", "free", "", "niño", "black & decker"].map((q) => canAlertOn(draft(q)))).toEqual([true, true, true, true, true]);
  });
  it("the search survives sign-up exactly, whatever is typed", () => {
    for (const q of ["black & decker", "h&m", "100% cotton", "lamp #2", "c++ book", "50%25", "what? a/b=c", "niño \"grande\""]) {
      const trip = (href: string) => new URL(href, "https://x.invalid").searchParams.get("redirect");
      const href = guestAlertHref(new URLSearchParams({ q, cat: "kitchen" }), null);
      rememberSignupRedirect(trip(href)); // Sign up keeps it, checked on the way in and again on the way out
      const back = new URL(takeSignupRedirect()!, "https://x.invalid");
      expect([back.pathname, back.searchParams.get("q"), back.searchParams.get("cat"), back.searchParams.get("alert")]).toEqual(["/declutter", q, "kitchen", "1"]);
      expect(new URL(trip(loginUrlFor(trip(href)))!, "https://x.invalid").searchParams.get("q")).toBe(q); // and by way of Log in
    }
  });
  it("a synonym counts only at the start of a word", () => {
    const has = (q: string, title: string) => browseMatchStrength(q, { title }) > 0;
    expect([has("carpet", "Drugstore makeup"), has("carpet", "Area rug"), has("sofa", "Gray couches")]).toEqual([false, true, true]);
  });
  it("Browse and the server read the same first part of a search", () => {
    expect(searchWords("x".repeat(1_000))).toEqual(["x".repeat(40)]);
    expect(searchWords(`${"-".repeat(200)}teapot`)).toEqual([]);
    expect(searchWords("dọn sillo\u0301n")).toEqual(["don", "sillon"]);
    const sql = blankSqlComments(newestFunction("declutter_search_matches").body);
    expect(sql).toContain("declutter_search_stem(left(q, 40))");
    expect(sql).toContain("normalize(left(COALESCE(p_query, ''), 200), NFD)");
    expect(sql).not.toContain("translate(");
  });
  it("the server's synonyms are Browse's own list", () => {
    const ts = readFileSync("src/lib/declutter/searchMatch.ts", "utf8");
    const groups = [...ts.slice(ts.indexOf("const SYNONYM_GROUPS")).split("];")[0].matchAll(/\n\s+\[([^\]]+)\]/g)].map((m) => m[1].replace(/["\s]/g, "").split(",").join(" "));
    expect(groups.length).toBeGreaterThan(9);
    const sql = blankSqlComments(newestFunction("declutter_search_matches").body);
    expect([...sql.matchAll(/\('([a-z ]+)'\)/g)].map((m) => m[1])).toEqual(groups);
  });
});

describe("search suggestions are whole phrases", () => {
  it("never ends on, or runs past, a small word; keeps the apostrophe", () => {
    const titles = ["Table Lamp with Round Shade", "Gift in a Box", "Gift Bags, Set of 9", "Broken for Parts", "Women's Printed Swim Top", "Oak Dresser Drawers"];
    expect(titleSuggestions("lamp", titles)).toEqual([]);
    expect(titleSuggestions("gift", titles)).toEqual(["gift bags", "gift bags set"]);
    expect(titleSuggestions("broken", titles)).toEqual([]);
    expect(titleSuggestions("women", titles)).toContain("women's printed");
    expect(titleSuggestions("chairs", ["Chairs 2 Pack"])).toEqual(["chairs 2 pack"]); // never "chairs 2"
    expect(titleSuggestions("oak dre", titles)).toEqual(["oak dresser", "oak dresser drawers"]);
  });
});

it("DBR-15: cents are cut, a thousands comma is not", () => {
  expect(["12.50", "12,50", "1,250", "$40", ".99", "abc"].map(wholeDollars)).toEqual(["12", "12", "1250", "40", "", ""]);
});
