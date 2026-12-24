/**
 * Declutter first-time-user findings, lane M12 (12-11): referral, account lifecycle and sign-up.
 *   FTUD-194 the Referrals page lists each friend's status and a dated history (removed credit included).
 *   FTUD-196 Delete account's "Take a break" offers Away mode to a member with live listings.
 *   FTUD-197 the Block sheet says what a block does to Declutter listings and buying.
 *   FTUD-198 Help's "Can I delete my account?" names the real place (below Log out) and covers Declutter and Shops.
 *   FTUD-199 come-back emails follow the member's language, open /declutter and say "No fee to sell"; welcome too.
 * FTUD-193 / FTUD-195 are database rules: src/test/pglite/referralRemovedWordsAndFriends.pglite.mjs.
 *
 * @mutate src/components/profile/DeleteAccountDialog.tsx |       {selling && ( |       {false && (
 * @mutate src/components/ReferralSection.tsx |       <ReferralFriends userId={userId} credits={credits} /> |
 * @mutate src/components/referral/ReferralFriends.tsx |   waiting_them: "refFriends.waitingThem", |   waiting_them: "refFriends.joined",
 * @mutate src/components/BlockUserDialog.tsx |                 <li data-block-listings="">{t("msg.blk.li5")}</li> |
 * @mutate supabase/functions/_shared/comeBackEmail.ts | export const COME_BACK_PATH = "/declutter"; | export const COME_BACK_PATH = "/home";
 * @mutate supabase/functions/come-back-emails/index.ts | lang: comeBackLang(langOf.get(m.user_id)) }), | }),
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

const state = vi.hoisted(() => ({ liveCount: 0, friends: [] as unknown[], removals: [] as unknown[] }));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const done = () =>
      table === "declutter_items"
        ? Promise.resolve({ count: state.liveCount, error: null })
        : Promise.resolve({ data: state.removals, error: null });
    const c: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order"]) c[k] = () => c;
    c.limit = done;
    c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => done().then(res, rej);
    return c;
  };
  return {
    supabase: {
      auth: {},
      functions: { invoke: vi.fn() },
      from: (t: string) => chain(t),
      rpc: () => Promise.resolve({ data: state.friends, error: null }),
    },
  };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1", email: "m@example.com", identities: [{ provider: "email" }] } }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { DeleteAccountDialog } from "@/components/profile/DeleteAccountDialog";
import { ReferralFriends } from "@/components/referral/ReferralFriends";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { COME_BACK_COPY, COME_BACK_PATH, comeBackCopy, comeBackGreeting, comeBackLang } from "../../supabase/functions/_shared/comeBackEmail";
import { WELCOME_COPY } from "../../supabase/functions/_shared/welcomeEmail";

beforeAll(() => {
  Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture ?? (() => false);
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

const src = (p: string) => blankComments(readFileSync(p, "utf8"));

function deleteDialogAtSettings() {
  render(
    <MemoryRouter initialEntries={["/profile?tab=settings"]}>
      <Routes>
        <Route path="*" element={<DeleteAccountDialog open onOpenChange={() => {}} deleteStep={1} setDeleteStep={() => {}} deleteConfirmText="" setDeleteConfirmText={() => {}} deletingAccount={false} onDelete={() => {}} accountDeleted={false} onAcknowledgeDeleted={() => {}} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("FTUD-196: Take a break offers Away mode to a seller", () => {
  it("with live listings, links to the Selling tab's Away mode", async () => {
    state.liveCount = 2;
    deleteDialogAtSettings();
    const link = await screen.findByRole("link", { name: "Turn on Away mode to pause them" });
    expect(link.getAttribute("href")).toBe("/declutter?tab=selling");
    expect(screen.getByText(/Selling on Declutter\?/)).toBeInTheDocument();
  });

  it("with nothing for sale, only the notifications line shows", async () => {
    state.liveCount = 0;
    deleteDialogAtSettings();
    await screen.findByRole("link", { name: "Turn off notifications instead" });
    expect(screen.queryByRole("link", { name: "Turn on Away mode to pause them" })).toBeNull();
  });
});

describe("FTUD-194: each friend's status and a dated history", () => {
  it("lists friends with their status and shows a removed credit in the history", async () => {
    state.friends = [
      { friend_first_name: "Fran", joined_at: "2026-12-01T00:00:00Z", status: "removed", status_at: "2026-12-05T00:00:00Z" },
      { friend_first_name: "Pat", joined_at: "2026-12-02T00:00:00Z", status: "waiting_them", status_at: "2026-12-02T00:00:00Z" },
    ];
    state.removals = [{ amount: 5, removed_at: "2026-12-05T00:00:00Z" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ReferralFriends userId="u1" credits={[{ amount: 5, created_at: "2026-12-03T00:00:00Z", redeemed: true }]} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Waiting on them")).toBeInTheDocument();
    expect(screen.getByText("Removed (a refund)")).toBeInTheDocument();
    expect(await screen.findByText("$5 removed after a refund")).toBeInTheDocument();
    expect(screen.getByText("Earned $5, cashed out")).toBeInTheDocument();
  });

  it("the Referrals page mounts it", () => {
    expect(src("src/components/ReferralSection.tsx")).toMatch(/<ReferralFriends userId=\{userId\} credits=\{credits\} \/>/);
  });
});

describe("FTUD-197: the Block sheet covers Declutter listings and buying", () => {
  it("has the line in English and Spanish, and the sheet shows it", () => {
    expect(enMessages["msg.blk.li5"]).toMatch(/listings/);
    expect(esMessages["msg.blk.li5"]).toMatch(/anuncios/);
    expect(src("src/components/BlockUserDialog.tsx")).toContain('{t("msg.blk.li5")}');
  });
});

describe("FTUD-198: Help's delete-account answer", () => {
  const en = FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === "Can I delete my account?")!.a;
  const es = FAQ_SECTIONS_ES.flatMap((s) => s.items).find((i) => i.q === "¿Puedo eliminar mi cuenta?")!.a;
  it("names the real place and covers Declutter and Shops", () => {
    expect(FAQ_SECTIONS.flatMap((s) => s.items).length).toBeGreaterThan(45);
    expect(FAQ_SECTIONS_ES.flatMap((s) => s.items).length).toBeGreaterThan(45);
    expect(en).toContain("below Log out");
    expect(en).not.toContain("under Your account");
    expect(en).toMatch(/Declutter sale or purchase/);
    expect(en).toMatch(/Shops order/);
    expect(es).toContain("debajo de Cerrar sesión");
    expect(es).toMatch(/Declutter/);
  });
});

describe("FTUD-199: come-back and welcome emails", () => {
  it("come-back follows the member's language, opens Declutter and says there is no fee to sell", () => {
    expect(COME_BACK_PATH).toBe("/declutter");
    expect(comeBackLang("es")).toBe("es");
    expect(comeBackLang(null)).toBe("en");
    expect(comeBackCopy(1, "es").subject).toMatch(/empezar/);
    expect(comeBackGreeting("Ana Ruiz", "es")).toBe("Hola Ana,");
    expect(COME_BACK_COPY[1].bullets.map((b) => b.join(" ")).join(" ")).toContain("No fee to sell");
    expect(comeBackCopy(1, "es").bullets.map((b) => b.join(" ")).join(" ")).toContain("Vender no tiene costo");
    for (const step of [1, 2] as const) for (const lang of ["en", "es"] as const) {
      for (const w of [comeBackCopy(step, lang).subject, ...comeBackCopy(step, lang).intro]) expect(w).not.toContain("—");
    }
    const sender = src("supabase/functions/come-back-emails/index.ts");
    expect(sender).toContain("lang: comeBackLang(langOf.get(m.user_id))");
    expect(sender).toContain("`${getAppUrl()}${COME_BACK_PATH}`");
  });

  it("welcome emails say Declutter has no fee to sell, in both languages", () => {
    expect(WELCOME_COPY.en[1].intro.join(" ")).toMatch(/no fee/);
    expect(WELCOME_COPY.es[1].intro.join(" ")).toMatch(/no tiene costo/);
    expect(WELCOME_COPY.en[3].intro.join(" ")).toMatch(/No fee to sell/);
  });
});
