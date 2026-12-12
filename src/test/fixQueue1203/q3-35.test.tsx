/**
 * Fix queue 1203 Q3-35 (guest sell sign-up words, give-away note, Finish your profile intro). One test per finding,
 * named with its id.
 *
 * @mutate src/components/declutter/SellGuestSignup.tsx | {tr("sf.gu.body2")} | {tr("sf.gu.body")}
 * @mutate src/pages/auth/CompleteProfile.tsx | {t(nameAsked && !providerGaveName ? "profileGate.titleName" : "profileGate.title")} | {t("profileGate.title")}
 * @mutate src/pages/auth/completeProfile/CompleteProfileIntro.tsx | {t(nameShown ? "profileGate.introName" : "profileGate.introRest")} | {t("profileGate.intro")}
 * @mutate src/pages/auth/CompleteProfile.tsx |             {!(moreOpen \|\| location \|\| zipCode \|\| bio) ? ( |             {false ? (
 * @mutate src/components/declutter/SellHandoverChoices.tsx | (free ? w === "porch" : | (free ? w !== "delivery" :
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" hidePriceLine={hidePriceLine} /> |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";

const user = { id: "u-1", email: "member@example.com", app_metadata: {}, user_metadata: {} };
// Owner 11-14: the full form shows for a member who has agreed (Terms + 18+) and taps post, sell or message.
const profile = { user_id: "u-1", full_name: "", phone: null, date_of_birth: null, location: null, zip_code: null, bio: null, avatar_url: null, is_legacy_user: false, accepted_terms_at: "2026-11-01T00:00:00Z", age_attested_at: "2026-11-01T00:00:00Z" };

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user, profile, isLoading: false, refresh: async () => {} }),
}));
vi.mock("@/hooks/useSignOutAction", () => ({ useSignOutAction: () => ({ signingOut: false, signOut: () => {} }) }));
vi.mock("@/hooks/useDeleteAccount", () => ({ useDeleteAccount: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: null, unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "" }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/components/declutter/SellPorchDays", () => ({ SellPorchDays: () => null }));
vi.mock("@/components/declutter/SellPorchPlaces", () => ({ SellPorchPlaces: () => null, PLACE_CARD_EDGE: "" }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order", "limit", "maybeSingle", "single", "in"]) q[k] = () => q;
  q.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null });
  return {
    supabase: {
      rpc: async () => ({ data: null, error: null }),
      from: () => q,
      auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user }, error: null }) },
      storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
});

afterEach(cleanup);

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/complete-profile?next=%2Fpost-job"]}>{node}</MemoryRouter></QueryClientProvider>);
}

describe("Q3-35", () => {
  it("FTU-1227 / FTU-0874: the guest's sign-up step says the listing is kept in THIS browser and to come back in it", async () => {
    const { SellGuestSignup } = await import("@/components/declutter/SellGuestSignup");
    wrap(<SellGuestSignup onCreate={async () => {}} />);
    const body = screen.getByText(/saved in this browser/);
    expect(body.textContent).toBe(enSellForm["sf.gu.body2"]);
    expect(body.textContent).toMatch(/come back here in this same browser/);
    expect(screen.queryByText(/saved on this device/)).toBeNull();
    expect(screen.queryByText(/bring you right back/)).toBeNull();
    expect(esSellForm["sf.gu.body2"]).toMatch(/en este mismo navegador/);
    for (const v of [enSellForm["sf.gu.body2"], esSellForm["sf.gu.body2"]]) expect(v).not.toMatch(/—/);
  });

  it("FTU-1299: the give-away note says neighbors ask and the giver picks (no claiming), and porch is the only way a free listing offers", async () => {
    // Fixed by b162a8c1 (DEC-393): the note no longer says the first claimer takes it.
    expect(enSellForm["sf.freeNote"]).toMatch(/You pick who gets it/);
    expect(enSellForm["sf.freeNote"]).not.toMatch(/claim/i);
    // "from your porch" is the truth: a free listing is porch pickup, ticked and fixed (bunch.ts sets ["porch"] too).
    const { SellHandoverChoices } = await import("@/components/declutter/SellHandoverChoices");
    const { container } = wrap(<SellHandoverChoices ways={["porch"]} setWays={() => {}} free sellerDeliveryOpen pickupDays={[]} />);
    const tiles = [...container.querySelectorAll("[data-handover-tile]")].map((e) => e.getAttribute("data-handover-tile"));
    expect(tiles).toEqual(["porch"]);
  });

  it("FTU-0114: the form asked before a post says why the name is asked, and the optional fields wait behind Add more", async () => {
    const { default: CompleteProfile } = await import("@/pages/auth/CompleteProfile");
    wrap(<CompleteProfile />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Add your name");
    expect(screen.getByText(enScreens["profileGate.introName"])).toBeInTheDocument();
    expect(screen.queryByText(/before you can use Helpr/)).toBeNull();
    expect(screen.queryByText("Almost there.")).toBeNull();
    // Opens with photo + name + Finish: City, ZIP and About are one tap away.
    expect(screen.queryByLabelText(/^City/)).toBeNull();
    expect(screen.queryByLabelText(/^About/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add more (optional)" }));
    expect(screen.getByLabelText(/^City/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^ZIP/)).toBeInTheDocument();
    expect(es["profileGate.titleName"]).toBe("Agregue su nombre");
    expect(es["profileGate.introName"]).toMatch(/Los vecinos ven su nombre/);
    expect(es["profileGate.addMore"]).toBe("Agregar más (opcional)");
    expect(es["profileGate.introRest"]).toBeTruthy();
    expect(enScreens["profileGate.introRest"]).not.toMatch(/before you can use/);
  });
  it("FTU-0032 / FTU-1563: the app's guest first screen says what Louisiana Helpr is and has a way to post and to sell", async () => {
    // Fixed by the first-launch work of 12-03 (GuestIntro, + Post a job, + Sell): no welcome card, per the design
    // spec's "No welcome card, modal or 'What brings you here?' screen" (11-24 freeze).
    const code = (f: string) => blankComments(readFileSync(f, "utf8"));
    const guest = code("src/pages/home/DashboardGuest.tsx");
    // App look (native /browse): the intro lines scroll with the list; owner 12-12: + Post a job is the round floating "+".
    expect(guest).toContain('<GuestIntro at="jobs" hidePriceLine={hidePriceLine} />');
    expect(guest).toContain('<SectionCreateFab section="jobs" text={wordInLang("pub.guest.postShort", "Post")} round />');
    // The Declutter tab (one tap away on the same switch): its round "+" is Sell (owner 12-12).
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('<SectionCreateFab section="declutter" text={t("decl.hv.sell")} round />');
    const { GuestIntroLines } = await import("@/components/sections/GuestIntroLines");
    const { container } = render(<GuestIntroLines at="jobs" />);
    expect(container.textContent).toContain("Louisiana's local marketplace.");
    const decl = render(<GuestIntroLines at="declutter" />);
    expect(decl.container.textContent).toBe("Louisiana's local marketplace."); // owner 12-12: one line, no second
  });
});
