/**
 * FTU-0747 (ID sheet half): a poster whose offer was refused goes to Stripe from the ID sheet (reason "post",
 * src/lib/posterIdAtOffer.ts). The sheet now carries that reason through Stripe's return_path
 * (verify_reason=post), and the done view says to send the offer again instead of "You're all set".
 * Any other entry still comes back in the general words.
 *
 * @mutate src/components/identity/IdentityCheckSheet.tsx |     const entryReason: IdentityCheckReason = linkReason === "start" ? "start" : returnReason(linkReason); |     const entryReason: IdentityCheckReason = "general";
 * @mutate src/components/identity/IdentityCheckSheet.tsx |       if (returnReason(reason) !== "general") back.set("verify_reason", reason); |
 * @mutate src/components/identity/IdentityCheckSheet.tsx |     : view === "verified" && reason === "post" ? VERIFIED_OFFER\n | \n
 * @mutate src/lib/i18n/enIdentity.ts |   "idv.verified.bodyOffer": "Your ID check is done. Send your offer again.", |   "idv.verified.bodyOffer": "Thanks. You're all set, and you won't be asked again.",
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";

const state = {
  profile: { idv_status: "verified" as string | null, updated_at: null as string | null },
  invoke: vi.fn(),
};

vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return {
    supabase: {
      from: () => chain,
      functions: { invoke: (...a: unknown[]) => state.invoke(...a) },
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    },
  };
});
const stable = { user: { id: "u1" }, refresh: async () => {} };
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: stable.user, profile: state.profile, refresh: stable.refresh }),
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { IdentityCheckHost } from "@/components/identity/IdentityCheckSheet";
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";

beforeEach(() => {
  setIdentityCheckOn(true);
  state.invoke.mockReset();
});
afterEach(() => {
  act(() => closeIdentityCheck());
  setIdentityCheckOn(false);
});

const ALL_SET = "Thanks. You're all set, and you won't be asked again.";
const SEND_AGAIN = "Your ID check is done. Send your offer again.";

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <IdentityCheckHost />
    </MemoryRouter>,
  );
}

describe("FTU-0747: the ID sheet after a refused offer", () => {
  it("back from Stripe with verify_reason=post, the done view says to send the offer again", async () => {
    state.profile = { idv_status: "verified", updated_at: null };
    renderAt("/posts?idv=complete&verify_reason=post");
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(SEND_AGAIN)).toBeTruthy();
    expect(screen.queryByText(ALL_SET)).toBeNull();
  });

  it("back from Stripe with no reason, it still says you're all set", async () => {
    state.profile = { idv_status: "verified", updated_at: null };
    renderAt("/home?idv=complete");
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(ALL_SET)).toBeTruthy();
    expect(screen.queryByText(SEND_AGAIN)).toBeNull();
  });

  it("starting the check from the offer refusal puts verify_reason=post in return_path; other entries do not", async () => {
    state.profile = { idv_status: null, updated_at: null };
    state.invoke.mockResolvedValue({ data: { url: "https://verify.stripe.com/x" }, error: null });
    renderAt("/posts");
    await act(async () => { openIdentityCheck("post"); });
    await act(async () => { fireEvent.click(screen.getByTestId("identity-check-primary")); });
    const offerBody = state.invoke.mock.calls[0][1].body as { return_path: string };
    expect(new URLSearchParams(offerBody.return_path.split("?")[1] ?? "").get("verify_reason")).toBe("post");

    act(() => closeIdentityCheck());
    await act(async () => { openIdentityCheck("general"); });
    await act(async () => { fireEvent.click(screen.getByTestId("identity-check-primary")); });
    const generalBody = state.invoke.mock.calls[1][1].body as { return_path: string };
    expect(generalBody.return_path).not.toContain("verify_reason");
  });

  it("the words are plain and have a Spanish shape", () => {
    expect(enIdentity["idv.verified.bodyOffer"]).toBe(SEND_AGAIN);
    expect(esIdentity["idv.verified.bodyOffer"]).toBe("Su verificación de identidad está lista. Envíe su oferta otra vez.");
  });

  // FTU-1265: a delivery Helpr's reason survives Stripe's return; the sheet says the next tap, or that it stays open.
  it("deliver: return_path carries verify_reason=deliver, and the return says Tap Accept delivery", async () => {
    state.profile = { idv_status: null, updated_at: null };
    state.invoke.mockResolvedValue({ data: { url: "https://verify.stripe.com/x" }, error: null });
    renderAt("/declutter?tab=deliver");
    await act(async () => { openIdentityCheck("deliver"); });
    await act(async () => { fireEvent.click(screen.getByTestId("identity-check-primary")); });
    const body = state.invoke.mock.calls[state.invoke.mock.calls.length - 1][1].body as { return_path: string };
    expect(new URLSearchParams(body.return_path.split("?")[1] ?? "").get("verify_reason")).toBe("deliver");
    act(() => closeIdentityCheck());
  });

  it("deliver: back verified, the done view says Tap Accept delivery", async () => {
    state.profile = { idv_status: "verified", updated_at: null };
    renderAt("/declutter?tab=deliver&idv=complete&verify_reason=deliver");
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText(enIdentity["idv.verified.bodyDeliver"])).toBeTruthy();
    expect(screen.queryByText(ALL_SET)).toBeNull();
    act(() => closeIdentityCheck());
  });
});
