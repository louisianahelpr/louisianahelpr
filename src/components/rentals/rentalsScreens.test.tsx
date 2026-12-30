/**
 * Rentals S1 screens: the states a member can reach (docs/specs/landlord-hub-prep.md).
 * @mutate src/components/rentals/rentalsUi.tsx |       title={t("soon.full")} |       title="Opens soon"
 * The Rentals API module and the account hooks are stubbed: these tests check
 * what each STATE renders; the backend proof is
 * src/test/pglite/rentalsMaintenance.pglite.mjs.
 *
 * @mutate src/components/rentals/RentalsHomeView.tsx |             <MovedOut items={d.endedDeposits.filter((x) => x.side === "landlord")} people={d.people} /> |             <MovedOut items={[]} people={d.people} />
 * @mutate src/components/rentals/rentalsUi.tsx |   if (enabled) return <>{children}</>; |   return <>{children}</>;
 * @mutate src/components/rentals/MaintenanceRequestForm.tsx |   const emergency = urgency === "emergency"; |   const emergency = false;
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | disabled={!reason \|\| pending} | disabled={pending}
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |         {isLandlord && r.status === "approved" && job.booking === "none" && ( |         {isLandlord && r.status === "approved" && !job.jobId && (
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |               onClick={ageGate("post", () => navigate(`/post-job?maintenance=${r.id}`))} |               onClick={() => navigate(`/post-job?maintenance=${r.id}`)}
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | ((r.status === "approved" && workStarted) \|\| | ((r.status === "approved" && !!job.jobId) \|\|
 * @mutate src/components/rentals/rentalsUi.tsx |   if (!settled) return <>{skeleton}</>; |   if (!settled) return null;
 * @mutate src/components/rentals/rentalsUi.tsx |   if (sectionRoot) return <HomesOpensSoon />; |   if (sectionRoot) return null;
 * @mutate src/pages/rentals/RentalsPage.tsx | <RentalsGate sectionRoot skeleton= | <RentalsGate skeleton=
 * @mutate src/pages/rentals/MaintenanceRequestPage.tsx | : <MaintenanceRequestUnavailable />}> | : <p />}>
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |     enabled: validId && !!uid, |     enabled: !!id && !!uid,
 * @mutate src/components/rentals/RentalsHomeView.tsx |   if (!data.isError && !data.data) return <RentalsHomeSkeleton />; |   if (!data.isError && !data.data) return null;
 * @mutate src/components/rentals/RentalsHomeView.tsx |                   <EndTenancyButton tenancyId={h.tenancy_id} kind="leave" onDone={refresh} /> |                   {null}
 * @mutate src/components/rentals/UnitTenants.tsx | <EndTenancyButton tenancyId={x.id} kind="end" onDone={onChange} /> | {null}
 * @mutate src/components/rentals/EndTenancyButton.tsx |     mutationFn: () => (asksDay ? endTenancy(tenancyId, endedOn) : endTenancy(tenancyId)), |     mutationFn: async () => undefined,
 * @mutate src/components/rentals/RentalsHomeView.tsx |             {!d.kept_until && <LeasePanel |             {<LeasePanel
 * @mutate src/components/rentals/RentalsHomeView.tsx |             {d.kept_until && <p className= |             {false && <p className=
 * @mutate src/components/rentals/EndTenancyButton.tsx |         primaryDisabled={done \|\| (asksDay && !endedOn)}\n |         primaryDisabled={false}\n
 * @mutate src/components/rentals/EndTenancyButton.tsx |           if (!done && (!asksDay \|\| endedOn)) m.mutate(); |           m.mutate();
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |         {isLandlord && r.status === "approved" && job.booking === "unpaid" && ( |         {false && (
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |   const cancelJob = useMutation({ mutationFn: () => cancelRequestJob(id), | const cancelJob = useMutation({ mutationFn: async () => undefined,
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | && r.visit_job_id != null && r.visit_job_id === r.job_id; | && r.visit_job_id != null;
 * @mutate src/components/rentals/MaintenanceRequestView.tsx | onClick={() => okVisit.mutate(visitAt)}> | onClick={() => okVisit.mutate(new Date().toISOString())}>
 * @mutate src/components/rentals/HomesBrowse.tsx |   const kind: HomesKind = params.get("kind") === "buy" \|\| params.get("mode") === "buy" ? "buy" : "rent"; |   const kind: HomesKind = params.get("kind") === "buy" ? "buy" : "rent";
 * @mutate src/components/rentals/listings/RentBrowse.tsx |         placeholder={t(buy ? "hm.br.placeSale" : "hm.br.place")} |         placeholder={t("hm.br.place")}
 * @mutate src/components/rentals/listings/RentBrowse.tsx |   const activeFilters = (buy ? 1 : 0) + | const activeFilters = (buy ? 0 : 0) +
 * @mutate src/components/rentals/listings/RentBrowse.tsx |             city \|\| narrowing | city \|\| activeFilters
 * @mutate src/components/rentals/listings/RentBrowse.tsx |             narrowing > 0 ? ( |             activeFilters > 0 ? (
 * @mutate src/components/rentals/listings/RentBrowse.tsx |                       onKind(k.value); |                       void k;
 * @mutate src/components/rentals/HomesBrowse.tsx | intro={kind === "buy" ? <BuyIntro /> : undefined} | intro={undefined}
 * @mutate src/components/rentals/PropertyCard.tsx | function SaleListingLink({ propertyId, approved, listing }: { propertyId: string; approved: boolean; listing: RentalListing \| undefined }) {\n  if (!approved) return null; | function SaleListingLink({ propertyId, approved, listing }: { propertyId: string; approved: boolean; listing: RentalListing \| undefined }) {\n  if (approved \|\| !approved) return null;
 * @mutate src/components/rentals/listings/RentBrowse.tsx |       price: priceLine(l.sale_price_cents), |       price: "",
 * @mutate src/components/rentals/PropertyCard.tsx |       <span className="font-semibold">{t("hm.prop.takenDown")}</span> {reason} {t("hm.prop.takenDownHelp")} |       {null}
 * @mutate src/lib/i18n/enHomes.ts | "Homes listed by their verified owners. No commission. | "Homes listed by their verified owners. Price negotiable.
 * @mutate src/components/rentals/listings/RentBrowse.tsx | kind={homes === "buy" ? SALE : RENT} | kind={RENT}
 * @mutate src/components/rentals/RentalsHomeView.tsx |           <HomesBrowse />\n |           {null}\n
 * @mutate src/components/rentals/listings/RentBrowse.tsx |       to={`/rentals/listings/${l.id}`} |       to="/rentals"
 * Landlord ID by admin review (owner 2026-10-19, replacing the paid Stripe check):
 * @mutate src/components/rentals/LandlordIdReview.tsx |         await submitLandlordId(uid, front, back); |         await submitLandlordId(uid, front, null);
 * @mutate src/components/rentals/LandlordIdReview.tsx |   const ready = (!needsId \|\| front !== null) && (!needsProof \|\| proof !== null); |   const ready = !needsProof \|\| proof !== null;
 * @mutate src/components/rentals/LandlordIdReview.tsx |           {id.reviewNote && <p className="text-muted-foreground">{t("hm.prop.reason", { why: id.reviewNote })}</p>} |           {null}
 * @mutate src/components/rentals/LandlordIdReview.tsx | => !!id && !id.verified && id.idStatus !== "pending_review"; | => !!id && id.idStatus !== "pending_review" && id.idStatus !== "approved";
 * @mutate src/components/rentals/LandlordIdReview.tsx |         toast.error(t("hm.id.half", { why: words })); |         toast.error(words);
 * @mutate src/components/rentals/listings/RentBrowse.tsx |     const id = setTimeout(() => setCity(place.trim()), SEARCH_SETTLE_MS); |     const id = setTimeout(() => undefined, SEARCH_SETTLE_MS);
 * @mutate src/components/rentals/listings/RentBrowse.tsx |                       setMinBeds(b.value); |                       setMinBeds(null);
 * @mutate src/components/rentals/RentalsHomeView.tsx |                     <Link to="/rentals">{t("hm.browseRent")}</Link> |                     <span>{t("hm.browseRent")}</span>
 * @mutate src/components/rentals/RentalsHomeView.tsx |                action={\n                  !underAge && ( |                action={\n                  (
 * @mutate src/components/rentals/RentalsHomeView.tsx |               !adding && !underAge && d.properties.length > 0 && ( |               !adding && !underAge && (
 * @mutate src/components/rentals/LandlordIdReview.tsx |           setName(f?.name ?? null); |           setName(null);
 * @mutate src/components/rentals/LandlordIdReview.tsx |       <HiddenFileInput\n        accept={accept} |       <input type="file" className=""\n        accept={accept}
 * Q2058 (owner Q42): the Helpr's before/after photos on the request, both sides, once booked:
 * @mutate src/components/rentals/MaintenanceRequestView.tsx |         {job.booking === "booked" && <RequestJobPhotos requestId={r.id} />} |         {null}
 * @mutate src/components/rentals/RequestJobPhotos.tsx |       <Row label={t("hm.jp.after")} alt={t("hm.jp.afterPhoto")} photos={photos.filter((p) => p.kind === "after")} /> |       {null}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = {
  feature: true,
  /** false: the switch's answer has not arrived (the gate's loading frame). */
  switchSettled: true,
  requestReads: 0,
  homeLoads: true,
  homeReads: 0,
  browse: [] as unknown[],
  browseFilters: [] as unknown[],
  sale: [] as unknown[],
  savedIds: [] as string[],
  savedList: [] as unknown[],
  myListings: [] as unknown[],
  saleFilters: [] as unknown[],
  underAge: false,
  tenancies: [] as unknown[],
  properties: [] as unknown[],
  units: [] as unknown[],
  live: [] as unknown[],
  ended: [] as unknown[],
  people: [] as unknown[],
  request: null as unknown,
  job: { jobId: null as string | null, booking: "none", jobStatus: null as string | null },
  /** Q2058: the Helpr's proof photos of the request's booked job (rentals_request_job_photos). */
  jobPhotos: [] as Array<{ kind: "before" | "after"; photo_path: string }>,
  jobPhotoReads: 0,
  identity: { verified: true, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null } as {
    verified: boolean; idStatus: string | null; reviewNote: string | null; submittedAt: string | null; reviewedAt: string | null;
  },
};

vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => state.feature,
  useFeatureStatus: () => ({ on: state.feature, settled: true, failed: false, lastAnswer: null, tryAgain: () => {} }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({
    underAge: state.underAge,
    gate:
      <A extends unknown[]>(_kind: string, go: (...args: A) => void) =>
      (...args: A) => {
        if (!state.underAge) go(...args);
      },
    gatedProps: () => (state.underAge ? { "aria-disabled": true } : {}),
  }),
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));
// The tester-only "early preview" read (useSectionTabs) stubbed as not loaded (src/test/previewMark.test.tsx owns it).
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({
  // The section's tabs are the Explore header's second row (SectionScreen `tabs`, owner 2026-10-22).
  // A phone (the Vinted header, owner 11-08) also hands it "My …" under the photo: drawn as plain links here.
  SectionScreen: ({ title, children, tabs, mine }: { title: string; children: React.ReactNode; tabs?: React.ReactNode; mine?: { title: string; items: { key: string; label: string; to: string }[] } }) => (
    <main>
      <h1>{title}</h1>
      {mine && <nav aria-label={mine.title}>{mine.items.map((i) => <a key={i.key} href={i.to}>{i.label}</a>)}</nav>}
      {tabs}
      {children}
    </main>
  ),
}));
// The section tabs row is the desktop website's; a phone reaches the lists from "My …" (owner 11-08). Phone by default.
const desktop = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));
vi.mock("@/pages/info/NotFound", () => ({ default: () => <p>Page not found</p> }));
// The rent record has its own screen tests (RentPanel.test.tsx); here it is a marker per tenancy.
vi.mock("./RentPanel", () => ({ RentPanel: ({ tenancyId }: { tenancyId: string }) => <p data-testid="rent-panel">rent {tenancyId}</p> }));
vi.mock("./DepositPanel", () => ({ DepositPanel: ({ tenancyId }: { tenancyId: string }) => <p data-testid="deposit-panel">deposit {tenancyId}</p> }));
vi.mock("./LeasePanel", () => ({ LeasePanel: ({ tenancyId }: { tenancyId: string }) => <p data-testid="lease-panel">lease {tenancyId}</p>, SignedLeases: () => null }));
vi.mock("@/lib/rentals/rent", async (orig) => ({
  ...(await orig<typeof import("@/lib/rentals/rent")>()),
  fetchMyEndedDeposits: async () => state.ended,
  fetchRentLedger: async () => ({ payments: [] }),
  fetchDeposit: async () => ({ deposit: null }),
}));
vi.mock("@/lib/rentals/lease", () => ({ fetchLease: async () => null, isOpenLease: () => false }));
vi.mock("@/lib/rentals/api", () => ({
  fetchMyProperties: async () => state.properties,
  fetchUnits: async () => state.units,
  fetchLiveTenancies: async () => state.live,
  endTenancy: vi.fn(async () => undefined),
  fetchMyIdentity: async () => state.identity,
  fetchMyPeople: async () => state.people,
  confirmTenant: vi.fn(async () => undefined),
  updateProperty: vi.fn(async () => false),
  removeProperty: vi.fn(async () => undefined),
  renameUnit: vi.fn(async () => undefined),
  removeUnit: vi.fn(async () => undefined),
  declineVisit: vi.fn(async () => undefined),
  closeRequest: vi.fn(async () => undefined),
  submitLandlordId: vi.fn(async () => undefined),
  fetchMyHomes: () => {
    state.homeReads++;
    return state.homeLoads ? Promise.resolve(state.tenancies) : new Promise(() => {});
  },
  fetchMyRequests: async () => [],
  fetchRequest: async () => {
    state.requestReads++;
    return state.request;
  },
  fetchRequestPhotos: async () => [],
  fetchRequestJobState: async () => state.job,
  fetchRequestJobPhotos: async () => {
    state.jobPhotoReads++;
    return state.jobPhotos;
  },
  signedFileUrl: async () => "https://signed/x",
  fileRequest: vi.fn(async () => "r1"),
  reportEmergency: vi.fn(async () => ({ requestId: "r1", told: { at: "2026-12-28T09:00:00Z", app: true, phone: false, email: true } })),
  addRequestDetails: vi.fn(async () => undefined),
  readTold: (v: unknown) => v,
  approveRequest: vi.fn(async () => undefined),
  declineRequest: vi.fn(async () => undefined),
  withdrawRequest: vi.fn(async () => undefined),
  answerFixed: vi.fn(async () => undefined),
  confirmVisit: vi.fn(async () => undefined),
  cancelRequestJob: vi.fn(async () => undefined),
  createProperty: vi.fn(),
  submitOwnershipProof: vi.fn(async () => undefined),
  addUnit: vi.fn(),
  setAutoApprove: vi.fn(),
  inviteTenant: vi.fn(),
}));

// Q2058: signing is the shared proof-photo signer's (its own tests); here every path signs.
vi.mock("@/lib/proofPhotoStorage", () => ({
  signProofPhotoUrls: async (paths: string[]) => paths.map((p) => `https://signed/${p}`),
}));
vi.mock("@/lib/rentals/savedHomes", () => ({
  fetchSavedHomeIds: async () => new Set(state.savedIds),
  setSavedHome: vi.fn(async (_id: string, saved: boolean) => saved),
  fetchSavedListings: async () => state.savedList,
}));

vi.mock("@/lib/rentals/listings", () => ({
  fetchBrowseListings: async (f: unknown) => {
    state.browseFilters.push(f);
    return state.browse;
  },
  fetchBrowseSaleListings: async (f: unknown) => {
    state.saleFilters.push(f);
    return state.sale;
  },
  fetchMyListings: async () => state.myListings,
  listingPhotoUrl: (p: string) => `https://cdn.test/${p}`,
}));

import { cancelRequestJob, confirmVisit, createProperty, endTenancy, inviteTenant, reportEmergency, submitLandlordId, submitOwnershipProof } from "@/lib/rentals/api";
import { RentalsCopyError } from "@/lib/rentals/copy";
import RentalsPage from "@/pages/rentals/RentalsPage";
import { HOMES_OPENS_SOON_BODY } from "@/components/rentals/rentalsUi";
import MaintenanceRequestPage from "@/pages/rentals/MaintenanceRequestPage";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // RentalsGate waits for the switch query to settle before showing the 404.
  if (state.switchSettled) qc.setQueryData(featureSwitchBatchKey("u1"), { rentals: state.feature });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/rentals" element={<RentalsPage />} />
          <Route path="/rentals/requests/:id" element={<MaintenanceRequestPage />} />
          <Route path="/post-job" element={<p>Post a job form</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const RID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const TENANCY = { tenancy_id: "t1", property_id: "p1", unit_id: "u9", label: "Oak Street duplex", unit_label: "A", street_address: "1 Oak", city: "Lafayette", zip_code: "70501" };
const REQ = {
  id: RID, status: "submitted", landlord_id: "u1", tenant_id: "t9", category: "plumbing", description: "Sink drips all night.",
  urgency: "soon", access_windows: "", pets_on_site: false, ok_to_enter_alone: false, property_label: "Oak", unit_label: "A",
  created_at: "2026-10-15T06:00:00Z", decided_at: null, decline_reason_code: null, decline_reason_text: null, job_id: null,
  tenant_answered_at: null, tenant_says_fixed: null, tenant_fixed_note: null, auto_approved: false,
};

beforeEach(() => {
  desktop.on = false;
  state.feature = true;
  state.switchSettled = true;
  state.requestReads = 0;
  state.homeLoads = true;
  state.homeReads = 0;
  state.browse = [];
  state.browseFilters = [];
  state.sale = [];
  state.savedIds = [];
  state.savedList = [];
  state.myListings = [];
  state.saleFilters = [];
  state.underAge = false;
  state.tenancies = [];
  state.properties = [];
  state.units = [];
  state.live = [];
  state.ended = [];
  state.people = [];
  state.request = null;
  state.job = { jobId: null, booking: "none", jobStatus: null };
  state.jobPhotos = [];
  state.jobPhotoReads = 0;
  state.identity = { verified: true, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
});

describe("Rentals screens", () => {
  it("the hidden switch off: /rentals (the phone dock's Homes tab, nav redesign 11-06) says Coming soon under its section title, never the 404 (F139: one word)", async () => {
    state.feature = false;
    renderAt("/rentals");
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("Opens soon")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Homes" })).toBeTruthy();
    expect(screen.getByText(HOMES_OPENS_SOON_BODY)).toBeTruthy();
    // FTU-0897 (fix queue Q3-08): the two places the line names, not "Go to Home" under "Homes".
    expect(screen.getByRole("link", { name: "Browse Jobs" }).getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
    expect(screen.queryByText("Page not found")).toBeNull();
  });
  it("the hidden switch off: a Homes sub-screen link (/rentals/requests/:id) says Coming soon under its own title, never the 404 (FTU-0899)", async () => {
    state.feature = false;
    renderAt("/rentals/requests/r1");
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Repair request" })).toBeTruthy();
    expect(screen.queryByText("Page not found")).toBeNull();
  });

  describe("loading frames: the page's own shell, never a blank page (measure-loading-states, 2026-10-15)", () => {
    it("/rentals while the switch loads: the real header, no bones (the switch may still say off)", () => {
      state.feature = false;
      state.switchSettled = false;
      renderAt("/rentals");
      expect(screen.getByRole("heading", { name: "Homes" })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("Loading Homes");
      expect(screen.queryByText("Homes you rent")).toBeNull();
      expect(screen.queryByText("Page not found")).toBeNull();
    });
    it("/rentals?tab=rent while its data loads: both cards with bones", async () => {
      state.homeLoads = false;
      renderAt("/rentals?tab=rent");
      expect(await screen.findByRole("status", { name: "Loading Homes" })).toBeTruthy();
      expect(screen.getByText("Homes you rent")).toBeTruthy();
      expect(screen.getByText("Properties you own")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Add a property" })).toBeNull();
    });
    it("a request while the switch loads: the request page's header", () => {
      state.feature = false;
      state.switchSettled = false;
      renderAt(`/rentals/requests/${RID}`);
      expect(screen.getByRole("heading", { name: "Repair request" })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("Loading the request");
    });
    it("a link that cannot name a request: 'isn't available' at once, and no read is sent", async () => {
      state.feature = false;
      state.switchSettled = false;
      const { unmount } = renderAt("/rentals/requests/test");
      expect(screen.getByText("This request isn't available.")).toBeTruthy();
      unmount();
      state.feature = true;
      state.switchSettled = true;
      renderAt("/rentals/requests/test");
      expect(await screen.findByText("This request isn't available.")).toBeTruthy();
      expect(state.requestReads).toBe(0);
    });
  });

  describe("HOMES: Browse, Rent or Buy in the filter sheet (owner 2026-10-18/19)", () => {
    it("Rent: homes for rent show rent, beds/baths and city + ZIP, never the street, and link to the listing", async () => {
      state.browse = [{ id: "11111111-1111-4111-8111-111111111111", headline: "Bright 2 bed", rent_cents: 120000, rent_frequency: "monthly",
        beds: 2, baths: 1.5, sq_ft: 900, available_on: "2020-01-01", pets: "cats", city: "Lafayette", zip_code: "70501",
        photo_refs: ["11111111-2222-4333-8444-555555555555.m.1792396800.0123456789abcdef0123456789abcdef"], is_mine: false, published_at: "2026-10-18T00:00:00Z" }];
      renderAt("/rentals");
      const link = await screen.findByRole("link", { name: /Bright 2 bed/ });
      expect(link.getAttribute("href")).toBe("/rentals/listings/11111111-1111-4111-8111-111111111111");
      expect(link.textContent).toContain("$1,200 / month");
      expect(link.textContent).toContain("2 beds · 1.5 baths · 900 sq ft");
      expect(link.textContent).toContain("Lafayette 70501");
      expect(link.textContent).toContain("Available now");
    });
    // Owner-approved card design (2026-10-19 14:55Z): a heart saves a home; never on your own listing;
    // "Saved homes N" opens the Saved list (lead, 19:08Z), where the same card unsaves it.
    // @mutate src/components/rentals/listings/RentBrowse.tsx | {onSave && !l.is_mine && <SaveHomeButton | {onSave && <SaveHomeButton
    // @mutate src/components/rentals/listings/RentBrowse.tsx | mutationFn: ({ id, saved }: { id: string; saved: boolean }) => setSavedHome(id, saved), | mutationFn: ({ id }: { id: string; saved: boolean }) => setSavedHome(id, true),
    // @mutate src/components/rentals/listings/RentBrowse.tsx | {(saved.ids.data?.size ?? 0) > 0 && ( | {false && (
    it("a heart saves a home (never your own), and Saved homes lists the saved ones", async () => {
      const row = (id: string, headline: string, mine = false) => ({ id, headline, rent_cents: 120000, rent_frequency: "monthly", beds: 2, baths: 1,
        sq_ft: null, available_on: "2020-01-01", pets: "cats", city: "Lafayette", zip_code: "70501", photo_refs: [], is_mine: mine, published_at: "2026-10-18T00:00:00Z" });
      state.browse = [row("33333333-3333-4333-8333-333333333333", "Garden flat"), row("44444444-4444-4444-8444-444444444444", "My own place", true)];
      state.savedIds = ["55555555-5555-4555-8555-555555555555"];
      renderAt("/rentals");
      await screen.findByRole("link", { name: /Garden flat/ });
      const hearts = screen.getAllByRole("button", { name: "Save this home" });
      expect(hearts).toHaveLength(1);
      // No photo: the house icon on a tint (PhotoPlaceholder), never a blank box.
      expect(screen.getByRole("link", { name: /Garden flat/ }).querySelector("[data-photo-placeholder]")).not.toBeNull();
      fireEvent.click(hearts[0]);
      const { setSavedHome } = await import("@/lib/rentals/savedHomes");
      await vi.waitFor(() => expect(setSavedHome).toHaveBeenCalledWith("33333333-3333-4333-8333-333333333333", true));
      const link = screen.getByTestId("saved-homes-link");
      expect(link.getAttribute("href")).toBe("/rentals?view=saved");
      cleanup();
      state.savedIds = ["33333333-3333-4333-8333-333333333333"];
      state.savedList = [{ ...row("33333333-3333-4333-8333-333333333333", "Garden flat"), kind: "rent", sale_price_cents: null, saved_at: "2026-10-19T00:00:00Z" }];
      renderAt("/rentals?view=saved");
      expect(await screen.findByRole("region", { name: "Saved homes" })).toBeTruthy();
      expect((await screen.findByRole("link", { name: /Garden flat/ })).textContent).toContain("$1,200 / month");
      const savedHeart = screen.getByRole("button", { name: /^Saved\. Tap to remove/ });
      expect(savedHeart.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(savedHeart);
      await vi.waitFor(() => expect(setSavedHome).toHaveBeenCalledWith("33333333-3333-4333-8333-333333333333", false));
    });
    it("Rent: no listings says so", async () => {
      renderAt("/rentals");
      expect(await screen.findByText(/New homes for rent show up here/)).toBeTruthy();
    });
    // Browse is its own tab since the section skeleton (2026-10-19): "Homes you rent" lives under Renting.
    // Owner, 2026-10-19: Rent | Buy moved INTO the filter sheet; no second pill row under the toggle.
    it("opens on Rent: the Homes title, no Rent | Buy row on the page, Rent picked in the filter sheet", async () => {
      renderAt("/rentals");
      // Owner 11-21: the search starts as its icon (the filter button beside it).
      expect(await screen.findByRole("button", { name: "Search homes for rent" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Homes" })).toBeTruthy();
      expect(screen.queryByRole("tablist", { name: "Rent or buy" })).toBeNull();
      expect(screen.queryByRole("tab", { name: "Buy" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Filters" }));
      const pair = await screen.findByRole("group", { name: "Rent or buy" });
      expect(within(pair).getByRole("button", { name: "Rent" }).getAttribute("aria-pressed")).toBe("true");
      expect(within(pair).getByRole("button", { name: "Buy" }).getAttribute("aria-pressed")).toBe("false");
    });
    for (const url of ["/rentals?kind=buy", "/rentals?mode=buy"]) {
      it(`${url}: homes for sale by verified owners; the search row and filter badge say Buy is on; the sale list, not the rent one`, async () => {
        renderAt(url);
        const panel = await screen.findByRole("region", { name: "Homes for sale" });
        expect(await screen.findByText(/New homes for sale show up here/)).toBeTruthy();
        expect(panel.textContent).toContain("verified owners");
        expect(panel.textContent).toMatch(/title company or attorney/);
        expect(panel.textContent).not.toMatch(/\b(negotia|haggl|offer|realtor|agent)/i);
        fireEvent.click(screen.getByRole("button", { name: "Search homes for sale" }));
        expect(screen.getByPlaceholderText("Homes for sale: City or ZIP")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Filters (1 active)" })).toBeTruthy();
        expect(screen.queryByText(/New homes for rent show up here/)).toBeNull();
        // Buy is a choice of list, not a narrowing: the empty state does not say "fewer filters" or offer Clear filters.
        expect(panel.textContent).toContain("New homes for sale show up here as local owners list them.");
        expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
      });
    }
    it("Buy: a home for sale shows its price, beds/baths and city + ZIP, no move-in date, and links to its page; filters reach the sale read", async () => {
      state.sale = [{ id: "22222222-2222-4222-8222-222222222222", headline: "Brick 3 bed with a yard", sale_price_cents: 24500000, beds: 3, baths: 2,
        sq_ft: 1650, city: "Broussard", zip_code: "70518", photo_refs: [], is_mine: false, published_at: "2026-10-19T00:00:00Z" }];
      renderAt("/rentals?kind=buy");
      const link = await screen.findByRole("link", { name: /Brick 3 bed/ });
      expect(link.getAttribute("href")).toBe("/rentals/listings/22222222-2222-4222-8222-222222222222");
      expect(link.textContent).toContain("$245,000");
      expect(link.textContent).toContain("3 beds · 2 baths · 1,650 sq ft");
      expect(link.textContent).toContain("Broussard 70518");
      expect(link.textContent).not.toMatch(/Available/);
      fireEvent.click(screen.getByRole("button", { name: "Search homes for sale" }));
      fireEvent.change(screen.getByLabelText("Homes for sale: City or ZIP"), { target: { value: "70518" } });
      await vi.waitFor(() => expect(state.saleFilters[state.saleFilters.length - 1]).toMatchObject({ city: "70518" }));
      expect(state.browseFilters).toHaveLength(0);
    });
    it("ONE slim search row (owner bar 2026-10-19): City or ZIP with the filter button inside, no Search button, no bedroom/rent fields on the page; typing searches by itself", async () => {
      renderAt("/rentals");
      // Owner 11-21: the row starts as the magnifier and the filter button; the tap opens the field, both in one row.
      fireEvent.click(await screen.findByRole("button", { name: "Search homes for rent" }));
      const row = screen.getByRole("search", { name: "Search homes for rent" });
      expect(row.querySelector('input[aria-label="City or ZIP"]')).toBeTruthy();
      expect(row.querySelector('button[aria-label="Filters"]')).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Search" })).toBeNull();
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.queryByLabelText(/Most rent per month/)).toBeNull();
      fireEvent.change(screen.getByLabelText("City or ZIP"), { target: { value: "Lafayette" } });
      await vi.waitFor(() => expect(state.browseFilters[state.browseFilters.length - 1]).toMatchObject({ city: "Lafayette" }));
    });
    it("bedrooms and rent live in the filter sheet; a pick filters and the button counts it", async () => {
      renderAt("/rentals");
      fireEvent.click(await screen.findByRole("button", { name: "Filters" }));
      fireEvent.click(await screen.findByRole("button", { name: "2+" }));
      await vi.waitFor(() => expect(state.browseFilters[state.browseFilters.length - 1]).toMatchObject({ minBeds: 2 }));
      expect(screen.getByLabelText("Filters (1 active)").tagName).toBe("BUTTON");
    });
    it("nothing to show: a friendly empty state for renters (Renting) with one action to browse, and Add a property once (Owning, in the owner empty state)", async () => {
      renderAt("/rentals?tab=rent");
      expect(await screen.findByText("No home connected yet")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Browse homes for rent" }).getAttribute("href")).toBe("/rentals");
      cleanup();
      renderAt("/rentals?tab=own");
      await screen.findByText("Own a rental?");
      expect(screen.getAllByRole("button", { name: "Add a property" })).toHaveLength(1);
    });
    it("desktop: picking Buy then Rent in the filter sheet swaps the list and keeps the section tabs", async () => {
      desktop.on = true;
      renderAt("/rentals");
      await screen.findByText(/New homes for rent show up here/);
      expect(screen.getByRole("tab", { name: "Renting" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Filters" }));
      fireEvent.click(within(await screen.findByRole("group", { name: "Rent or buy" })).getByRole("button", { name: "Buy" }));
      expect(await screen.findByText(/New homes for sale show up here/)).toBeTruthy();
      // The list is keyed by Rent / Buy, so picking one closes the sheet; the section tabs stay.
      expect(screen.getByRole("tab", { name: "Renting" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Filters (1 active)" }));
      fireEvent.click(within(await screen.findByRole("group", { name: "Rent or buy" })).getByRole("button", { name: "Rent" }));
      expect(await screen.findByText(/New homes for rent show up here/)).toBeTruthy();
      expect(screen.queryByText(/New homes for sale show up here/)).toBeNull();
    });
  });

  it("one account for everyone: Renting holds the renter part, Owning the owner part", async () => {
    const { unmount } = renderAt("/rentals?tab=own");
    expect(await screen.findByRole("button", { name: "Add a property" })).toBeTruthy();
    expect(screen.getByText("Properties you own")).toBeTruthy();
    expect(screen.queryByText("Homes you rent")).toBeNull();
    unmount();
    renderAt("/rentals?tab=rent");
    expect(await screen.findByText(/When your landlord sends you an invite link/)).toBeTruthy();
    expect(screen.getByText("Homes you rent")).toBeTruthy();
    expect(screen.queryByText("Properties you own")).toBeNull();
  });

  it("an emergency shows the 911 / utility steps BEFORE anything is sent (Q40)", async () => {
    state.tenancies = [TENANCY];
    renderAt("/rentals?tab=rent");
    fireEvent.click(await screen.findByRole("button", { name: "Request a repair" }));
    fireEvent.click(screen.getByLabelText(/Emergency/));
    expect(screen.getByRole("alert").textContent).toMatch(/call 911/i);
    expect(screen.getByRole("link", { name: "Call 911" }).getAttribute("href")).toBe("tel:911");
    expect(screen.queryByRole("button", { name: "Send to my landlord" })).toBeNull();
    // HOM-03: the tap itself tells the landlord (src/test/homesAudit1227/emergency.test.tsx).
    expect(reportEmergency).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /I'm safe/ }));
    await waitFor(() => expect(reportEmergency).toHaveBeenCalledTimes(1));
  });

  // The ID + ownership proof live under Homes > Owning since the section dashboard (2026-10-19).
  describe("landlord ID: a photo sent with the ownership proof, reviewed by an admin, free (owner 2026-10-19)", () => {
    const NEEDS_PROOF = { id: "p1", owner_id: "u1", label: "Oak", street_address: "1 Oak", city: "Lafayette", zip_code: "70501", ownership_status: "needs_proof", ownership_review_note: null, auto_approve_limit_cents: null };
    const file = (name: string, type = "image/jpeg") => new File(["x"], name, { type });
    beforeEach(() => {
      vi.mocked(submitLandlordId).mockClear();
      vi.mocked(submitOwnershipProof).mockClear();
    });

    it("not verified: ONE Send for review takes the ID front, the optional back and the ownership proof; no price anywhere", async () => {
      state.identity = { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      const send = await screen.findByRole("button", { name: "Send for review" });
      expect(screen.getByText(/It's free/)).toBeTruthy();
      expect(screen.queryByText(/\$\d/)).toBeNull();
      expect(screen.getByRole("link", { name: "add your bank" }).getAttribute("href")).toBe("/profile?tab=earnings");
      expect(screen.getByText(/We delete the photo 30 days after it's checked/)).toBeTruthy();
      // Nothing is sent until both required files are there.
      expect((send as HTMLButtonElement).disabled).toBe(true);
      // The proof alone is not enough: the ID front is required too.
      fireEvent.change(screen.getByLabelText(/Ownership proof/), { target: { files: [file("deed.pdf", "application/pdf")] } });
      expect((send as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(screen.getByLabelText(/Back of your ID/), { target: { files: [file("back.jpg")] } });
      expect((send as HTMLButtonElement).disabled).toBe(true);
      fireEvent.change(screen.getByLabelText(/Photo of your ID, front/), { target: { files: [file("front.jpg")] } });
      expect((send as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(send);
      await waitFor(() => expect(submitOwnershipProof).toHaveBeenCalled());
      const idCall = vi.mocked(submitLandlordId).mock.calls[0] as unknown as [string, File, File | null];
      expect(idCall[0]).toBe("u1");
      expect(idCall[1].name).toBe("front.jpg");
      expect(idCall[2]?.name).toBe("back.jpg");
      expect(vi.mocked(submitOwnershipProof).mock.calls[0]?.slice(0, 2)).toEqual(["u1", "p1"]);
    });

    it("the file picks look like the app (owner bar 2026-10-19): no bare browser file button; each tile says what to pick, then names the chosen file", async () => {
      state.identity = { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      await screen.findByRole("button", { name: "Send for review" });
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
      expect(inputs.length).toBe(3);
      for (const i of inputs) expect(i.className.split(/\s+/)).toContain("sr-only");
      expect(screen.getAllByText("Tap to choose a file")).toHaveLength(3);
      fireEvent.change(screen.getByLabelText(/Photo of your ID, front/), { target: { files: [file("front.jpg")] } });
      expect(screen.getByLabelText(/Photo of your ID, front/).closest("label")?.textContent).toContain("front.jpg");
      expect(screen.getAllByText("Tap to choose a file")).toHaveLength(2);
    });

    it("an approved owner can sell the home: one Sell this home link per property, to the for-sale editor", async () => {
      state.identity = { verified: true, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [{ ...NEEDS_PROOF, ownership_status: "approved" }];
      renderAt("/rentals?tab=own");
      const sell = await screen.findByRole("link", { name: "Sell this home" });
      expect(sell.getAttribute("href")).toBe("/rentals/listings/new?sell=p1");
    });

    it("a property an admin took down shows the reason once, from the property, with no way to list on it (Q2187, lead must-fix 3)", async () => {
      state.identity = { verified: true, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [{ ...NEEDS_PROOF, ownership_status: "approved", listings_taken_down_at: "2026-10-19T07:00:00Z",
        listings_taken_down_reason: "Photos do not show this home." }];
      state.myListings = [];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText("Listings removed by Louisiana Helpr.")).toBeTruthy();
      expect(screen.getByText(/Photos do not show this home\./)).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Sell this home" })).toBeNull();
    });

    it("the owner's CURRENT listing shows (an old removed row never hides it; the list holds no removed rows)", async () => {
      state.identity = { verified: true, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [{ ...NEEDS_PROOF, ownership_status: "approved", listings_taken_down_at: null, listings_taken_down_reason: null }];
      state.myListings = [{ id: "l10", kind: "sale", property_id: "p1", unit_id: null, status: "live", removed_by_admin: false,
        removed_reason: null, expires_at: "2026-11-18T00:00:00Z" }];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText(/For sale:/)).toBeTruthy();
      expect(screen.queryByText("Listings removed by Louisiana Helpr.")).toBeNull();
      const lib = (await import("node:fs")).readFileSync("src/lib/rentals/listings.ts", "utf8");
      expect(lib).toMatch(/\.eq\("owner_id", uid\)\.neq\("status", "removed"\)/);
    });

    it("the back is optional: front + proof is enough", async () => {
      state.identity = { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      const send = await screen.findByRole("button", { name: "Send for review" });
      fireEvent.change(screen.getByLabelText(/Photo of your ID, front/), { target: { files: [file("front.jpg")] } });
      fireEvent.change(screen.getByLabelText(/Ownership proof/), { target: { files: [file("deed.pdf", "application/pdf")] } });
      fireEvent.click(send);
      await waitFor(() => expect(submitLandlordId).toHaveBeenCalled());
      expect((vi.mocked(submitLandlordId).mock.calls[0] as unknown as unknown[])[2]).toBeNull();
    });

    it("already verified (Stripe, payouts, or an approved ID): only the ownership proof is asked for", async () => {
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      expect(await screen.findByLabelText(/Ownership proof/)).toBeTruthy();
      expect(screen.queryByLabelText(/Photo of your ID/)).toBeNull();
      expect(screen.queryByText(/Every landlord on Louisiana Helpr is ID-verified/)).toBeNull();
    });

    it("pending: the ID is with our team, no second ID upload", async () => {
      state.identity = { verified: false, idStatus: "pending_review", reviewNote: null, submittedAt: "2026-10-19T00:00:00Z", reviewedAt: null };
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText(/Your ID is with our team for review/)).toBeTruthy();
      expect(screen.queryByLabelText(/Photo of your ID/)).toBeNull();
    });

    it("rejected: needs a new photo, with the admin's note, and the ID form alone when no property waits for proof", async () => {
      state.identity = { verified: false, idStatus: "rejected", reviewNote: "The photo is blurry", submittedAt: null, reviewedAt: "2026-10-19T00:00:00Z" };
      state.properties = [{ ...NEEDS_PROOF, ownership_status: "approved" }];
      state.units = [{ id: "un1", property_id: "p1", label: "A" }];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText("We need a new photo of your ID.")).toBeTruthy();
      expect(screen.getByText("Reason: The photo is blurry")).toBeTruthy();
      expect(screen.getByLabelText(/Photo of your ID, front/)).toBeTruthy();
      expect(screen.queryByLabelText(/Ownership proof/)).toBeNull();
      // Inviting waits for the ID.
      expect((screen.getByRole("button", { name: "Invite tenant" }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText("You can invite tenants once your ID is checked.")).toBeTruthy();
    });

    it("an invite refused for identity refreshes the state instead of a dead end", async () => {
      state.properties = [{ ...NEEDS_PROOF, ownership_status: "approved" }];
      state.units = [{ id: "un1", property_id: "p1", label: "A" }];
      vi.mocked(inviteTenant).mockRejectedValueOnce(new RentalsCopyError(null, { message: "identity_not_verified", code: "42501" }));
      renderAt("/rentals?tab=own");
      fireEvent.click(await screen.findByRole("button", { name: "Invite tenant" }));
      await waitFor(() => expect(inviteTenant).toHaveBeenCalled());
    });

    it("the ID went through but the proof failed: says the ID is in, and shows the server's state", async () => {
      state.identity = { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      state.properties = [NEEDS_PROOF];
      vi.mocked(submitOwnershipProof).mockRejectedValueOnce(new RentalsCopyError("That file didn't upload. Try adding it again.", new Error("bad_proof_path")));
      const toastError = vi.spyOn((await import("sonner")).toast, "error");
      renderAt("/rentals?tab=own");
      const send = await screen.findByRole("button", { name: "Send for review" });
      fireEvent.change(screen.getByLabelText(/Photo of your ID, front/), { target: { files: [file("front.jpg")] } });
      fireEvent.change(screen.getByLabelText(/Ownership proof/), { target: { files: [file("deed.pdf", "application/pdf")] } });
      fireEvent.click(send);
      await waitFor(() => expect(toastError).toHaveBeenCalledWith("That file didn't upload. Try adding it again. Your ID was sent for review; only the ownership proof didn't go through."));
      toastError.mockRestore();
    });

    it("an approved review whose verdict was taken away asks for a new photo (never a dead end)", async () => {
      state.identity = { verified: false, idStatus: "approved", reviewNote: null, submittedAt: null, reviewedAt: "2026-10-19T00:00:00Z" };
      state.properties = [NEEDS_PROOF];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText("We need a new photo of your ID.")).toBeTruthy();
      expect(screen.getByLabelText(/Photo of your ID, front/)).toBeTruthy();
    });

    it("adding a property no longer needs an ID first", async () => {
      vi.mocked(createProperty).mockResolvedValueOnce("p9");
      state.identity = { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
      renderAt("/rentals?tab=own");
      fireEvent.click(await screen.findByRole("button", { name: "Add a property" }));
      expect(screen.getByText(/Next you send ownership proof and, if you aren't ID-verified yet, a photo of your ID/)).toBeTruthy();
    });
  });

  it("under 18: no repair request or property buttons (Q59)", async () => {
    state.underAge = true;
    state.tenancies = [TENANCY];
    const { unmount } = renderAt("/rentals?tab=rent");
    expect(await screen.findByText(/must be 18 or older/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request a repair" })).toBeNull();
    unmount();
    const added = renderAt("/rentals?tab=own&add=1");
    expect(await screen.findByText(/must be 18 or older/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a property" })).toBeNull();
    expect(screen.queryByLabelText("Property name")).toBeNull();
    added.unmount();
    // No property yet and not adding: the "Own a rental?" empty state, still without its Add a property button.
    renderAt("/rentals?tab=own");
    expect(await screen.findByText("Own a rental?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a property" })).toBeNull();
  });

  it("the landlord can only decline after picking a reason (Q46)", async () => {
    state.request = REQ;
    renderAt(`/rentals/requests/${RID}`);
    const decline = await screen.findByRole("button", { name: "Send my answer" });
    expect((decline as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Already scheduled"));
    expect((decline as HTMLButtonElement).disabled).toBe(false);
  });

  it("a declined request shows the landlord's reason to the tenant", async () => {
    state.request = { ...REQ, landlord_id: "l1", tenant_id: "u1", status: "declined", decline_reason_code: "not_my_responsibility", decline_reason_text: "Tenant damage", decided_at: "2026-10-15T07:00:00Z" };
    renderAt(`/rentals/requests/${RID}`);
    expect(await screen.findByText(/Not my responsibility under the lease/)).toBeTruthy();
    expect(screen.getByText(/Tenant damage/)).toBeTruthy();
    expect(screen.getByText("Answered")).toBeTruthy();
  });

  describe("an approved request: the linked job's real state, not 'a job id is set' (lh-money-escrow review #1)", () => {
    const approved = { ...REQ, status: "approved", decided_at: "2026-10-15T07:00:00Z", job_id: "j1" };
    it("landlord, payment failed or abandoned: the post button is back", async () => {
      state.request = approved;
      state.job = { jobId: "j1", booking: "none", jobStatus: "open" };
      renderAt(`/rentals/requests/${RID}`);
      fireEvent.click(await screen.findByRole("button", { name: "Post the repair job" }));
      expect(await screen.findByText("Post a job form")).toBeTruthy();
    });
    it("landlord under 18: Post the repair job is greyed out and goes nowhere (Q1586(c))", async () => {
      state.underAge = true;
      state.request = approved;
      state.job = { jobId: "j1", booking: "none", jobStatus: "open" };
      renderAt(`/rentals/requests/${RID}`);
      const btn = await screen.findByRole("button", { name: "Post the repair job" });
      expect(btn.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(btn);
      expect(screen.queryByText("Post a job form")).toBeNull();
    });
    it("landlord, checkout in flight: says so, and no second post", async () => {
      state.request = approved;
      state.job = { jobId: "j1", booking: "paying", jobStatus: "open" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText(/Checkout started/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Post the repair job" })).toBeNull();
    });
    it("landlord, posted but never paid (slice 3, one live job per request): cancel that job, no second post", async () => {
      state.request = approved;
      state.job = { jobId: "j1", booking: "unpaid", jobStatus: "open" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("Posted, not paid yet")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Post the repair job" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Cancel that job" }));
      await vi.waitFor(() => expect(cancelRequestJob).toHaveBeenCalledWith(RID));
    });
    it("landlord, mid-refund: 'Refund in progress', not 'paying'", async () => {
      state.request = approved;
      state.job = { jobId: "j1", booking: "refunding", jobStatus: "cancelled" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("Refund in progress.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Post the repair job" })).toBeNull();
    });
    it("tenant, linked but not funded: 'Approved. No Helpr is booked yet.' and no 'Was it fixed?'", async () => {
      state.request = { ...approved, landlord_id: "l1", tenant_id: "u1" };
      state.job = { jobId: "j1", booking: "none", jobStatus: "open" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("Approved. No Helpr is booked yet.")).toBeTruthy();
      expect(screen.queryByText("Was it fixed?")).toBeNull();
    });
    it("tenant, booked and work started: 'Was it fixed?' shows", async () => {
      state.request = { ...approved, landlord_id: "l1", tenant_id: "u1" };
      state.job = { jobId: "j1", booking: "booked", jobStatus: "in_progress" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("A Helpr is working on it.")).toBeTruthy();
      expect(screen.getByText("Was it fixed?")).toBeTruthy();
    });
  });

  describe("the Helpr's before/after photos (Q2058, owner Q42)", () => {
    const booked = { ...REQ, status: "approved", decided_at: "2026-10-15T07:00:00Z", job_id: "j1", landlord_id: "l1", tenant_id: "u1" };
    const PHOTOS = [
      { kind: "before" as const, photo_path: "j1/h1/before.jpg" },
      { kind: "after" as const, photo_path: "j1/h1/after.jpg" },
    ];
    it("tenant: the booked job's before and after photos show on the request", async () => {
      state.request = booked;
      state.job = { jobId: "j1", booking: "booked", jobStatus: "completed" };
      state.jobPhotos = PHOTOS;
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("The Helpr's photos")).toBeTruthy();
      expect((screen.getByAltText("Before photo") as HTMLImageElement).src).toBe("https://signed/j1/h1/before.jpg");
      expect((screen.getByAltText("After photo") as HTMLImageElement).src).toBe("https://signed/j1/h1/after.jpg");
    });
    it("landlord: the same photos", async () => {
      state.request = { ...booked, landlord_id: "u1", tenant_id: "t9" };
      state.job = { jobId: "j1", booking: "booked", jobStatus: "completed" };
      state.jobPhotos = PHOTOS;
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByAltText("After photo")).toBeTruthy();
      expect(screen.getByAltText("Before photo")).toBeTruthy();
    });
    it("not booked: no photo read and no card", async () => {
      state.request = booked;
      state.job = { jobId: "j1", booking: "unpaid", jobStatus: "open" };
      state.jobPhotos = PHOTOS;
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("Approved. No Helpr is booked yet.")).toBeTruthy();
      expect(screen.queryByText("The Helpr's photos")).toBeNull();
      expect(state.jobPhotoReads).toBe(0);
    });
    it("booked but no photos yet: no empty card", async () => {
      state.request = booked;
      state.job = { jobId: "j1", booking: "booked", jobStatus: "accepted" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("A Helpr is booked for this repair.")).toBeTruthy();
      await vi.waitFor(() => expect(state.jobPhotoReads).toBe(1));
      expect(screen.queryByText("The Helpr's photos")).toBeNull();
    });
  });

  describe("visit time (slice 3, owner Q41: the tenant OKs the visit time the Helpr offers)", () => {
    const AT = "2026-10-20T15:00:00+00:00";
    const booked = { ...REQ, status: "approved", decided_at: "2026-10-15T07:00:00Z", job_id: "j1", landlord_id: "l1", tenant_id: "u1",
      visit_job_id: "j1", visit_proposed_for: AT, visit_proposed_at: "2026-10-16T07:00:00Z", visit_confirmed_at: null };
    it("tenant: sees the offered time and OKs exactly that time", async () => {
      state.request = booked;
      state.job = { jobId: "j1", booking: "booked", jobStatus: "accepted" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText(/The Helpr offered/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "That works" }));
      await vi.waitFor(() => expect(confirmVisit).toHaveBeenCalledWith(RID, AT));
    });
    it("tenant: an offer made for an earlier job is not shown", async () => {
      state.request = { ...booked, visit_job_id: "j0" };
      state.job = { jobId: "j1", booking: "booked", jobStatus: "accepted" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("A Helpr is booked for this repair.")).toBeTruthy();
      expect(screen.queryByText(/The Helpr offered/)).toBeNull();
    });
    it("landlord: sees the offer and that the tenant OK'd it, with no OK button", async () => {
      state.request = { ...booked, landlord_id: "u1", tenant_id: "t9", visit_confirmed_at: "2026-10-16T08:00:00Z" };
      state.job = { jobId: "j1", booking: "booked", jobStatus: "accepted" };
      renderAt(`/rentals/requests/${RID}`);
      expect(await screen.findByText("Your tenant said yes to this time.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "That works" })).toBeNull();
    });
  });

  describe("ending a tenancy: both sides have the control (rentals_end_tenancy)", () => {
    const confirmIn = async (button: string, confirm: string) => {
      fireEvent.click(await screen.findByRole("button", { name: button }));
      const dialog = await screen.findByRole("alertdialog");
      const yes = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === confirm)!;
      // HOM-13: the deposit deadline counts from the day the lease ended, so nothing ends before a day is picked.
      fireEvent.click(yes);
      expect(vi.mocked(endTenancy)).not.toHaveBeenCalled();
      fireEvent.change(within(dialog).getByLabelText("What day did the lease end?"), { target: { value: "2026-11-30" } });
      fireEvent.click(yes);
    };
    beforeEach(() => vi.mocked(endTenancy).mockClear());

    it("a tenant leaves a home they rent, after a confirm", async () => {
      state.tenancies = [TENANCY];
      renderAt("/rentals?tab=rent");
      await confirmIn("Leave this home", "Leave home");
      await vi.waitFor(() => expect(vi.mocked(endTenancy)).toHaveBeenCalledWith("t1", "2026-11-30"));
    });

    it("a landlord ends an active tenancy and cancels an unused invite, each after a confirm", async () => {
      state.properties = [{ id: "p1", owner_id: "u1", label: "Oak", street_address: "1 Oak", city: "Lafayette", zip_code: "70501", ownership_status: "approved", auto_approve_limit_cents: null }];
      state.units = [{ id: "u9", property_id: "p1", label: "A" }];
      state.live = [
        { id: "ta", unit_id: "u9", status: "active", accepted_at: "2026-10-16T12:00:00Z", invite_expires_at: "2026-10-30T12:00:00Z", created_at: "2026-10-16T11:00:00Z" },
        { id: "ti", unit_id: "u9", status: "invited", accepted_at: null, invite_expires_at: "2099-10-30T12:00:00Z", created_at: "2026-10-17T11:00:00Z" },
        { id: "tx", unit_id: "u9", status: "invited", accepted_at: null, invite_expires_at: "2026-10-01T12:00:00Z", created_at: "2026-09-17T11:00:00Z" },
      ];
      renderAt("/rentals?tab=own");
      expect(await screen.findByText(/Tenant since/)).toBeTruthy();
      expect(screen.getByText(/Invite not used yet/)).toBeTruthy();
      // An invite past its date says so, and can still be cancelled (lh-money-escrow review of 801589ae1 #5).
      expect(screen.getByText(/Invite expired .*never used/)).toBeTruthy();
      await confirmIn("End tenancy", "End tenancy");
      await vi.waitFor(() => expect(vi.mocked(endTenancy)).toHaveBeenCalledWith("ta", "2026-11-30"));
      fireEvent.click((await screen.findAllByRole("button", { name: "Cancel invite" }))[0]);
      const dialog = await screen.findByRole("alertdialog");
      fireEvent.click(Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Cancel invite")!);
      await vi.waitFor(() => expect(vi.mocked(endTenancy)).toHaveBeenCalledWith("ti"));
    });

    it("D2: the rent record shows in each home rented and under each CONNECTED unit only (never an invite)", async () => {
      state.tenancies = [TENANCY];
      state.properties = [{ id: "p1", owner_id: "u1", label: "Oak", street_address: "1 Oak", city: "Lafayette", zip_code: "70501", ownership_status: "approved", auto_approve_limit_cents: null }];
      state.units = [{ id: "u9", property_id: "p1", label: "A" }];
      state.live = [
        { id: "ta", unit_id: "u9", status: "active", accepted_at: "2026-10-16T12:00:00Z", invite_expires_at: "2026-10-30T12:00:00Z", created_at: "2026-10-16T11:00:00Z" },
        { id: "ti", unit_id: "u9", status: "invited", accepted_at: null, invite_expires_at: "2099-10-30T12:00:00Z", created_at: "2026-10-17T11:00:00Z" },
      ];
      // Main's Renting | Owning tabs: the home rented on Renting, the connected unit on Owning.
      const { unmount } = renderAt("/rentals?tab=own");
      await screen.findByText(/Tenant since/);
      expect(screen.getAllByTestId("rent-panel").map((e) => e.textContent)).toEqual(["rent ta"]);
      unmount();
      renderAt("/rentals?tab=rent");
      expect((await screen.findAllByTestId("rent-panel")).map((e) => e.textContent)).toEqual(["rent t1"]);
    });

    it("HOM-32: a home whose landlord's account is gone stays on Renting, with the day it is kept until and no lease card", async () => {
      state.tenancies = [];
      state.ended = [
        { tenancy_id: "kept-t", side: "tenant", label: "Pine", unit_label: "", settled: true, kept_until: "2029-12-30" },
        { tenancy_id: "old-t", side: "tenant", label: "Elm", unit_label: "", settled: true },
      ];
      renderAt("/rentals?tab=rent");
      expect((await screen.findByTestId("kept-record")).textContent).toContain("until Dec 30, 2029");
      expect(screen.getAllByTestId("rent-panel").map((e) => e.textContent)).toEqual(["rent kept-t", "rent old-t"]);
      expect(screen.getAllByTestId("lease-panel").map((e) => e.textContent)).toEqual(["lease old-t"]);
    });

    it("D6: the deposit shows beside the rent record, and a moved-out tenancy's deposit stays on the right side until settled", async () => {
      state.tenancies = [TENANCY];
      state.properties = [{ id: "p1", owner_id: "u1", label: "Oak", street_address: "1 Oak", city: "Lafayette", zip_code: "70501", ownership_status: "approved", auto_approve_limit_cents: null }];
      state.units = [{ id: "u9", property_id: "p1", label: "A" }];
      state.live = [{ id: "ta", unit_id: "u9", status: "active", accepted_at: "2026-10-16T12:00:00Z", invite_expires_at: "2026-10-30T12:00:00Z", created_at: "2026-10-16T11:00:00Z" }];
      state.ended = [
        { tenancy_id: "old-l", side: "landlord", label: "Elm", unit_label: "B", settled: false },
        { tenancy_id: "old-t", side: "tenant", label: "Pine", unit_label: "", settled: true },
      ];
      const { unmount } = renderAt("/rentals?tab=own");
      await screen.findByText(/Tenant since/);
      expect(screen.getAllByTestId("deposit-panel").map((e) => e.textContent).sort()).toEqual(["deposit old-l", "deposit ta"]);
      const own = screen.getByRole("region", { name: "Properties you own" });
      expect(within(own).getByText(/Elm, B/).closest("[data-testid=moved-out-deposit]")).toBeTruthy();
      unmount();
      renderAt("/rentals?tab=rent");
      expect((await screen.findAllByTestId("deposit-panel")).map((e) => e.textContent).sort()).toEqual(["deposit old-t", "deposit t1"]);
      const rent = screen.getByRole("region", { name: "Homes you rent" });
      expect(within(rent).getByText(/Pine/).closest("[data-testid=moved-out-deposit]")).toBeTruthy();
    });

    it("closing the confirm ends nothing", async () => {
      state.tenancies = [TENANCY];
      renderAt("/rentals?tab=rent");
      fireEvent.click(await screen.findByRole("button", { name: "Leave this home" }));
      fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
      expect(vi.mocked(endTenancy)).not.toHaveBeenCalled();
    });
  });

  // @mutate src/components/sections/SectionTabs.tsx | { value: BROWSE as string, label: tr("tabs.browse") }, ...tabs.map | ...tabs.map
  describe("Homes section dashboard (owner, 2026-10-19)", () => {
    it("phone: opens on Browse with the same Browse | Renting | Owning tabs row as desktop (V-482), and Renting and Owning are in My Homes too (the Vinted header, owner 11-08)", async () => {
      state.homeLoads = false;
      renderAt("/rentals");
      expect(await screen.findByText(/New homes for rent show up here/)).toBeTruthy();
      const section = screen.getByRole("tablist", { name: "Homes" });
      expect(within(section).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Browse", "Renting", "Owning"]);
      const mine = screen.getByRole("navigation", { name: "My Homes" });
      expect(within(mine).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Renting", "/rentals?tab=rent"], ["Owning", "/rentals?tab=own"]]);
    });
    it("phone: on a list (Owning) the Browse tab is the way back", async () => {
      renderAt("/rentals?tab=own");
      const section = await screen.findByRole("tablist", { name: "Homes" });
      expect(within(section).getByRole("tab", { name: "Owning" }).getAttribute("aria-selected")).toBe("true");
      fireEvent.click(within(section).getByRole("tab", { name: "Browse" }));
      expect(await screen.findByText(/New homes for rent show up here/)).toBeTruthy();
    });
    it("desktop: opens on Browse, leftmost, with one-word tabs; Browse needs no rental data", async () => {
      desktop.on = true;
      state.homeLoads = false;
      renderAt("/rentals");
      // The SECTION toggle (Rent or Buy is a choice in Browse's filter sheet, HomesBrowse.tsx).
      const section = await screen.findByRole("tablist", { name: "Homes" });
      const tabs = within(section).getAllByRole("tab");
      expect(tabs.map((t) => t.textContent)).toEqual(["Browse", "Renting", "Owning"]);
      expect(tabs[0].getAttribute("aria-selected")).toBe("true");
      // Browse is the listings (Rent | Buy), drawn without the rental data.
      expect(await screen.findByText(/New homes for rent show up here/)).toBeTruthy();
      expect(tabs.length).toBeGreaterThan(2);
    });
    it("Owning: a status box shows only its group; a second tap shows every group", async () => {
      state.properties = [{ id: "p1", owner_id: "u1", label: "Oak", street_address: "1 Oak", city: "Lafayette", zip_code: "70501", ownership_status: "approved", auto_approve_limit_cents: null }];
      renderAt("/rentals?tab=own");
      expect(await screen.findByRole("button", { name: "Add a property" })).toBeTruthy();
      const needs = document.querySelector('[data-status-box="needs"]') as HTMLButtonElement;
      fireEvent.click(needs);
      expect(needs.getAttribute("aria-pressed")).toBe("true");
      expect(screen.queryByText("Properties you own")).toBeNull();
      fireEvent.click(needs);
      expect(needs.getAttribute("aria-pressed")).toBe("false");
      expect(screen.getByText("Properties you own")).toBeTruthy();
    });
    it("the top bar's + (?tab=own&add=1) opens the add-property form", async () => {
      renderAt("/rentals?tab=own&add=1");
      expect(await screen.findByLabelText("Property name")).toBeTruthy();
    });
  });
});
