/**
 * Profile audit 12-27, the small ones. PRO-15 exact amounts in the auto-tip example; PRO-16 the $3 minimum said plainly;
 * PRO-18/19 the pet form and card; PRO-20 a long "total earned"; PRO-21 the public page on a phone; PRO-23 Spanish.
 *
 * @mutate src/pages/profile/AutoTipExample.tsx |         <span className="font-semibold">${formatPriceExact(example)}</span> |         <span className="font-semibold">${Math.round(example)}</span>
 * @mutate src/pages/profile/AutoTipExample.tsx |       {isPercent && ( |       {false && (
 * @mutate src/pages/profile/petProfiles/PetCard.tsx |           {(pet.weight_lbs != null \|\| pet.color_markings) && ( |           {false && (
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |   const long = Math.max(earned.length, tips.length) >= 9; |   const long = false;
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |   const dcReviews = jobReviews > 0 ? 0 : (p.declutter?.review_total ?? 0); |   const dcReviews = p.declutter?.review_total ?? 0;
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |     b.scrollLeft += from - (b.clientWidth - tab.offsetWidth) / 2; |     void from;
 * @mutate src/components/profile/publicProfile/PublicJobPhotos.tsx | data-pp-photo-month="">{jobPhotoMonth(ph.month)}</p> | data-pp-photo-month="">{caption(ph.category, ph.month)}</p>
 * @mutate src/pages/u/PublicProfilePage.tsx | <Star className="h-3.5 w-3.5 shrink-0" aria-hidden />{trust} | <Star className="h-3.5 w-3.5" aria-hidden />{trust}
 * @mutate src/components/profile/publicProfile/profileBits.tsx |   return known ? wordInLang(`jc.${known}`, skillWords(saved)) : skillWords(saved); |   return skillWords(saved);
 * @mutate src/pages/profile/giftCards/GiftCardPreview.tsx | {wordInLang("gc.fromWho", `from ${senderName}`, { who: senderName })} | from {senderName}
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

const TIPPER = "00000000-0000-4000-8000-000000000002";
const HELPR = "00000000-0000-4000-8000-000000000003";
const TIP = "6c1e5b2a-1d2e-4f00-8a00-0123456789ab";
const db = vi.hoisted(() => ({ me: "", rows: {} as Record<string, unknown>, people: [] as unknown[], photos: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const chain = {
        select: () => chain, eq: () => chain,
        maybeSingle: async () => ({ data: db.rows[table] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
      };
      return chain;
    },
    rpc: async (fn: string) => ({ data: fn === "public_profile_work_photos" ? db.photos : db.people, error: null }),
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: db.me }, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => null, useJobTakeHomeFeeDollars: () => null }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

import { AutoTipExample } from "@/pages/profile/AutoTipExample";
import { PetCard } from "@/pages/profile/petProfiles/PetCard";
import type { PetProfile } from "@/pages/profile/petProfiles/types";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { PublicProfileTabs, preferredProfileTab, profileTabs, type ProfileTab } from "@/components/profile/publicProfile/PublicProfileTabs";
import { PublicJobPhotos } from "@/components/profile/publicProfile/PublicJobPhotos";
import { PublicProfileReviews } from "@/components/profile/publicProfile/PublicProfileReviews";
import { PublicProfileOwnerSteps } from "@/components/profile/publicProfile/PublicProfileOwnerSteps";
import { jobsDoneWords, kindWord, skillWord } from "@/components/profile/publicProfile/profileBits";
import { GiftCardPreview } from "@/pages/profile/giftCards/GiftCardPreview";
import { GIFT_OCCASIONS } from "@/pages/profile/giftCards/giftCardDesigns";
import TipMoment from "@/pages/tips/TipMoment";
import type { PublicProfile } from "@/lib/profileLink/api";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const spanish = async () => { setLang("es"); await ensureLangLoaded(); };
const wrap = (ui: ReactNode, at = "/") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}><Routes><Route path="/tips/:tipId" element={<TipMoment />} /><Route path="*" element={<>{ui}</>} /></Routes></MemoryRouter>
  </QueryClientProvider>,
);
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("PRO-15 / PRO-16: the auto-tip example", () => {
  it("names one exact amount all the way through", () => {
    render(<AutoTipExample example={12.5} isPercent cappedByMax numericValue={10} uncapped={15} numericCap={12.5} />);
    expect(text()).toContain("job you'd tip $12.50, 10% would be $15, held to your $12.50 maximum. Your Helpr receives all $12.50;");
    expect(text()).not.toMatch(/\$13(?!\.)/); // the card total has cents of its own ($13.xx)
  });
  it("a percent tip says small jobs may not tip; a fixed one never falls under the minimum", () => {
    const { rerender } = render(<AutoTipExample example={15} isPercent cappedByMax={false} numericValue={10} uncapped={15} numericCap={null} />);
    expect(text()).toContain("Tips start at $3, so small jobs may not tip on their own.");
    rerender(<AutoTipExample example={5.5} isPercent={false} cappedByMax={false} numericValue={5.5} uncapped={null} numericCap={null} />);
    expect(text()).toContain("job you'd tip $5.50.");
    expect(text()).not.toContain("Tips start at");
  });
});

describe("PRO-19: the pet card on a phone", () => {
  it("shows the weight and the markings that were saved", () => {
    const pet = { id: "p1", name: "Boudin", species: "dog", breed: "Catahoula", weight_lbs: 62, color_markings: "Blue merle, white chest" } as unknown as PetProfile;
    render(<PetCard pet={pet} isExpanded onToggle={() => {}} onEdit={() => {}} onRequestDelete={() => {}} deletePending={false} />);
    expect(screen.getByText("62 lbs · Blue merle, white chest")).toBeTruthy();
  });
});

describe("PRO-20: a long total earned", () => {
  const card = (earnedDollars: number, tipsDollars: number) => render(
    <EarningsSummaryCard loading={false} range="lifetime" onRangeChange={() => {}} earnedDollars={earnedDollars} jobCount={9} tipsDollars={tipsDollars} tipCount={3} inProgressCount={0} />,
  );
  const grid = () => document.querySelector("[data-earned-tips]")!.parentElement!.className.split(" ");
  it("puts the tips on their own row on a phone, side by side from sm", () => {
    card(5071.35, 81);
    expect(grid()).toEqual(expect.arrayContaining(["grid-cols-1", "sm:grid-cols-2"]));
    cleanup();
    card(357, 1200);
    expect(grid()).toContain("grid-cols-1");
  });
  it("a short one stays side by side", () => {
    card(357, 81);
    expect(grid()).toContain("grid-cols-2");
    expect(grid()).not.toContain("grid-cols-1");
  });
});

describe("PRO-21: a public profile on a phone", () => {
  const review = { rating: 5, feedback: "Great", created_at: "2026-10-01T12:00:00Z", reviewer_name: "Ann L.", job_category: "yard_work", response_text: "Thanks", response_at: null };
  const page = (over: object) => ({ listings: [], jobs: [], wanted: [], portfolio_urls: [], helpr: { jobs_done: 212, categories: [], reviews: [review] }, declutter: { review_total: 12 }, ...over }) as unknown as PublicProfile;

  it("all reviews are in one tab", () => {
    expect(profileTabs(page({}), { isMe: false, skillCount: 0 }).map((t) => t.label)).toEqual(["Work and reviews"]);
    expect(preferredProfileTab(page({}), null)).toBe("work");
    // Only Declutter reviews: they keep their own tab.
    expect(profileTabs(page({ helpr: { jobs_done: 0, categories: [], reviews: [] } }), { isMe: false, skillCount: 0 }).map((t) => t.label)).toEqual(["Reviews"]);
    const src = blankComments(readFileSync("src/pages/u/PublicProfilePage.tsx", "utf8"));
    expect(src).toContain('hidden={reviewsTab ? hide("reviews") : `${hide("work")} max-lg:order-last`}');
    expect(src).toContain("headingOnPhone={!reviewsTab}");
    expect(src).toContain('<Star className="h-3.5 w-3.5 shrink-0" aria-hidden />{trust}');
  });

  it("brings the open tab into view", () => {
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(600);
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(320);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(140);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) { return { left: this.getAttribute("data-pp-tab") === "work" ? 290 : 0, top: 0, bottom: 0 } as DOMRect; });
    const tabs: ProfileTab[] = [{ key: "sale", label: "For sale" }, { key: "jobs", label: "Jobs posted" }, { key: "work", label: "Work and reviews" }];
    render(<PublicProfileTabs tabs={tabs} active="work" onSelect={() => {}} stickyClassName="top-0" />);
    expect(screen.getByTestId("pp-tabs").scrollLeft).toBe(200); // 290 from the left, centred in 320
    vi.restoreAllMocks();
  });

  it("a job photo's caption is its month; the kind of work stays in the button's name", async () => {
    db.photos = [{ id: "ph1", category: "yard_work", month: "2026-11" }];
    wrap(<PublicJobPhotos handle="eli-b" />);
    expect((await screen.findByRole("button", { name: /Yard work · Nov 2026/ }))).toBeTruthy();
    expect(document.querySelector("[data-pp-photo-month]")?.textContent).toBe("Nov 2026");
  });

  it("PRO-23: the public page's lines read in Spanish", async () => {
    await spanish();
    expect(jobsDoneWords(212)).toBe("212 trabajos hechos");
    expect(kindWord("yard_work")).toBe("Jardinería");
    expect([skillWord("Yard work"), skillWord("Moving help"), skillWord("Boat detailing")]).toEqual(["Jardinería", "Mudanzas", "Boat detailing"]);
    const many = Array.from({ length: 5 }, () => review);
    wrap(<><PublicProfileReviews reviews={many} total={137} first="Eli" /><PublicProfileOwnerSteps p={{ handle: "eli-b", photo_url: null, bio: null, skills: null }} /></>);
    expect(text()).toContain("Reseñas · 137");
    expect(text()).toContain("Ver las 137 reseñas");
    expect(text()).toContain("Respuesta de Eli");
    expect(text()).toMatch(/Jardinería · octubre de 2026/);
    expect(text()).toContain("Esto es lo que ven los demás cuando comparte su enlace.");
    expect(text()).not.toMatch(/Reviews|See all|Reply from|Finish your page|Edit profile|Add a|Write a line/);
  });
});

describe("PRO-23: the tip page and the gift card in Spanish", () => {
  it("the Helpr's tip page has no English line", async () => {
    await spanish();
    db.me = HELPR;
    db.people = [{ user_id: TIPPER, full_name: "Lexi Lane" }, { user_id: HELPR, full_name: "Hallie Hart" }];
    db.rows = {
      tips: { id: TIP, amount: 3, job_id: "j1", tipper_id: TIPPER, helper_id: HELPR, payment_status: "paid", created_at: "2026-11-10T07:11:00Z" },
      jobs: { title: "Colgar repisas", budget: 40, urgent_fee: 0, helpers_needed: 1, is_group_job: false, status: "completed", payment_status: "payout_pending", disputed_at: null, helper_fee_flat_cents: null, helper_fee_percent: 10 },
    };
    wrap(null, `/tips/${TIP}`);
    expect(await screen.findByText("Lexi le dio una propina")).toBeTruthy();
    expect(text()).toMatch(/Su pago por el trabajo.*Propina \(toda para usted\).*Total de este trabajo/);
    expect(text()).not.toMatch(/tipped you|Your pay|Total from|all of it|Say thanks/);
  });
  it("the gift card says who it is from in Spanish", async () => {
    await spanish();
    render(<GiftCardPreview design={GIFT_OCCASIONS[0].designs[0]} amount={25} senderName="Hallie H." />);
    expect(screen.getByText("de Hallie H.")).toBeTruthy();
  });
});
