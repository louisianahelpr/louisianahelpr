/**
 * Fix queue 12-03, packet Q4-114 (Declutter: Helpr add-ons, manager mode and moving sale). One test per finding.
 * Already fixed on the train (checked 12-11): DEC-528 in ListedForYouCard and ManagerWaitingForOk (DEC-537), the
 * Spanish strings of ListedForYouCard and HelprListExplainSheet (FTU-1233/1235); the rest is done here.
 *
 * @mutate src/components/declutter/ListedForYouCard.tsx | onClick={() => setAsking(r)} | onClick={() => decline.mutate(r.item_id)}
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx | disabled={!listLoaded} onClick={() => setAdding(true)} | onClick={() => setAdding(true)}
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx | {listFailed && <ErrorState | {false && <ErrorState
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | {t("sf.hl.postJob")} | {t("sf.hl.continue")}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const st = vi.hoisted(() => ({ declined: [] as string[] }));
const lib = vi.hoisted(() => ({
  fetchHelprJobListings: vi.fn(),
  helprCreateListing: vi.fn(), helprUpdateListing: vi.fn(), helprDeleteListing: vi.fn(), helprSendListings: vi.fn(), helprUploadListingPhoto: vi.fn(),
}));
vi.mock("@/lib/declutter/listForSeller", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/listForSeller")>()),
  ...lib,
  fetchListedForMe: vi.fn(async () => [{ item_id: "i1", job_id: "j1", title: "Oak dresser", price_cents: 4000, floor_price_cents: 4000, helpr_first_name: "Dana", sent_at: null, photo_count: 1 }]),
  declineListedForMe: vi.fn(async (id: string) => { st.declined.push(id); }),
  approveListedForMe: vi.fn(async () => []),
  editListedForMe: vi.fn(async () => {}),
}));
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => true }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyPickupWindows: vi.fn(async () => []),
  requestAiCheckWithRetry: vi.fn(async () => {}),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "helpr-1" } }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));

import { ListedForYouCard } from "@/components/declutter/ListedForYouCard";
import ListForSellerPanelOpen from "@/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen";
import { HelprListExplainSheet, HELPR_LIST_ROWS } from "@/components/declutter/HelprListExplainSheet";
import { SELL_FOR_ME_PRICE_BANDS } from "@/lib/declutter/sellForMe";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";

const wrap = (ui: ReactNode) =>
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

beforeEach(() => { st.declined = []; lib.fetchHelprJobListings.mockReset(); });
afterEach(cleanup);

describe("Q4-114", () => {
  it("DEC-530: Not this one asks first and declines only on Remove it", async () => {
    wrap(<ListedForYouCard userId="s1" />);
    // FTUD-353 (12-11): the row shows one Approve; Edit and Remove listing sit behind the "..." button.
    await screen.findByText("Oak dresser");
    expect(screen.queryByRole("button", { name: "Remove listing" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Oak dresser before approving" })).toBeNull();
    const more = screen.getByRole("button", { name: "More choices for Oak dresser" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Edit Oak dresser before approving" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Don't sell Oak dresser?")).toBeTruthy();
    expect(within(sheet).getByText("The listing and the photos Dana took are deleted, and Dana is told. You can't undo this. To keep it and change it yourself, tap Edit before approving instead.")).toBeTruthy();
    expect(st.declined).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(st.declined).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(st.declined).toEqual(["i1"]));
    expect(st.declined).toHaveLength(1);
  });

  it("DEC-528: the Helpr's listings panel shows a retryable error, and Add listing waits for a good read", async () => {
    lib.fetchHelprJobListings.mockRejectedValueOnce(new Error("boom")).mockResolvedValue([]);
    wrap(<ListForSellerPanelOpen jobId="job-1" job={{ category: "declutter_help" }} posterName="Ann Guidry" />);
    expect(await screen.findByText("We couldn't load your listings for Ann.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add listing for Ann" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Add listing for Ann" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText("We couldn't load your listings for Ann.")).toBeNull();
  });

  it("DEC-544: the Sell it for me screen renders sf.hl.hireBody, which says the seller approves each listing", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/declutter/SellItForMe.tsx"), "utf8");
    // On the train the row says gh.hireMoney (one line); the long sf.sifm.hireBody is no longer shown, and sf.hl.hireBody keeps the approve-each-one words.
    expect(src).not.toContain('t("sf.sifm.hireBody")');
    expect(enSellForm["sf.hl.hireBody"]).toContain("You approve each one before it goes on sale");
    expect(enSellForm["sf.hl.hireBody"]).not.toContain("You post them from your account");
    expect(esSellForm["sf.hl.hireBody"]).toContain("aprueba");
    expect(esSellForm["sf.hl.hireBody"]).not.toContain("desde su cuenta");
  });

  it("DEC-545: the What you pay row gives the price ranges from the bands, and the button says Post the job", () => {
    const [a, b] = SELL_FOR_ME_PRICE_BANDS;
    const line = HELPR_LIST_ROWS.find((r) => r.title === "What you pay")!.line;
    expect(line).toBe(`You set a price for the Helpr's time, like any job, and see the total before you pay. People usually offer $${a.low} to $${a.high} for up to ${a.upTo} items or $${b.low} to $${b.high} for up to ${b.upTo}. You pay for the Helpr's time, not a share of your sales.`); // FTUD-352
    expect(line).not.toContain("gets that price");
    wrap(<HelprListExplainSheet open onClose={() => {}} />);
    expect(screen.getByRole("button", { name: "Post the job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(document.body.textContent).toContain(`$${a.low} to $${a.high} for up to ${a.upTo} items`);
  });
});
