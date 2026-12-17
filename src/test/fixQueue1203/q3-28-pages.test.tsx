/**
 * Fix queue 12-3 Q3-28 (pages): your own hidden public page (V-192) and Saved Helprs (FTU-0631).
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | : <Link to="/profile">{t("yp.seeMyAccount")}</Link>} | : <Link to="/profile">{t("yp.goToProfile")}</Link>}
 * @mutate src/components/profile/SavedHelpersTab.tsx | {wordInLang("sh.saved.offerNote", "Offer a job sends it to that Helpr first, for a time you choose.")} | {null}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { esAccount } from "@/lib/i18n/esAccount";
import { esYourPage } from "@/lib/i18n/esYourPage";

const rpc = vi.fn();
let hook: Record<string, unknown>;
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title?: ReactNode; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u-hallie" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u-hallie" }, profile: { handle: "hallie-h", email_verified: true }, isLoading: false }) }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: null, gatedProps: () => ({}) }) }));
vi.mock("@/components/profile/savedHelpersTab/SavedHelperCard", () => ({ SavedHelperCard: () => <div>helper card</div> }));
vi.mock("@/components/profile/savedHelpersTab/useSavedHelpers", () => ({ useSavedHelpers: () => hook }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { SavedHelpersTab } = await import("@/components/profile/SavedHelpersTab");

const HELPER = { helper_id: "h1", saved_at: "2026-11-01T00:00:00Z", note: null, profiles: { full_name: "Hallie H." } };
const base = {
  helpers: [], loading: false, loadError: null, retrying: false, wasOffline: false, search: "", setSearch: () => {},
  sortBy: "recent", setSortBy: () => {}, categoryFilter: null, setCategoryFilter: () => {}, editingNoteFor: null,
  noteDraft: "", setNoteDraft: () => {}, savingNote: false, loadSavedHelpers: () => {}, openNoteEditor: () => {},
  cancelNoteEditor: () => {}, saveNote: () => {}, handleRemove: () => {}, filtered: [], activeSortLabel: "Recent activity",
};

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  hook = { ...base };
});

describe("Q3-28 pages", () => {
  it("V-192: your own hidden page is titled Your public page and its button says where it goes", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/u/hallie-h"]}>
          <Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Your public profile is hidden right now")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your public page");
    expect(screen.getByRole("link", { name: "See my account" }).getAttribute("href")).toBe("/profile");
    expect(screen.queryByText("Go to your profile")).toBeNull();
    expect(esYourPage["yp.seeMyAccount"]).toBe("Ver mi cuenta");
    expect(esYourPage["yp.yourPublicPage"]).toBe("Su página pública");
  });

  it("FTU-0631: Saved Helprs says how anyone gets saved and what Offer a job does, with no 'one-tap rebooking'", () => {
    const { unmount } = render(<MemoryRouter><SavedHelpersTab onBack={() => {}} /></MemoryRouter>);
    const empty = document.body.textContent ?? "";
    expect(empty).toContain("Tap the heart on any Helpr's profile to save them here. Then tap Offer a job to send them a job first, for a time you choose.");
    expect(empty).not.toMatch(/one-tap rebooking|After your next job/);
    expect(document.querySelector("[data-saved-offer-note]")).toBeNull();
    unmount();
    hook = { ...base, helpers: [HELPER], filtered: [HELPER] };
    render(<MemoryRouter><SavedHelpersTab onBack={() => {}} /></MemoryRouter>);
    expect(document.querySelector("[data-saved-offer-note]")!.textContent).toBe("Offer a job sends it to that Helpr first, for a time you choose.");
    // FTU-0661 (audit 1216): the opt-in nudge is findable from here.
    expect(document.querySelector("[data-saved-nudge-link]")!.getAttribute("href")).toBe("/profile?tab=notifications");
    expect(esAccount["sh.saved.offerNote"]).toContain("Dar trabajo");
    expect(esAccount["sh.saved.emptyBody"]).toContain("Dar trabajo");
  });
});
