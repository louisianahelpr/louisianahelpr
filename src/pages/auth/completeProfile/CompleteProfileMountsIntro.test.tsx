/**
 * Mount wiring: the real Finish-your-profile page (CompleteProfile) draws its
 * intro, and with it the "details were cleared" notice when the server says a
 * pre-verification wipe happened.
 *
 * preVerificationWipeNotice.test.tsx renders CompleteProfileIntro alone, so a
 * page that stopped mounting it stayed green; main's Vacuity (run
 * 38317156550, 2026-10-12) flagged it as a mount-wiring gap.
 *
 * @mutate src/pages/auth/CompleteProfile.tsx |             <CompleteProfileIntro nameShown={nameAsked && !providerGaveName} />\n |             \n
 * A3-30 (audit 11-01): the page names the next step. Design audit area 11b M6: only after a first Finish (no nag
 * before any typing), and without "step 2 of 2" (the Terms step before it made that count wrong).
 * (FTU-0125, audit 12-3: with one item left the list alone names it; the "Next:" line with two or more is guarded in
 * src/test/fixQueue1203/q5-124.test.tsx.)
 * @mutate src/pages/auth/CompleteProfile.tsx |             {attempted && <StillNeededList checklist={checklist} allComplete={allComplete} t={t} />}\n |
 * @mutate src/pages/auth/CompleteProfile.tsx |             {attempted && <StillNeededList | {true && <StillNeededList
 * @mutate src/pages/auth/completeProfile/ProfileNextStep.tsx |   return { step: next.step, n: checklist.filter((c) => c.done).length + 1, total: checklist.length }; |   return { step: next.step, n: 1, total: checklist.length };
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CompleteProfile from "../CompleteProfile";

const user = { id: "u-1", email: "member@example.com", app_metadata: {}, user_metadata: {} };
// Owner 11-14: the full form is drawn for a member who has agreed (Terms + 18+) and is headed to a commitment route.
const profile = { user_id: "u-1", full_name: "", phone: null, date_of_birth: null, location: null, zip_code: null, bio: null, avatar_url: null, is_legacy_user: false, accepted_terms_at: "2026-11-01T00:00:00Z", age_attested_at: "2026-11-01T00:00:00Z" };
const AT_POST = ["/complete-profile?next=%2Fpost-job"];

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user, profile, isLoading: false, refresh: async () => {} }),
}));
vi.mock("@/hooks/useSignOutAction", () => ({ useSignOutAction: () => ({ signingOut: false, signOut: () => {} }) }));
vi.mock("@/hooks/useDeleteAccount", () => ({ useDeleteAccount: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: null, unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "" }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order", "limit", "maybeSingle", "single", "in"]) q[k] = () => q;
  q.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null });
  return {
    supabase: {
      rpc: async (fn: string) => ({ data: fn === "has_pre_verification_wipe" ? true : null, error: null }),
      from: () => q,
      auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user }, error: null }) },
      storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
});

describe("Finish your profile mounts its intro", () => {
  it("the page shows the intro sentence and, after a wipe, the cleared-details notice", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={AT_POST}>
          <CompleteProfile />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // FTU-0114 (fix queue 12-03 Q3-35): the intro says why the name is asked, not "before you can use Helpr".
    expect(screen.getByText(/Neighbors see your name on your posts, listings and messages/)).toBeInTheDocument();
    expect(await screen.findByTestId("pre-verification-wipe-notice")).toBeInTheDocument();
  });

  it("A3-30 + 11b M6: Finish is pressable, and only after a first press does it name the next step", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={AT_POST}><CompleteProfile /></MemoryRouter></QueryClientProvider>);
    const finish = await screen.findByRole("button", { name: /^Finish$/ });
    expect(screen.queryByText(/^Next: /)).toBeNull();
    expect(screen.queryByText("Still needed")).toBeNull();
    expect(finish).not.toBeDisabled();
    fireEvent.click(finish);
    // FTU-0125 (audit 12-3): only the full name is missing, so the box names it once: "Still needed" + "Full name".
    expect(await screen.findByText("Still needed")).toBeInTheDocument();
    expect(screen.getAllByText("Full name").some((e) => e.tagName === "LI")).toBe(true);
    expect(screen.queryByText(/^Next: /)).toBeNull();
  });
});

describe("profileNextStep (A3-30)", () => {
  it("the first missing step, numbered after the done ones; nothing once all are done", async () => {
    const { profileNextStep } = await import("./ProfileNextStep");
    expect(profileNextStep([{ done: true, step: "a" }, { done: false, step: "b" }, { done: false, step: "c" }])).toEqual({ step: "b", n: 2, total: 3 });
    expect(profileNextStep([{ done: true, step: "a" }])).toBeNull();
  });
});
