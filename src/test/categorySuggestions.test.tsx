/**
 * "Suggest a category" (I1, 20261015051141_category_suggestions; owner
 * decision 2026-10-14). The fast half of the proof, read from the NEWEST
 * definitions the migrations leave (effectiveDefs), so a later restatement
 * that drops a gate fails here:
 *
 *   1. Every RPC starts with PERFORM public.require_feature('suggest_category')
 *      (hidden switch, server side), and the switch is created 'testers'.
 *   2. suggest_category refuses banned callers, takes the caller from
 *      auth.uid() in its own body (never a parameter), and is capped per day.
 *   3. The admin RPCs check has_role(..., 'admin') and the review writes
 *      admin_audit_log.
 *   4. The table is closed to clients: RLS on, no policy, anon/authenticated
 *      revoked; every RPC is revoked FROM PUBLIC, anon.
 *   5. The client button and admin card render nothing without the switch.
 *
 * Behaviour (red/green, 3x replay): src/test/pglite/tradeCategoriesAndSuggestions.pglite.mjs
 * (43 PASS on the migrations; NEW_MIGRATION=skip 0 PASS / 43 FAIL; 8 planted
 * defects each caught, measured 2026-10-15).
 */
// @mutate supabase/migrations/20261222200309_sho517_suggest_a_shop_category.sql |     PERFORM public.require_feature('suggest_category');\n |     NULL;\n
// @mutate supabase/migrations/20261222200309_sho517_suggest_a_shop_category.sql |   IF public.is_caller_banned() THEN | IF false THEN
// @mutate supabase/migrations/20261015051141_category_suggestions.sql | REVOKE ALL ON FUNCTION public.suggest_category(text, text) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.suggest_category(text, text) FROM PUBLIC;
// @mutate supabase/migrations/20261015051141_category_suggestions.sql | VALUES ('suggest_category', 'testers', | VALUES ('suggest_category', 'off',
// @mutate supabase/migrations/20261208005306_shops_admin_queue_links_refunds_files.sql | INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)\n  VALUES (v_uid, 'review_category_suggestion' | INSERT INTO public.audit_nothing (admin_id, action, target_type, target_id, details)\n  VALUES (v_uid, 'review_category_suggestion'
// @mutate supabase/migrations/20261222200309_sho517_suggest_a_shop_category.sql |   PERFORM pg_advisory_xact_lock(hashtext('suggest_category'), hashtext(v_uid::text)); |   PERFORM 1;
// @mutate supabase/migrations/20261208005306_shops_admin_queue_links_refunds_files.sql |   SELECT * INTO v_row FROM public.category_suggestions WHERE id = p_id;\n |   SELECT * INTO v_row FROM public.category_suggestions WHERE id = p_id FOR UPDATE;\n
// @mutate src/components/SuggestCategory.tsx |   if (!on) return null; |   if (false) return null;
// @mutate src/components/declutter/SellSummaryCard.tsx |           <SuggestCategory area="declutter" /> | {null}
// @mutate src/components/declutter/DeclutterEditListing.tsx |       <SuggestCategory area="declutter" /> | {null}
// @mutate src/components/postjob/JobCategoryGroups.tsx |           <SuggestCategory area="jobs" /> | {null}
// @mutate src/components/shops/ShopEditView.tsx |       <SuggestCategory area="shops" /> | {null}
import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

let featureOn = false;
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => featureOn }));
vi.mock("@tanstack/react-query", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ isLoading: false, isError: false, data: [] }),
  useMutation: () => ({ mutate: () => undefined, isPending: false }),
  useQueryClient: () => ({ invalidateQueries: () => undefined }),
}));

const { SuggestCategory } = await import("@/components/SuggestCategory");
const { CategorySuggestionsCard } = await import("@/components/admin/settings/CategorySuggestionsCard");

afterEach(cleanup);

const ROOT = process.cwd();
const MIG_DIR = join(ROOT, "supabase/migrations");
const FILE = "20261015051141_category_suggestions.sql";
const MIG = blankSqlComments(readFileSync(join(MIG_DIR, FILE), "utf8"));
const DEFS = effectiveDefs(MIG_DIR);
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "");
const flat = (s: string) => s.replace(/\s+/g, " ");
const RPCS = ["suggest_category", "admin_list_category_suggestions", "admin_review_category_suggestion"];

describe("Suggest a category: hidden, gated, closed (20261015051141)", () => {
  it("reads a real inventory (floor)", () => {
    for (const fn of RPCS) expect(DEFS.has(fn), fn).toBe(true);
    expect(RPCS.length).toBeGreaterThan(2);
  });

  it("1. every RPC starts with require_feature('suggest_category'); the switch is created for testers", () => {
    // SHO-517: in Shops the member's call follows the Shops switch; jobs and Declutter keep this one.
    expect(flat(body("suggest_category"))).toContain(
      "BEGIN IF p_area = 'shops' THEN PERFORM public.require_feature('shops'); ELSE PERFORM public.require_feature('suggest_category'); END IF;",
    );
    for (const fn of RPCS.slice(1)) {
      expect(body(fn), fn).toMatch(/\bBEGIN\s+PERFORM\s+public\.require_feature\('suggest_category'\);/i);
    }
    expect(flat(MIG)).toContain("VALUES ('suggest_category', 'testers',");
  });

  it("2. suggest_category: banned refused, caller from auth.uid(), daily cap", () => {
    const b = flat(body("suggest_category"));
    expect(b).toContain("IF public.is_caller_banned() THEN RAISE EXCEPTION 'account_restricted'");
    expect(b).toContain("v_uid uuid := (SELECT auth.uid());");
    expect(b).toContain("VALUES (v_uid, p_area, v_text)");
    expect(b).toMatch(/interval '24 hours'\) >= 5 THEN RAISE EXCEPTION 'rate_limited'/);
    // Serialized per caller BEFORE the repeat check, or parallel calls pass the
    // cap (lh-authz-rls review #4; PGlite has one connection, so this is static).
    const lock = b.indexOf("PERFORM pg_advisory_xact_lock(hashtext('suggest_category'), hashtext(v_uid::text));");
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(b.indexOf("SELECT s.id INTO v_id"));
    // Phone numbers and bare domains are refused without needing an @ or : (review #3).
    expect(b).toContain("OR v_text ~ '[0-9][0-9 ().-]{5,}[0-9]'");
  });

  it("2b. the review serializes on the words BEFORE it locks any row (review #5: no deadlock)", () => {
    const r = flat(body("admin_review_category_suggestion"));
    const words = r.indexOf("PERFORM pg_advisory_xact_lock(hashtext('review_category_suggestion'), hashtext(v_row.suggested_in || '|' || v_row.normalized));");
    const firstRowLock = r.indexOf("FOR UPDATE");
    expect(words).toBeGreaterThan(-1);
    expect(firstRowLock).toBeGreaterThan(words);
    // The status check reads the row AFTER the lock, so a decision made while
    // this one waited is seen.
    expect(r.indexOf("IF v_row.status <> 'pending' THEN")).toBeGreaterThan(firstRowLock);
  });

  it("3. admin RPCs check the admin role; the review is audited", () => {
    for (const fn of ["admin_list_category_suggestions", "admin_review_category_suggestion"]) {
      expect(flat(body(fn)), fn).toMatch(/public\.has_role\(.*'admin'::app_role\), false\) THEN RAISE EXCEPTION 'not_authorized'/);
    }
    expect(flat(body("admin_review_category_suggestion"))).toContain(
      "INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details) VALUES (v_uid, 'review_category_suggestion'",
    );
  });

  it("4. table closed to clients; every RPC revoked FROM PUBLIC, anon", () => {
    expect(MIG).toMatch(/ALTER TABLE public\.category_suggestions ENABLE ROW LEVEL SECURITY;/);
    expect(MIG).toMatch(/REVOKE ALL ON TABLE public\.category_suggestions FROM PUBLIC, anon, authenticated;/);
    expect(MIG).not.toMatch(/CREATE\s+POLICY[^;]*\bON\s+public\.category_suggestions\b/i);
    expect(MIG).not.toMatch(/GRANT\s+[^;]*\bON\s+(?:TABLE\s+)?public\.category_suggestions\b[^;]*\b(anon|authenticated|PUBLIC)\b/i);
    for (const fn of RPCS) {
      expect(MIG, fn).toMatch(new RegExp(String.raw`REVOKE ALL ON FUNCTION public\.${fn}\([^)]*\) FROM PUBLIC, anon;`));
    }
  });

  it("5. the button and the admin card render nothing without the switch", () => {
    featureOn = false;
    const off1 = render(<SuggestCategory area="jobs" />);
    expect(off1.container.textContent).toBe("");
    const off2 = render(<CategorySuggestionsCard />);
    expect(off2.container.textContent).toBe("");
    cleanup();
    featureOn = true;
    const on1 = render(<SuggestCategory area="jobs" />);
    expect(on1.container.textContent).toMatch(/Suggest a category/);
    // Owner 2026-11-17 (signed-in tweaks, item 7): body size (ds-15 = 16px, was ds-12 = 11px) on the 44px link row (min-h-11 since SELL-15: it wraps instead of running past its box).
    // @mutate src/components/SuggestCategory.tsx | "text-ds-13" : "text-ds-15" | "text-ds-13" : "text-ds-12"
    const link = on1.container.querySelector("button")!;
    expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(["text-ds-15", "min-h-11"]));
  });
  // SHO-051: a shop's catch-all is "Other" (shop_categories 'other'), so the dialog names Other, not "Something else".
  // @mutate src/components/SuggestCategory.tsx |   const otherIsOther = area === "declutter" \|\| area === "shops"; |   const otherIsOther = area === "declutter";
  it("SHO-051: Shops' suggest dialog names Other, jobs' names Something else", () => {
    featureOn = true;
    const shops = render(<SuggestCategory area="shops" />);
    fireEvent.click(shops.getByRole("button", { name: /Suggest a category/ }));
    expect(document.body.textContent).toMatch(/You can pick Other and post right now\./);
    expect(document.body.textContent).not.toMatch(/Something else/);
    cleanup();
    const jobs = render(<SuggestCategory area="jobs" />);
    fireEvent.click(jobs.getByRole("button", { name: /Suggest a category/ }));
    expect(document.body.textContent).toMatch(/“Something else”/);
  });
});

/**
 * Q1836 (a): every category picker carries the link, Declutter's included.
 * The list is explicit (no directory walk); each file must still draw its
 * picker, so a moved picker fails here instead of silently dropping the link.
 */
const PICKERS: ReadonlyArray<{ file: string; picker: RegExp; area: "jobs" | "declutter" | "shops" }> = [
  { file: "src/components/postjob/JobCategoryGroups.tsx", picker: /JOB_CATEGORY_GROUPS\.map\(groupTile\)/, area: "jobs" },
  { file: "src/components/declutter/SellSummaryCard.tsx", picker: /<CategoryDrillDown label=\{t\("sell\.category"\)\}/, area: "declutter" },
  { file: "src/components/declutter/DeclutterEditListing.tsx", picker: /<CategoryDrillDown label=\{t\("lp\.ed\.category"\)\}/, area: "declutter" }, // audit 1122 #54: edit uses the sell form's drill-down
  // Q1953 (Shops launch pass 2, 2026-11-18; 20261118 shops_suggest_a_category widens the server to 'shops').
  { file: "src/components/shops/ShopEditView.tsx", picker: /<ShopCategoryQuickPick id="shop-category"/, area: "shops" },
];

describe("Suggest a category: every category picker renders the link (Q1836 a)", () => {
  it("reads a real inventory (floor)", () => {
    expect(PICKERS.length).toBeGreaterThan(3);
  });

  for (const { file, picker, area } of PICKERS) {
    it(`${file} draws its picker and <SuggestCategory area="${area}" />`, () => {
      const src = blankComments(readFileSync(join(ROOT, file), "utf8"));
      expect(src, "picker").toMatch(picker);
      expect(src).toContain(`<SuggestCategory area="${area}" />`);
    });
  }
});
