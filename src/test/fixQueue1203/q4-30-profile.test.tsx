/**
 * Fix queue 12-03, Q4-30: three /u (public profile) findings. One SQL change, 20261205181600, with an executable PGlite
 * proof (src/test/pglite/publicProfileReviewSideJobPriceBlocked.pglite.mjs: GREEN applied 3x, RED with
 * NEW_MIGRATION=skip). These tests render the page from the read's new shape and check the newest SQL definition.
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | paysLabel(jobPrice(j), isMe \|\| j.customer_id != null) | paysLabel(`$${Math.round(Number(j.budget))}`, isMe \|\| j.customer_id != null)
 * @mutate src/pages/u/PublicProfilePage.tsx |       ) : q.data.blocked_by_me ? ( |       ) : false ? (
 * @mutate src/pages/u/PublicProfilePage.tsx |       {posterReviews.length > 0 && ( |       {false && (
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { jobLocalDateISO } from "../helpers/jobLocalDate";

const rpc = vi.fn();
const unblockUser = vi.fn(async () => true);
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children, titleActions }: { title?: ReactNode; children: ReactNode; titleActions?: ReactNode }) => (
    <main><h1>{title}</h1><div data-testid="title-actions">{titleActions}</div>{children}</main>
  ),
}));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "viewer" }, isReady: false }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "viewer" }, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/lib/userBlocks", () => ({ unblockUser: (...a: unknown[]) => unblockUser(...(a as [])) }));
vi.mock("@/components/profile/publicProfile/PublicProfileMemberActions", () => ({
  PublicProfileMemberActions: () => <span data-testid="pp-member-actions" />,
}));
vi.mock("@/components/profile/publicProfile/PublicJobPhotos", () => ({ PublicJobPhotos: () => null, MyJobPhotosPicker: () => null }));
vi.mock("@/components/profile/publicProfile/PublicProfileMovingSale", () => ({ PublicProfileMovingSale: () => null, useMemberHasMovingSale: () => false }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { searchJobPrice } = await import("@/pages/search/searchJobPrice");
const { tierFeePercent } = await import("@/lib/subscriptionTiers");
const { __resetLangForTests } = await import("@/lib/i18n/language");

const ROOT = resolve(__dirname, "../../..");

const review = (feedback: string, side: "helpr" | "poster", rating = 5) => ({
  rating, feedback, created_at: "2026-11-10T00:00:00Z", reviewer_name: "Yusef H.", job_category: "yard_work",
  response_text: null, response_at: null, side,
});
const JOB = {
  id: "j1", title: "Clean the kitchen", category: "cleaning", town: "Lafayette", budget: 120, date_needed: jobLocalDateISO(14),
  pricing_mode: "fixed", urgent_fee: null, is_group_job: false, helpers_needed: null, customer_id: null,
  helper_fee_flat_cents: null as number | null, helper_fee_percent: null,
};
const base = {
  handle: "lexi-l", name: "Lexi L.", photo_url: null, member_since: "2025-03-01T12:00:00Z", town: "Delcambre",
  stats: { review_count: 1, avg_rating: 4, is_id_verified: false },
  listings: [{ id: "i1", title: "Oak dresser", price_cents: 12000, area_label: "New Iberia", photo_id: null, live_at: "2026-10-30T00:00:00Z" }],
  jobs: [] as (typeof JOB)[],
  helpr: { jobs_done: 1, categories: ["yard_work"], review_total: 1, reviews: [review("Good yard work", "helpr", 4)] },
  poster: { reviews: [] as ReturnType<typeof review>[], review_total: 0, avg_rating: null as number | null },
  wanted: [],
  blocked_by_me: false,
  blocked_user_id: null as string | null,
};

beforeEach(() => {
  rpc.mockReset();
  unblockUser.mockClear();
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const show = (page: Record<string, unknown>) => {
  rpc.mockResolvedValue({ data: page, error: null });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/u/lexi-l"]}><Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("Q4-30 FTU-0199: a job's price on a profile is the one Search shows", () => {
  it("FTU-0199 another member's job shows the viewer's take-home (searchJobPrice), a quote job says Quote, the viewer's own job shows its budget", async () => {
    const stamped = { ...JOB, id: "j1", helper_fee_flat_cents: 300 };
    const plain = { ...JOB, id: "j2", title: "Mow the yard", category: "yard_work", budget: 80 };
    const quote = { ...JOB, id: "j3", title: "Fix the fence", pricing_mode: "quote" };
    const mine = { ...JOB, id: "j4", title: "My own job", customer_id: "viewer" };
    show({ ...base, jobs: [stamped, plain, quote, mine], job_count: 4 });
    await screen.findByText("Clean the kitchen");
    const line = (title: string) => screen.getByText(title).nextElementSibling?.textContent ?? "";
    const fee = tierFeePercent(undefined, null);
    const want = (j: typeof JOB) => searchJobPrice({ ...j, budget: Number(j.budget) }, "viewer", fee, 0);
    expect(want(stamped)).not.toBe("$120");
    // Q3-09 V-180: someone else's job reads "Pays $X", so a newcomer knows they would be paid it.
    expect(line("Clean the kitchen")).toBe(`Cleaning · Lafayette · Pays ${want(stamped)}`);
    expect(want(plain)).not.toBe("$80");
    expect(line("Mow the yard")).toMatch(new RegExp(`· Pays ${want(plain)!.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}$`));
    expect(line("Fix the fence")).toMatch(/· Quote$/);
    expect(line("My own job")).toMatch(/· \$120$/);
  });

  it("FTU-0199 the read sends what the price needs, and the poster's id only to the poster", () => {
    const def = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("public_profile_by_handle")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def.length).toBeGreaterThan(5000);
    for (const k of ["pricing_mode", "urgent_fee", "is_group_job", "helpers_needed", "helper_fee_flat_cents", "helper_fee_percent"]) {
      expect(def).toContain(`'${k}', j.${k}`);
    }
    expect(def).toContain("'customer_id', CASE WHEN j.customer_id = (SELECT auth.uid()) THEN j.customer_id END");
  });
});

describe("Q4-30 FTU-0198: reviews a member got as a poster stay out of Helpr work", () => {
  it("FTU-0198 Helpr work counts only Helpr reviews, the poster reviews get their own list, and the trust line says as a Helpr", async () => {
    show({ ...base, poster: { reviews: [review("Paid fast", "poster"), review("Clear job notes", "poster", 3)], review_total: 2, avg_rating: 4 } });
    const helprWork = (await screen.findByRole("heading", { name: "Jobs done" })).closest("section")!;
    expect(helprWork.querySelector("[data-testid='pp-reviews-title']")?.textContent).toBe("Reviews · 1");
    expect(helprWork.textContent).toContain("Good yard work");
    expect(helprWork.textContent).not.toContain("Paid fast");
    const poster = screen.getByTestId("pp-poster-reviews");
    expect(poster.querySelector("[data-testid='pp-reviews-title']")?.textContent).toBe("From jobs posted · 2 reviews");
    expect(poster.textContent).toContain("Paid fast");
    expect(poster.textContent).toContain("Clear job notes");
    expect(screen.getByTestId("pp-trust").textContent).toBe("4.0 (1 review of their work) · 1 job done");
  });

  it("FTU-0198 a member reviewed only as a poster shows no Helpr work and no Helpr rating", async () => {
    show({
      ...base, stats: { review_count: 0, avg_rating: null, is_id_verified: false },
      helpr: { jobs_done: 0, categories: [], review_total: 0, reviews: [] },
      poster: { reviews: [review("Paid fast", "poster")], review_total: 1, avg_rating: 5 },
    });
    expect((await screen.findByTestId("pp-poster-reviews")).querySelector("[data-testid='pp-reviews-title']")?.textContent).toBe("From jobs posted · 1 review");
    expect(screen.queryByRole("heading", { name: "Jobs done" })).toBeNull();
    expect(screen.queryByTestId("pp-trust")).toBeNull();
  });

  it("FTU-0198 the read splits each review by side, and the page's stars and count are the Helpr side", () => {
    const def = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("public_profile_by_handle")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def).toContain("CASE WHEN rv.reviewee_id = j.customer_id THEN 'poster' ELSE 'helpr' END AS side");
    expect(def).toContain("FILTER (WHERE o.side = 'helpr')");
    expect(def).toContain("FILTER (WHERE o.side = 'poster')");
    expect(def).toContain("count(*) FILTER (WHERE rt.reviewee_id IS DISTINCT FROM jt.customer_id)::integer");
    expect(def).toContain("'poster', jsonb_build_object('reviews', v_poster_reviews");
  });
});

describe("Q4-30 FTU-0208: /u for someone you blocked", () => {
  it("FTU-0208 shows You blocked this person and Unblock, none of their details, no Hire me and no member actions; Unblock unblocks them", async () => {
    show({ ...base, jobs: [JOB], job_count: 1, blocked_by_me: true, blocked_user_id: "u-lexi" });
    const card = await screen.findByTestId("pp-blocked");
    expect(card.textContent).toContain("You blocked this person");
    expect(card.textContent).toContain("Their profile is hidden, and they can’t message you or apply to your jobs. Unblock them to see it again.");
    expect(screen.queryByText("Oak dresser")).toBeNull();
    expect(screen.queryByText("Clean the kitchen")).toBeNull();
    expect(screen.queryByTestId("pp-hire")).toBeNull();
    expect(screen.queryByTestId("pp-member-actions")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    await waitFor(() => expect(unblockUser).toHaveBeenCalledWith("viewer", "u-lexi"));
  });

  it("FTU-0208 a member you did not block shows their page as before", async () => {
    show(base);
    expect(await screen.findByText("Oak dresser")).toBeTruthy();
    expect(screen.queryByTestId("pp-blocked")).toBeNull();
    expect(screen.getByTestId("pp-hire")).toBeTruthy();
  });

  it("FTU-0208 the read tells only the blocker, and gives only them the id", () => {
    const def = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("public_profile_by_handle")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def).toContain("b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = v_p.user_id");
    expect(def).toContain("'blocked_by_me', coalesce(v_blocked_by_me, false)");
    expect(def).toContain("'blocked_user_id', CASE WHEN v_blocked_by_me THEN v_p.user_id END");
  });
});

describe("Q4-30 FTU-0198 FTU-0208: the new words are in Spanish", () => {
  it("FTU-0198 FTU-0208 every new key has a Spanish line that differs from the English", async () => {
    const { enPublic } = await import("@/lib/i18n/enPublic");
    const { esPublic } = await import("@/lib/i18n/esPublic");
    const keys = ["pub.pp.blockedTitle", "pub.pp.blockedBody", "pub.pp.unblock", "pub.pp.unblocking", "pub.pp.posterReviews1", "pub.pp.posterReviewsN", "pub.pp.trust1", "pub.pp.trustN"] as const;
    for (const k of keys) {
      expect(enPublic[k]).toBeTruthy();
      expect(esPublic[k]).toBeTruthy();
      expect(esPublic[k]).not.toBe(enPublic[k]);
    }
  });
});
