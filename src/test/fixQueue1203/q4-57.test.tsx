/**
 * Fix queue 12-03, Q4-57 (Declutter: Helpr add-ons, manager mode and moving sale). One test per finding, tagged with
 * its id; the findings on the Helpr's list-for-seller form that are about its looks share one test named with all of
 * their ids.
 *
 * @mutate src/components/declutter/useHaulRowActions.ts |       const ids = finishBookingIds(row, rows); |       const ids = [row.item_id];
 * @mutate src/components/declutter/DeclutterHaulAway.tsx |   if (!job.lead) return | if (false) return
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | {!bookedOnly && <h3 className="text-ds-13 font-semibold"> | {!bookedOnly && <p className="text-ds-13 font-semibold">
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | open: "ddw.add.st.waiting", | open: "ddw.add.posted",
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx |   pending_approval: "ddw.add.st.check", |   pending_approval: "ddw.add.posted",
 * @mutate src/components/declutter/DeclutterAddHelpr.tsx | disputed: "ddw.add.st.problem", | disputed: "ddw.add.posted",
 * @mutate src/components/declutter/DeclutterHaulAway.tsx | job.n > 1 ? t("dsl.haul.putBackOne") | false ? t("dsl.haul.putBackOne")
 * @mutate src/lib/declutter/movingDayJob.ts |   { key: "truck", label: "Truck needed", placeholder: "[yes or no]", | { key: "truck", label: "Truck needed", placeholder: "",
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx |       } else if (createdId.current) { |       } else if (false) {
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx |                     onClick={() => setAsking(r)}>{t("lfs.delete")}</Button> |                     onClick={() => remove.mutate(r.item_id)}>{t("lfs.delete")}</Button>
 * @mutate src/components/declutter/DeclutterHomeView.tsx |         <TabletSellRow userId={userId} />{movingOutOn && <Suspense fallback={null}><YourMovingSaleCard userId={userId} /></Suspense>} |         <TabletSellRow userId={userId} />
 * @mutate src/components/declutter/BulkActions.tsx |         {!bulk.selecting && action} |
 * @mutate src/components/declutter/YourMovingSaleCard.tsx | queryKey: ["declutter", "moving-sale", userId] | queryKey: ["declutter", "my-moving-sale", userId]
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx | useState(() => (editing ? "" : getCity(town ?? ""))) | useState("")
 * @mutate src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx | disabled={remove.isPending \|\| adding \|\| !!editing} | disabled={remove.isPending}
 * @mutate src/lib/declutter/haulAwayLink.ts | (r) => !shown \|\| shown.has(r.item_id) | () => true
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { haulJobLead } from "@/lib/declutter/haulAwayLink";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const nav = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<object>()), useNavigate: () => nav }));
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "helpr-1" } }) }));
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
const lfs = vi.hoisted(() => ({
  fetchHelprJobListings: vi.fn(), helprCreateListing: vi.fn(), helprUpdateListing: vi.fn(), helprDeleteListing: vi.fn(),
  helprSendListings: vi.fn(), helprUploadListingPhoto: vi.fn(),
}));
vi.mock("@/lib/declutter/listForSeller", () => lfs);
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), requestAiDraftFromPhotos: vi.fn(() => new Promise(() => {})) }));
const setup = vi.hoisted(() => ({ fetchSetupHelpr: vi.fn() }));
vi.mock("@/lib/declutter/setupHelpr", async (orig) => ({ ...(await orig<object>()), fetchSetupHelpr: setup.fetchSetupHelpr }));
const moves = vi.hoisted(() => ({ fetchMyMoveOutDate: vi.fn(), setMoveOutDate: vi.fn(), fetchMyMoveItems: vi.fn(async () => []) }));
vi.mock("@/lib/declutter/moves", async (orig) => ({ ...(await orig<object>()), ...moves }));
const sale = vi.hoisted(() => ({ fetchSellerMovingSale: vi.fn() }));
vi.mock("@/lib/declutter/movingSale", async (orig) => ({ ...(await orig<object>()), ...sale }));
const share = vi.hoisted(() => ({ shareNative: vi.fn() }));
vi.mock("@/lib/nativeShare", async (orig) => ({ ...(await orig<object>()), ...share }));
const release = vi.hoisted(() => ({ releaseHaulJob: vi.fn() }));
vi.mock("@/components/declutter/releaseHaulJob", () => release);
vi.mock("@/lib/declutter/haulAway", () => ({ cancelHaulAway: vi.fn() }));

import { useHaulRowActions } from "@/components/declutter/useHaulRowActions";
import { HaulAwayItemActions } from "@/components/declutter/DeclutterHaulAway";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { AddHelprPanel } from "@/components/declutter/DeclutterAddHelpr";
import { buildMovingDayPrefill } from "@/lib/declutter/movingDayJob";
import { detailsBlocker, PLACEHOLDER_BLOCK } from "@/pages/post-job/detailsBlocker";
import ListForSellerPanelOpen from "@/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen";
import YourMovingSaleCard from "@/components/declutter/YourMovingSaleCard";
import { BulkHeading } from "@/components/declutter/BulkActions";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enListForSeller";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclDeliver";
import "@/lib/i18n/enDeclSell";

const ROOT = resolve(__dirname, "../../..");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);
const mount = (ui: ReactNode) => render(ui, { wrapper: wrap });

beforeAll(() => {
  if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const haulRow = (id: string, over: Partial<HaulAwayRow> = {}): HaulAwayRow => ({
  item_id: id, title: id, description: "", delivery_size: "small", item_status: "ended", state: "unpaid", eligible_at: null,
  job_id: "job-1", pickup_group: "g", photo_paths: [], job_hold: "job_open", ...over,
});

describe("Q4-57", () => {
  it("DEC-541: Finish booking re-posts every unpaid item on that job, and shows its buttons once per job", async () => {
    const rows = [haulRow("a"), haulRow("b"), haulRow("c"), haulRow("d", { job_id: "job-2" }), haulRow("e", { state: "booked" })];
    release.releaseHaulJob.mockResolvedValue(undefined);
    const { result } = renderHook(() => useHaulRowActions(rows), { wrapper: wrap });
    await act(async () => { await result.current.finishBooking.mutateAsync(rows[1]); });
    expect(release.releaseHaulJob).toHaveBeenCalledTimes(1);
    expect(nav).toHaveBeenCalledWith("/post-job?haulAway=a,b,c");

    const noop = () => {};
    mount(<HaulAwayItemActions row={rows[0]} rows={rows} onFinishBooking={noop} onPutBack={noop} pending={false} />);
    expect(screen.getByRole("button", { name: "Finish booking" })).toBeTruthy();
    cleanup();
    const { container } = mount(<HaulAwayItemActions row={rows[2]} rows={rows} onFinishBooking={noop} onPutBack={noop} pending={false} />);
    expect(screen.queryByRole("button", { name: "Finish booking" })).toBeNull();
    expect(container.textContent).toBe("Part of an unfinished haul-away with 3 items.");
    // A Selling search that hides the job's first item: the first row still on screen carries the buttons.
    cleanup();
    mount(<HaulAwayItemActions row={rows[1]} rows={rows} shown={[{ id: "b" }, { id: "c" }]} onFinishBooking={noop} onPutBack={noop} pending={false} />);
    expect(screen.getByRole("button", { name: "Finish booking" })).toBeTruthy();
    expect(haulJobLead(rows[1], rows, new Set(["b", "c"]))).toEqual({ lead: true, n: 3 });
    expect(haulJobLead(rows[2], rows, new Set(["b", "c"]))).toEqual({ lead: false, n: 3 });
    expect(haulJobLead(rows[1], rows)).toEqual({ lead: false, n: 3 });
    expect([src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toMatch(/<HaulAwayItemActions\s+row=\{haulById\.get\(item\.id\)\} rows=\{haul\.data\?\.rows\} shown=\{list\}/);
    // Put back acts on one item, so a job with more items says "this one"; a single-item job keeps the plain words.
    cleanup();
    mount(<HaulAwayItemActions row={rows[0]} rows={rows} onFinishBooking={noop} onPutBack={noop} pending={false} />);
    expect(screen.getByRole("button", { name: "Put this one back on sale" })).toBeTruthy();
    cleanup();
    mount(<HaulAwayItemActions row={rows[3]} rows={rows} onFinishBooking={noop} onPutBack={noop} pending={false} />);
    expect(screen.getByRole("button", { name: "Put back on sale" })).toBeTruthy();
  });

  it("DEC-538: Add a Helpr has a real heading, says how paying works, and a paid open job waits for a Helpr", async () => {
    setup.fetchSetupHelpr.mockResolvedValue({
      order_id: "o1", status: "paid", handover: "pickup_home", items: ["i1"], pickup_at: null,
      item_details: [{ title: "Dresser", category: "furniture", delivery_size: "large" }],
      jobs: [
        { job_id: "j1", title: "Move Dresser", category: "moving", status: "open", payment_status: "escrow" },
        { job_id: "j2", title: "Put together Dresser", category: "assembly", status: "accepted", payment_status: "escrow" },
      ],
    });
    mount(<AddHelprPanel orderId="o1" />);
    expect((await screen.findByRole("heading", { level: 3 })).textContent).toBe("Need help moving it?");
    const panel = screen.getByRole("region", { name: "Add a Helpr" });
    expect(panel.textContent).toContain("Move Dresser · Waiting for a Helpr to say yes");
    expect(panel.textContent).toContain("Put together Dresser · Helpr booked");
    expect(panel.textContent).toContain(en["ddw.add.moveBody2"]);
    expect(panel.textContent).not.toMatch(/like any job|· Open/);
    expect(en["ddw.add.moveBody2"]).toMatch(/name your price on the next screen/);
    // FTUD-100: a pickup order's "Move it to my place" says it is a separate priced job, not the $5/$50 Helpr delivery.
    // @mutate src/components/declutter/DeclutterAddHelpr.tsx | {kinds.includes("move") && <p className="text-ds-13 text-muted-foreground" data-move-not-delivery=""> | {false && <p className="text-ds-13 text-muted-foreground" data-move-not-delivery="">
    expect(panel.querySelector("[data-move-not-delivery]")?.textContent).toBe(
      "This isn't Helpr delivery ($5, or $50 for large items), which you pick at checkout. Moving it now is a separate job that you price.");
  });

  it("DEC-538: a paid job waiting on the buyer, being fixed, or in a dispute says so instead of Posted", async () => {
    setup.fetchSetupHelpr.mockResolvedValue({
      order_id: "o2", status: "paid", handover: "pickup_home", items: ["i1"], pickup_at: null,
      item_details: [{ title: "Dresser", category: "furniture", delivery_size: "large" }],
      jobs: [
        { job_id: "j3", title: "Move Dresser", category: "moving", status: "pending_approval", payment_status: "escrow" },
        { job_id: "j4", title: "Hang Mirror", category: "handyman", status: "revision_requested", payment_status: "escrow" },
        { job_id: "j5", title: "Put together Dresser", category: "assembly", status: "disputed", payment_status: "escrow" },
      ],
    });
    mount(<AddHelprPanel orderId="o2" />);
    const panel = await screen.findByRole("region", { name: "Add a Helpr" });
    await screen.findByText("Move Dresser");
    expect(panel.textContent).toContain("Move Dresser · Helpr says it's done. Check it and approve");
    expect(panel.textContent).toContain("Hang Mirror · Helpr is fixing something you asked for");
    expect(panel.textContent).toContain("Put together Dresser · A problem was reported");
    expect(panel.textContent).not.toContain("· Posted");
  });

  it("DEC-543: the moving-day job's three questions are [placeholders] that Post a Job refuses until answered", () => {
    const p = buildMovingDayPrefill("2026-12-20", "2026-12-07");
    expect(p.description).toMatch(/What needs moving: \[rooms or big pieces\]/);
    expect(p.description).toMatch(/Stairs or an elevator: \[[^\]]+\]/);
    expect(p.description).toMatch(/Truck needed: \[yes or no\]/);
    expect(detailsBlocker({ title: p.title, description: p.description, category: p.category })).toBe(PLACEHOLDER_BLOCK);
    const answered = p.description.replace("[rooms or big pieces]", "Bedroom set").replace(/\[stairs[^\]]*\]/, "Stairs").replace("[yes or no]", "Yes");
    expect(detailsBlocker({ title: p.title, description: answered, category: p.category })).toBeNull();
  });

  it("DEC-546: the help option is 'Get help selling' everywhere it is offered, and each row says how the money works", () => {
    expect(en["sf.hl.title"]).toBe("Get help selling");
    expect(src("src/components/declutter/SellItForMe.tsx")).toMatch(/font-semibold text-ds-13">\{t\("sf\.hl\.title"\)\}/);
    expect(src("src/components/declutter/SellItForMe.tsx")).toMatch(/<SheetHero title=\{t\("sf\.hl\.title"\)\}/);
    expect(src("src/components/declutter/DeclutterSellChooser.tsx")).toMatch(/data-sell-choice="helpr"[^\n]*title=\{t\("sf\.hl\.title"\)\}/);
    expect(en["gh.hireMoney"]).toMatch(/pay for their time and keep every sale/i);
    expect(en["gh.friendMoney"]).toMatch(/keep the share you set/);
    for (const old of ["A Helpr lists it", "How a Helpr helps you list"]) {
      expect(Object.values(en).some((v) => v === old), old).toBe(false);
    }
  });

  it("DEC-529: a Save that fails after making the draft finishes that same draft on retry, and the list re-reads", async () => {
    // The first read is empty; once the draft is made, the list has it (as the server would).
    lfs.fetchHelprJobListings.mockResolvedValueOnce([]).mockResolvedValue([{
      item_id: "new-1", title: "Oak chair", description: "", category: "furniture", condition_stars: 4, delivery_size: "small",
      price_cents: 2000, floor_price_cents: 2000, area_label: "Mid City", status: "draft", photo_count: 0, sent_at: null,
    }]);
    lfs.helprCreateListing.mockResolvedValue("new-1");
    lfs.helprUpdateListing.mockResolvedValue(undefined);
    lfs.helprUploadListingPhoto.mockRejectedValueOnce(new Error("upload failed")).mockResolvedValue(undefined);
    const { container } = mount(<ListForSellerPanelOpen jobId="job-1" job={{ category: "declutter_help" }} posterName="Ann Guidry" />);
    fireEvent.click(await addEnabled());
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Oak chair" } });
    fireEvent.change(screen.getByLabelText("Price ($)"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Neighborhood or town"), { target: { value: "Mid City" } });
    const reads = lfs.fetchHelprJobListings.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Save listing" }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("We couldn't save that listing. Try again."));
    await waitFor(() => expect(lfs.fetchHelprJobListings.mock.calls.length).toBeGreaterThan(reads));
    // The half-made draft shows in the list, but can't be deleted from under the open form.
    expect((await screen.findByRole("button", { name: "Delete Oak chair" })).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Edit Oak chair" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save listing" }));
    await waitFor(() => expect(lfs.helprUploadListingPhoto).toHaveBeenCalledTimes(2));
    expect(lfs.helprCreateListing).toHaveBeenCalledTimes(1);
    expect(lfs.helprUpdateListing).toHaveBeenCalledWith("new-1", expect.objectContaining({ title: "Oak chair", priceCents: 2000 }));
    expect(lfs.helprUploadListingPhoto).toHaveBeenLastCalledWith("helpr-1", "new-1", expect.any(File));
  });

  it("FTU-0549: a new listing's town starts as the job's town (still editable); an edit never asks for it", async () => {
    lfs.fetchHelprJobListings.mockResolvedValue([]);
    mount(<ListForSellerPanelOpen jobId="job-1" job={{ category: "declutter_help", location: "Garden District, New Orleans, LA 70130" }} posterName="Ann Guidry" />);
    fireEvent.click(await addEnabled());
    const town = screen.getByLabelText("Neighborhood or town") as HTMLInputElement;
    expect(town.value).toBe("New Orleans");
    fireEvent.change(town, { target: { value: "Uptown" } });
    expect(town.value).toBe("Uptown");
    cleanup();
    mount(<ListForSellerPanelOpen jobId="job-1" job={{ category: "declutter_help", location: null }} posterName="Ann Guidry" />);
    fireEvent.click(await addEnabled());
    expect((screen.getByLabelText("Neighborhood or town") as HTMLInputElement).value).toBe("");
  });

  it("DEC-548 FTU-0549: photo tiles with previews, the extra fields under More details, Save says what's missing, Delete asks", async () => {
    lfs.fetchHelprJobListings.mockResolvedValue([{
      item_id: "item-1", title: "Oak dresser", description: "", category: "furniture", condition_stars: 4, delivery_size: "large",
      price_cents: 15000, floor_price_cents: 15000, area_label: "Mid City", status: "draft", photo_count: 1, sent_at: null,
    }]);
    lfs.helprDeleteListing.mockResolvedValue(undefined);
    const { container } = mount(<ListForSellerPanelOpen jobId="job-1" job={{ category: "declutter_help" }} posterName="Ann Guidry" />);
    // Delete asks first.
    fireEvent.click(await screen.findByRole("button", { name: "Delete Oak dresser" }));
    expect(lfs.helprDeleteListing).not.toHaveBeenCalled();
    expect(await screen.findByText("Delete this listing?")).toBeTruthy();
    expect(screen.getByText("Its photos are deleted too.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" }).slice(-1)[0]!);
    await waitFor(() => expect(lfs.helprDeleteListing).toHaveBeenCalledWith("helpr-1", "item-1"));
    // The add form.
    fireEvent.click(await addEnabled());
    const file = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(file.className).toBe("sr-only");
    expect(container.querySelector("[data-add-photos]")).toBeTruthy();
    expect(container.querySelector("[data-lfs-missing]")?.textContent).toBe("Add a photo to save.");
    fireEvent.change(file, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    expect(container.querySelectorAll("[data-held-photo]")).toHaveLength(1);
    expect(container.querySelector("[data-lfs-missing]")?.textContent).toBe("Add a title to save.");
    const more = container.querySelector("details[data-lfs-more]")!;
    expect(more.contains(screen.getByLabelText("Size"))).toBe(true);
    expect(more.contains(screen.getByLabelText("Lowest price ($)"))).toBe(true);
    expect(more.contains(screen.getByLabelText("Price ($)"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    expect(container.querySelectorAll("[data-held-photo]")).toHaveLength(0);
  });

  it("FTU-1200: Selling leads with 'Your moving sale' while a sale runs: name, end date, count, share, edit, end, moving-day help", async () => {
    moves.fetchMyMoveOutDate.mockResolvedValue("2026-12-20");
    moves.setMoveOutDate.mockResolvedValue(3);
    sale.fetchSellerMovingSale.mockResolvedValue({ moveOutOn: "2026-12-20", saleName: "Garden District move", startsOn: null, items: [{}, {}, {}], more: false });
    mount(<YourMovingSaleCard userId="u1" />);
    expect((await screen.findByRole("heading", { name: "Your moving sale" }))).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-your-moving-sale-line]")?.textContent).toMatch(/^Garden District move · Ends Sunday, Dec 20 · 3 items for sale$/));
    expect(screen.getByRole("link", { name: "Edit details" }).getAttribute("href")).toBe("/declutter/sell?mode=moving");
    expect(screen.getByRole("link", { name: "Hire a Helpr" }).getAttribute("href")).toBe("/post-job?movingDay=2026-12-20");
    fireEvent.click(screen.getByRole("button", { name: "Share your sale" }));
    expect(share.shareNative).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "End the sale" }));
    expect(moves.setMoveOutDate).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "End the moving sale" }));
    await waitFor(() => expect(moves.setMoveOutDate).toHaveBeenCalledWith(null));
    // Wired into Selling (above SellingDash's to-dos), only while the moving-out switch is on.
    const home = [src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n");
    const at = home.indexOf("<YourMovingSaleCard userId={userId} />");
    expect(at).toBeGreaterThan(-1);
    expect(home.slice(at - 80, at)).toMatch(/movingOutOn && <Suspense/);
    expect(at).toBeLessThan(home.indexOf("<SellingDash", at - 2000));
    cleanup();
    moves.fetchMyMoveOutDate.mockResolvedValue(null);
    const none = mount(<YourMovingSaleCard userId="u1" />);
    await waitFor(() => expect(moves.fetchMyMoveOutDate).toHaveBeenCalled());
    expect(none.container.textContent).toBe("");
  });

  it("FTU-1200: the card never reads Sell a bunch's {saleName, startsOn} cache entry as the seller's sale", async () => {
    moves.fetchMyMoveOutDate.mockResolvedValue("2026-12-20");
    sale.fetchSellerMovingSale.mockResolvedValue({ moveOutOn: "2026-12-20", saleName: "Garden District move", startsOn: null, items: [{}, {}], more: false });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // What DeclutterMovingSaleDetails (fetchMyMovingSale) leaves behind after "Edit details".
    client.setQueryData(["declutter", "my-moving-sale", "u1"], { saleName: "Old name", startsOn: null });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<QueryClientProvider client={client}><MemoryRouter><YourMovingSaleCard userId="u1" /></MemoryRouter></QueryClientProvider>);
    await waitFor(() => expect(document.querySelector("[data-your-moving-sale-line]")?.textContent).toBe("Garden District move · Ends Sunday, Dec 20 · 2 items for sale"));
    expect(sale.fetchSellerMovingSale).toHaveBeenCalledWith("u1");
    expect(client.getQueryData(["declutter", "moving-sale", "u1"])).toMatchObject({ items: [{}, {}] });
    expect(client.getQueryData(["declutter", "my-moving-sale", "u1"])).toEqual({ saleName: "Old name", startsOn: null });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    // Even a sale with no items list reads as no count, not a crash.
    cleanup();
    const c2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    c2.setQueryData(["declutter", "moving-sale", "u2"], { saleName: "Yard sale", startsOn: null });
    c2.setQueryData(["declutter", "my-move-date", "u2"], "2026-12-20");
    sale.fetchSellerMovingSale.mockReturnValue(new Promise(() => {}));
    render(<QueryClientProvider client={c2}><MemoryRouter><YourMovingSaleCard userId="u2" /></MemoryRouter></QueryClientProvider>);
    expect(document.querySelector("[data-your-moving-sale-line]")?.textContent).toBe("Yard sale · Ends Sunday, Dec 20");
  });

  it("FTU-1768: Your listings has its own '+ Sell an item' pill at the heading's right", () => {
    const bulk = { selecting: false, start: () => {}, stop: () => {} } as unknown as Parameters<typeof BulkHeading>[0]["bulk"];
    mount(<BulkHeading title="Your listings" items={[]} bulk={bulk} action={<button type="button">Sell an item</button>} />);
    expect(screen.getByRole("button", { name: "Sell an item" })).toBeTruthy();
    const home = [src("src/components/declutter/DeclutterHomeView.tsx"), src("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n");
    expect(home).toMatch(/<BulkHeading title=\{searching \? t\("decl\.sl\.yours"\) : t\("decl\.sl\.yoursN", \{ n: liveListingCount\(all\) \}\)\} items=\{list\} bulk=\{bulk\} action=\{!searching && <SectionActionPill onClick=\{\(\) => navigate\(sectionByKey\("declutter"\)\.add\.path\)\}>\{t\("decl\.hv\.sellOne"\)\}<\/SectionActionPill>\} \/>/); // FTUD-192: the words in the reader's language
  });
});


async function addEnabled(): Promise<HTMLElement> {
  const add = await screen.findByRole("button", { name: "Add listing for Ann" });
  await waitFor(() => expect(add).not.toBeDisabled());
  return add;
}
