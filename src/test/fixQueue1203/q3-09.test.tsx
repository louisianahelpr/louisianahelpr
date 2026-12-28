/**
 * Fix queue 1203, Q3-09 (You, profiles, settings): the public profile /u/<handle>, You > Receipts and the host
 * automation "Add a calendar" form. One test per finding, named by its id.
 *
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx | label: wordInLang("pub.pp.tabJobsPosted", "Jobs posted") | label: "Jobs"
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx | label: jobReviews > 0 ? wordInLang("pub.pp.tabWorkReviews", "Work and reviews") : | label: false ? "" :
 * @mutate src/pages/u/PublicProfilePage.tsx |           {guestShell && <PublicProfileGuestIntro | {false && <PublicProfileGuestIntro
 * @mutate src/components/profile/publicProfile/profileCopy.ts |     : wordInLang("pub.pp.hireNoteGuest", `Free to look. You set the price and ${first} can say yes or no. | : wordInLang("pub.pp.hireNoteGuest", `Free to look.
 * @mutate src/pages/u/PublicProfilePage.tsx | noSkills: skills.length === 0 && (p.helpr.jobs_done ?? 0) === 0 | noSkills: false
 * @mutate src/pages/u/PublicProfilePage.tsx | <p className="mt-2 text-ds-14 text-foreground max-lg:order-3 | <p className="mt-2 text-ds-13 text-muted-foreground max-lg:order-3
 * @mutate src/pages/u/PublicProfilePage.tsx | {!isMe && <SectionSub text={sectionSubtitle("sale", first)} />} | {null}
 * @mutate src/components/profile/publicProfile/profileCopy.ts |   return wordInLang("pub.pp.pays", `Pays ${price}`, { price }); |   return price;
 * @mutate src/components/profile/publicProfile/profileCopy.ts |   return isMe ? wordInLang("pub.pp.openJobs", "Open jobs") : wordInLang("pub.pp.jobsTitle", `Jobs ${first} posted`, { first }); |   return "Open jobs";
 * @mutate src/pages/profile/Receipts.tsx |         kind: "order" as const,\n |
 * @mutate src/pages/profile/Receipts.tsx |       {r.kind && <span | {false && <span
 * @mutate src/pages/profile/Receipts.tsx | <EmptyState variant="inline" icon={ReceiptText} title={t("mny.rc.emptyTitle")} | <EmptyState variant="inline" icon={ReceiptText} title=""
 * @mutate src/pages/profile/Receipts.tsx | ) : phase === "offline-empty" && receipts.length === 0 ? ( | ) : false ? (
 * @mutate src/pages/profile/strSettings/AddCalendarForm.tsx |           aria-describedby="str-cleaning-notes-help" |
 * @mutate src/pages/u/PublicProfilePage.tsx | text-foreground max-lg:line-clamp-1 max-lg:text-ds-13 max-lg:font-medium max-lg:leading-tight max-lg:text-white" data-pp-list-title="" | text-foreground max-lg:sr-only" data-pp-list-title=""
 * @mutate src/pages/u/PublicProfilePage.tsx | {!isMe && search.get("from") === "declutter" && <DeclutterSellerLine d={p.declutter} />} | {null}
 * @mutate src/components/profile/publicProfile/profileBits.tsx | const total = d?.buyer_total ?? 0; | const total = d?.seller_total ?? 0;
 * @mutate src/components/profile/publicProfile/profileBits.tsx | const avg = d?.buyer_avg ?? null; | const avg = d?.seller_avg ?? null;
 * @mutate src/components/profile/publicProfile/profileBits.tsx | if (rated) parts.push(Number(avg).toFixed(1), | if (rated) parts.push(
 * @mutate src/pages/u/PublicProfilePage.tsx |         {ctaReady && !isMe && !team && bioInvitesContact(p.bio) && <BioReachLine first={first} />} | {null}
 * @mutate src/components/profile/publicProfile/profileBits.tsx | const REACH_OUT = /\b(reach out\| | const REACH_OUT = /\b(xreach outx\|
 * @mutate src/pages/u/PublicProfilePage.tsx | paysLabel(jobPrice(j), isMe \|\| j.customer_id != null) | paysLabel(j.budget == null ? null : `$${j.budget}`, isMe \|\| j.customer_id != null)
 * @mutate src/pages/u/PublicProfilePage.tsx |             {!isMe && <JobsFeeNote />} | {null}
 * @mutate src/pages/u/PublicProfilePage.tsx |       {p.listings.length === 0 && !isMe && search.get("from") === "declutter" && <Pane hidden={hide("reviews")}><DeclutterSellerLine d={p.declutter} /></Pane>} | {null}
 * @mutate src/pages/post-job/turnoverPrefill.ts | "Standard turnover clean." | "Standard turnover clean — please message for door code."
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const auth = vi.hoisted(() => ({ user: { id: "viewer" } as { id: string } | null, isReady: true }));
const tables = vi.hoisted(() => ({} as Record<string, unknown[]>));
const profilePage = vi.hoisted(() => ({ data: null as unknown }));
const net = vi.hoisted(() => ({ online: true }));
const rpcData = vi.hoisted(() => ({} as Record<string, unknown>));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "gte", "in", "not", "neq", "order", "limit", "is", "or"]) b[op] = () => b;
  b.maybeSingle = async () => ({ data: null, error: null });
  b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve);
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => (name === "public_profile_by_handle" ? { data: profilePage.data, error: null } : { data: rpcData[name] ?? [], error: null }),
    from: (t: string) => builder(t),
  },
}));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main data-shell="app">{children}</main> }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: ReactNode }) => <main data-shell="public">{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => auth }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: auth.user, profile: auth.user ? { handle: "someone-else" } : null, isLoading: false, loading: false }) }));
vi.mock("@/components/profile/publicProfile/PublicProfileMemberActions", () => ({ PublicProfileMemberActions: () => null }));
vi.mock("@/components/profile/publicProfile/PublicJobPhotos", () => ({ PublicJobPhotos: () => null, MyJobPhotosPicker: () => null }));
vi.mock("@/components/profile/publicProfile/PublicProfileMovingSale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/profile/publicProfile/PublicProfileMovingSale")>()),
  PublicProfileMovingSale: () => null,
  useMemberHasMovingSale: () => false,
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/lib/useOnlineStatus", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/useOnlineStatus")>();
  return { ...real, useOnlineStatus: () => ({ ...real.useOnlineStatus(), online: net.online }) };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { default: Receipts, orderReceipts } = await import("@/pages/profile/Receipts");
const { AddCalendarForm } = await import("@/pages/profile/strSettings/AddCalendarForm");
const { buildTurnoverPrefill } = await import("@/pages/post-job/turnoverPrefill");
const { JobPrice } = await import("@/components/dashboard/JobPrice");
const { tierFeePercent } = await import("@/lib/subscriptionTiers");

const REVIEW = { rating: 5, feedback: "Great", created_at: "2026-10-01T00:00:00Z", reviewer_name: "Ann", job_category: "yard_work", response_text: null, response_at: null };
const PAGE = {
  handle: "eli-b", name: "Eli B.", photo_url: null, member_since: "2025-03-01T12:00:00Z", town: "Lafayette", bio: null,
  skills: "Yard work", stats: { review_count: 1, avg_rating: 5, is_id_verified: false }, listing_count: 1, job_count: 2,
  listings: [{ id: "i1", title: "Oak dresser", price_cents: 500, current_price_cents: 500, area_label: "Mid City", photo_id: null, live_at: "2026-10-30T00:00:00Z" }],
  jobs: [
    { id: "j1", title: "Mow my yard", category: "yard_work", town: "Lafayette", budget: 40, pricing_mode: "fixed", date_needed: jobLocalDateISO(6) },
    { id: "j2", title: "Fix the fence", category: "handyman", town: "Lafayette", budget: 40, pricing_mode: "quote", date_needed: jobLocalDateISO(6) },
  ],
  helpr: { jobs_done: 3, categories: ["yard_work"], reviews: [REVIEW] },
  wanted: [],
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const showProfile = (page: Record<string, unknown> = PAGE, url = "/u/eli-b") => {
  profilePage.data = page;
  return render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[url]}><Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
};
const showAt = (ui: ReactNode) => render(
  <QueryClientProvider client={client()}><MemoryRouter initialEntries={["/profile?tab=receipts"]}>{ui}</MemoryRouter></QueryClientProvider>,
);
const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

beforeEach(() => {
  auth.user = { id: "viewer" };
  net.online = true;
  for (const k of Object.keys(tables)) delete tables[k];
  for (const k of Object.keys(rpcData)) delete rpcData[k];
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe("Q3-09 public profile /u/<handle>", () => {
  it("V-173: the phone tabs read 'Jobs posted' and 'Work and reviews', and a member with reviews opens on that tab", async () => {
    showProfile();
    const bar = await screen.findByTestId("pp-tabs");
    const labels = within(bar).getAllByRole("tab").map((t) => flat(t.textContent));
    expect(labels).toContain("Jobs posted2");
    expect(labels).toContain("Work and reviews");
    expect(labels).not.toContain("Work");
    await waitFor(() => expect(within(bar).getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.getAttribute("data-pp-tab")).toBe("work"));
  });

  it("V-174: a guest on a shared profile is told what Louisiana Helpr is, with a How it works link; a member is not", async () => {
    auth.user = null;
    const first = showProfile();
    const intro = await screen.findByTestId("pp-guest-intro");
    expect(flat(intro.textContent)).toContain("Louisiana Helpr: hire local help, find paid jobs near you, and buy and sell used stuff in Louisiana. Free to join.");
    expect(within(intro).getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/#how-it-works");
    first.unmount();
    auth.user = { id: "viewer" };
    showProfile();
    await screen.findByTestId("pp-hire");
    expect(screen.queryByTestId("pp-guest-intro")).toBeNull();
  });

  it("FTU-0202 V-175: the note under Hire me says you set the price and they can say no, at 14px in full ink", async () => {
    auth.user = null;
    const guest = showProfile();
    const g = (await screen.findByTestId("pp-hire")).querySelector("[data-pp-hire-note]")!;
    expect(flat(g.textContent)).toBe("Free to look. You set the price and Eli can say yes or no. You pay only when you hire, and your payment is held safely until the work is done.");
    expect(g.className).toContain("text-ds-14");
    expect(g.className).toContain("text-foreground");
    expect(g.className).not.toContain("text-muted-foreground");
    guest.unmount();
    auth.user = { id: "viewer" };
    showProfile();
    const m = (await screen.findByTestId("pp-hire")).querySelector("[data-pp-hire-note]")!;
    expect(flat(m.textContent)).toBe("Offer Eli a job at your price. They can say yes or no, and your payment is held safely until the work is done.");
  });

  it("FTU-0197: a member with no skills and no jobs done gets a Hire me note that says so", async () => {
    showProfile({ ...PAGE, skills: null, helpr: { jobs_done: 0, categories: [], reviews: [] } });
    const note = (await screen.findByTestId("pp-hire")).querySelector("[data-pp-hire-note]")!;
    expect(flat(note.textContent)).toMatch(/^Eli hasn’t listed skills yet\. Offer a job at your price and they can say yes or no\./);
  });

  it("V-176: For sale, the posted jobs and Jobs done each say in one line what they are", async () => {
    showProfile();
    await screen.findByTestId("pp-hire");
    const subs = [...document.querySelectorAll("[data-pp-section-sub]")].map((e) => flat(e.textContent));
    expect(subs).toEqual(["Used things Eli is selling.", "Eli is paying someone to do these.", "Work Eli was hired for here."]);
  });

  it("V-180: the posted jobs are 'Jobs Eli posted' and a figure reads 'Pays $X'; a quote stays 'Quote'", async () => {
    showProfile();
    expect(await screen.findByRole("heading", { name: "Jobs Eli posted" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Open jobs" })).toBeNull();
    const line = (t: string) => flat(screen.getByText(t).nextElementSibling?.textContent);
    expect(line("Mow my yard")).toMatch(/ · Pays \$\d+(\.\d{2})?$/);
    expect(line("Fix the fence")).toMatch(/ · Quote$/);
  });
});

describe("Q3-09 public profile, second pass", () => {
  it("V-178: a phone item tile shows the item's name on the photo, one line above the price, not only to screen readers", async () => {
    showProfile();
    const grid = await screen.findByTestId("pp-listings-grid");
    const title = grid.querySelector("[data-pp-list-title]")!;
    expect(flat(title.textContent)).toBe("Oak dresser");
    const cls = title.className.split(/\s+/);
    expect(cls).not.toContain("max-lg:sr-only");
    expect(cls).toEqual(expect.arrayContaining(["max-lg:line-clamp-1", "max-lg:text-white", "max-lg:text-ds-13"]));
    expect(grid.querySelectorAll("[data-pp-list-title]").length).toBeGreaterThan(0);
  });

  it("FTU-0196: a buyer who taps the seller from Declutter lands on For sale with the seller's stars, count and sold", async () => {
    const page = { ...PAGE, declutter: { sold: 12, review_total: 7, avg_rating: 4.8, buyer_total: 6, buyer_avg: 4.8, seller_total: 1, seller_avg: 5, reviews: [] } };
    const first = showProfile(page, "/u/eli-b?from=declutter");
    const bar = await screen.findByTestId("pp-tabs");
    await waitFor(() => expect(within(bar).getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.getAttribute("data-pp-tab")).toBe("sale"));
    const line = document.querySelector("section[aria-labelledby=\"pp-listings\"] [data-pp-seller-line]");
    expect(flat(line?.textContent)).toBe("As a seller:4.8 · 6 reviews from buyers · 12 sold");
    first.unmount();
    // A seller with nothing yet says so; the line is only for a buyer who came from Declutter.
    const fresh = showProfile({ ...PAGE, declutter: { sold: 0, review_total: 0, avg_rating: null, buyer_total: 0, buyer_avg: null, seller_total: 0, seller_avg: null, reviews: [] } }, "/u/eli-b?from=declutter");
    await screen.findByTestId("pp-listings-grid");
    expect(flat(document.querySelector("[data-pp-seller-line]")?.textContent)).toBe("As a seller:new here, no reviews from buyers yet");
    fresh.unmount();
    showProfile(page);
    await screen.findByTestId("pp-listings-grid");
    expect(document.querySelector("[data-pp-seller-line]")).toBeNull();
  });
});

describe("Q3-09 public profile, review pass", () => {
  it("V-181: a bio that says to reach out gets one line saying how (Hire me, then message about the job); a plain bio does not", async () => {
    auth.user = null;
    const guest = showProfile({ ...PAGE, bio: "Reach out anytime with ideas or problems." });
    await screen.findByTestId("pp-bio");
    expect(flat(document.querySelector("[data-pp-bio-reach]")?.textContent)).toBe("To reach Eli, tap Hire me and send a job offer. Once it’s sent, you can message each other about the job.");
    guest.unmount();
    auth.user = { id: "viewer" };
    const member = showProfile({ ...PAGE, bio: "Llámame si necesitas ayuda." });
    await screen.findByTestId("pp-bio");
    expect(document.querySelector("[data-pp-bio-reach]")).not.toBeNull();
    member.unmount();
    showProfile({ ...PAGE, bio: "I mow yards in Lafayette." });
    await screen.findByTestId("pp-bio");
    expect(document.querySelector("[data-pp-bio-reach]")).toBeNull();
    // Still no Message button on a profile (owner: only the poster can message).
    expect(screen.queryByRole("button", { name: /^message/i })).toBeNull();
  });

  it("V-172: a guest sees the same take-home on the profile row as the Jobs browse card shows ($80 job), with a fees link", async () => {
    auth.user = null;
    rpcData.get_public_platform_settings = [{ onboarding_fee_cents: 200 }];
    const job = { id: "j9", title: "Help move furniture", category: "moving", town: "New Orleans", budget: 80, pricing_mode: "fixed", date_needed: jobLocalDateISO(6), urgent_fee: 0, is_group_job: false, helpers_needed: 1, helper_fee_flat_cents: null, helper_fee_percent: null };
    const view = showProfile({ ...PAGE, jobs: [job], job_count: 1 });
    // The Jobs browse card's money chip (JobCard renders JobPrice) for the same job and the same guest.
    const chip = render(
      <QueryClientProvider client={client()}>
        <JobPrice budget={80} effectiveFee={tierFeePercent(undefined, null)} urgentFee={0} helpersNeeded={1} feeStamp={job} variant="chip" />
      </QueryClientProvider>,
    );
    let browse = "";
    await waitFor(() => {
      browse = flat(chip.container.querySelector(".money-chip")?.firstChild?.textContent);
      expect(browse).toMatch(/^\$\d+(\.\d{2})?$/);
      expect(browse).not.toBe("$80");
      expect(flat(within(view.container).getByText("Help move furniture").nextElementSibling?.textContent)).toBe(`Moving · New Orleans · Pays ${browse}`);
    });
    const note = view.container.querySelector("[data-pp-jobs-fee-note]")!;
    expect(flat(note.textContent)).toBe("Pay shown is what you’d take home, the same as on the Jobs list. What are the fees?");
    expect(within(note as HTMLElement).getByRole("link", { name: "What are the fees?" }).getAttribute("href")).toBe("/fees");
  });

  it("FTU-0196: a Declutter seller with no live listings still shows the seller line to a buyer from Declutter", async () => {
    const page = { ...PAGE, listings: [], listing_count: 0, declutter: { sold: 3, review_total: 0, avg_rating: null, buyer_total: 0, buyer_avg: null, seller_total: 0, seller_avg: null, reviews: [] } };
    const first = showProfile(page, "/u/eli-b?from=declutter");
    await screen.findByTestId("pp-hire");
    expect(flat(document.querySelector("[data-pp-seller-line]")?.textContent)).toBe("As a seller:3 sold");
    first.unmount();
    showProfile(page);
    await screen.findByTestId("pp-hire");
    expect(document.querySelector("[data-pp-seller-line]")).toBeNull();
  });
});

describe("Q3-09 You > Receipts", () => {
  it("V-379: receipts say they are what you paid for, and each row is tagged with what it was", async () => {
    expect(orderReceipts([{ id: "o1", status: "paid", total_cents: 1200, paid_at: "2026-11-28T15:00:00Z" }])[0].kind).toBe("order");
    tables.declutter_orders = [{ id: "o1", status: "paid", total_cents: 1200, paid_at: "2026-11-28T15:00:00Z" }];
    showAt(<Receipts />);
    const row = await waitFor(() => {
      const r = document.querySelector("[data-receipts] [data-receipt-kind]");
      expect(r).not.toBeNull();
      return r!;
    });
    expect(row.getAttribute("data-receipt-kind")).toBe("order");
    expect(row.textContent).toBe("Bought");
    expect(flat(document.querySelector("[data-receipts-intro]")?.textContent)).toBe("Jobs you paid for and things you bought, with a receipt for each.");
  });

  it("V-381: no receipts shows the empty card: a title, one plain line and Post a job", async () => {
    showAt(<Receipts />);
    expect(await screen.findByText("No receipts yet")).toBeTruthy();
    expect(screen.getByText("When you pay for a job, buy something in Declutter (our local garage sale) or buy a gift card, your receipt shows up here.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Post a job" }).getAttribute("href")).toBe("/post-job");
    expect(document.body.textContent).not.toContain("Nothing paid by card yet");
  });

  it("V-381: offline with nothing loaded says it is offline, never the 'No receipts yet' card (Q571)", async () => {
    net.online = false;
    onlineManager.setOnline(false);
    showAt(<Receipts />);
    expect(await screen.findByText("You're offline.")).toBeTruthy();
    expect(screen.getByText("Your receipts will load here as soon as you're back online.")).toBeTruthy();
    expect(screen.queryByText("No receipts yet")).toBeNull();
  });
});

describe("Q3-09 host automation: Add a calendar", () => {
  it("FTU-0625: Cleaning notes say they are public and where door codes go; the drafted job's fallback asks for no code", () => {
    render(<AddCalendarForm onAdd={() => undefined} loading={false} />);
    const input = screen.getByLabelText("Cleaning notes (optional)");
    expect(input.getAttribute("aria-describedby")).toBe("str-cleaning-notes-help");
    expect(input.getAttribute("placeholder")).toBe("e.g. 2 beds, 1 bath. Strip beds, restock coffee.");
    expect(flat(document.getElementById("str-cleaning-notes-help")?.textContent)).toBe("Goes in your public job description. Put door, lockbox or Wi-Fi codes in “Access & parking notes” when you post. Only the Helpr you book sees those.");
    const p = buildTurnoverPrefill({
      id: "t1", checkout_date: "2026-12-20", job_id: null,
      str_calendar_connections: { property_name: "Lakehouse", property_address: null, cleaning_budget: 80, cleaning_notes: null },
    });
    expect(p.description).toContain("Standard turnover clean.");
    expect(p.description).not.toMatch(/door code/i);
  });
});
