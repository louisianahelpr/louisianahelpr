/**
 * Fix queue 1203, packet Q3-25 (money: gift cards and tips), UI half. Edge half: q3-25.edge.test.ts. The new column
 * (gift_cards.recipient_label) is proved in PGlite: src/test/pglite/giftCardRecipientLabel.pglite.mjs; the sender's
 * masked list (get_my_sent_gift_cards, no donor RLS branch) in src/test/pglite/giftCardSenderListMasksEmail.pglite.mjs.
 *
 * Red before (origin/train/ftux-1203 53907940df):
 *   V-345      an unpaid checkout (status 'expired', payment 'abandoned') read "Expired" under "Never expires", and the
 *              recipient's list showed it too.
 *   FTU-0663   the sender's list said "to <the recipient's private email>" for a member picked by name or a claimed gift.
 *   V-297/298  the bad tip link page had no button, said "Tip" and showed a gift icon.
 *   V-347/349  the note's example looked typed; a grey Continue said nothing about why.
 *
 * @mutate src/pages/profile/giftCards/unpaidCheckout.ts | return row.status === "expired" && | return false &&
 * @mutate src/pages/profile/giftCards/CreditCard.tsx |   const sentTo = credit.recipient_label |   const sentTo = credit.recipient_email ?? credit.recipient_label
 * @mutate src/pages/profile/giftCards/giftCardQueries.ts |   const res = await supabase.rpc("get_my_sent_gift_cards"); |   const res = { error: { code: "PGRST202", message: "", hint: null }, data: null };
 * @mutate src/pages/profile/giftCards/giftCardQueries.ts |       .select(SENT_FALLBACK_COLUMNS) |       .select("*")
 * @mutate src/pages/profile/giftCards/giftCardQueries.ts | ) as GiftCardRow[]).filter((r) => !isUnpaidCheckout(r) && !isAwaitingPayment(r)); | ) as GiftCardRow[]);
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";

const db = vi.hoisted(() => ({
  giftRows: [] as unknown[],
  people: [] as Array<{ user_id: string; full_name: string }>,
  fromTables: [] as string[],
  selects: [] as string[],
  rpcs: [] as string[],
  sentRpcMissing: false,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      db.fromTables.push(table);
      const chain = {
        select: (cols: string) => {
          db.selects.push(cols);
          return chain;
        },
        eq: () => chain,
        or: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        order: () => Promise.resolve({ data: db.giftRows, error: null }),
      };
      return chain;
    },
    rpc: (fn: string, args?: { user_ids: string[] }) => {
      db.rpcs.push(fn);
      if (fn === "get_my_sent_gift_cards") {
        return Promise.resolve(
          db.sentRpcMissing
            ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.get_my_sent_gift_cards", hint: null } }
            : { data: db.giftRows, error: null },
        );
      }
      return Promise.resolve({ data: db.people.filter((p) => (args?.user_ids ?? []).includes(p.user_id)), error: null });
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => null, useJobTakeHomeFeeDollars: () => null }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <div><h1>{title}</h1>{children}</div>,
}));

import { CreditCard } from "@/pages/profile/giftCards/CreditCard";
import { fetchReceivedGiftCards, fetchSentGiftCards } from "@/pages/profile/giftCards/giftCardQueries";
import type { GiftCardRow } from "@/pages/profile/giftCards/types";
import TipMoment from "@/pages/tips/TipMoment";

const read = (p: string) => readFileSync(p, "utf8");
const row = (over: Partial<GiftCardRow>): GiftCardRow => ({
  id: "gc-1", donor_id: "me", recipient_id: null, recipient_email: "jane.private@gmail.com", amount: 25, status: "sent",
  payment_status: "paid", message: null, category: null, parish: null, claim_token: "tok", job_id: null, expires_at: null,
  created_at: "2026-12-01T00:00:00Z", redeemed_at: null, ...over,
});

beforeEach(() => {
  db.giftRows = [];
  db.people = [];
  db.fromTables = [];
  db.selects = [];
  db.rpcs = [];
  db.sentRpcMissing = false;
});

describe("V-345: an unpaid checkout never reads Expired", () => {
  it("V-345: the sender sees Not paid and that nothing was charged, with the amount greyed", () => {
    render(<CreditCard credit={row({ status: "expired", payment_status: "abandoned" })} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("Not paid")).toBeTruthy();
    expect(screen.queryByText("Expired")).toBeNull();
    expect(screen.getByText("Checkout wasn't finished, so nothing was charged.")).toBeTruthy();
    expect((screen.getByText(/^\$25/) as HTMLElement).style.color).toBe("hsl(var(--muted-foreground))");
  });

  it("V-345: an old row still reading pending is the same unpaid checkout", () => {
    render(<CreditCard credit={row({ status: "expired", payment_status: "pending" })} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("Not paid")).toBeTruthy();
  });

  it("V-345: the recipient's list leaves out a gift nobody paid for, and keeps a real one", async () => {
    db.giftRows = [
      row({ id: "dead", status: "expired", payment_status: "abandoned", recipient_id: "u1" }),
      row({ id: "waiting", payment_status: "pending", recipient_id: "u1" }), // PRO-08 (12-27): not paid yet, so not a gift yet
      row({ id: "live", recipient_id: "u1" }),
    ];
    const rows = await fetchReceivedGiftCards("u1", "jane.private@gmail.com");
    expect(rows.map((r) => r.id)).toEqual(["live"]);
  });
});

describe("FTU-0663: the sender's list never shows a picked member's email", () => {
  it("FTU-0663: picked by name: to First L., never the email", () => {
    render(<CreditCard credit={row({ recipient_label: "Jane D." })} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("to Jane D.")).toBeTruthy();
    expect(screen.queryByText(/jane\.private@gmail\.com/)).toBeNull();
  });

  it("FTU-0663: a claimed gift is named through get_safe_profiles, never by its email", async () => {
    db.giftRows = [row({ recipient_id: "r1" })];
    db.people = [{ user_id: "r1", full_name: "Jane Doe" }];
    const [sent] = await fetchSentGiftCards("me");
    render(<CreditCard credit={sent} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("to Jane D.")).toBeTruthy();
    expect(screen.queryByText(/jane\.private@gmail\.com/)).toBeNull();
  });

  it("FTU-0663: a claimed gift whose name can't be read says your recipient, not the email", () => {
    render(<CreditCard credit={row({ recipient_id: "r1" })} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("to your recipient")).toBeTruthy();
  });

  it("FTU-0663 / FTU-1341: the sender's list comes from get_my_sent_gift_cards, never a direct gift_cards read", async () => {
    db.giftRows = [row({ recipient_email: null, recipient_label: "Jane D." })];
    const rows = await fetchSentGiftCards("me");
    expect(db.rpcs).toContain("get_my_sent_gift_cards");
    expect(db.fromTables).not.toContain("gift_cards");
    expect(rows[0].recipient_label).toBe("Jane D.");
  });

  it("FTU-0663 / FTU-1341: before the RPC is live, the fallback read never asks for the email or the claim token", async () => {
    db.sentRpcMissing = true;
    db.giftRows = [row({ recipient_email: null, claim_token: null })];
    const rows = await fetchSentGiftCards("me");
    expect(rows).toHaveLength(1);
    expect(db.fromTables).toEqual(["gift_cards"]);
    expect(db.selects).toHaveLength(1);
    expect(db.selects[0]).not.toMatch(/\*|recipient_email|claim_token/);
  });

  it("FTU-0663: control: an email the sender typed themselves still shows", () => {
    render(<CreditCard credit={row({})} perspective="sent" currentUserId="me" />);
    expect(screen.getByText("to jane.private@gmail.com")).toBeTruthy();
  });
});

describe("V-297 / V-298: the bad tip link page", () => {
  function renderTip(id: string) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/tips/${id}`]}>
          <Routes><Route path="/tips/:tipId" element={<TipMoment />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("V-297: it is not a dead end: See my money and Go home", async () => {
    renderTip("not-a-tip");
    const money = await screen.findByRole("link", { name: "See my money" });
    expect(money.getAttribute("href")).toBe("/profile?tab=earnings");
    expect(screen.getByRole("link", { name: "Go home" }).getAttribute("href")).toBe("/home");
  });

  it("V-298: it says a thank-you tip payment, and shows money, not a present", async () => {
    renderTip("not-a-tip");
    expect(await screen.findByText("We can't find this tip payment")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Thank-you tip");
    const src = read("src/pages/tips/TipMoment.tsx");
    expect(src).toContain("HandCoins");
    expect(src).not.toMatch(/\bGift\b/);
  });
});

describe("V-347 / V-349: the send form says what it means", () => {
  it("V-347 V-349: the note example reads as an example; a grey Continue says what it waits for (en + es)", () => {
    const page = read("src/pages/profile/GiftCard.tsx");
    expect(page).toContain('wordInLang("gc.noteExample", `e.g. ${text}`, { text })');
    // Italic says "example"; the full muted ink keeps the placeholder at 4.5:1 (lowAlphaForegroundContrast: /70 was 3.27:1).
    expect(read("src/pages/profile/giftCards/GiftNoteField.tsx")).toContain('placeholder:italic placeholder:text-muted-foreground"');
    expect(page).toContain("!canDonate && !amountTooSmall && !amountTooLarge && (");
    for (const s of ["Choose who it's for and an amount to continue.", "Choose who it's for to continue.", "Pick an amount to continue."]) {
      expect(page).toContain(s);
    }
    const en = read("src/lib/i18n/enAccount.ts");
    const es = read("src/lib/i18n/esAccount.ts");
    for (const k of ["gc.noteExample", "gc.needWhoAndAmount", "gc.needWho", "gc.needAmount", "gc.pill.unpaid", "gc.unpaidNote"]) {
      expect(en).toContain(`"${k}":`);
      expect(es).toContain(`"${k}":`);
    }
    for (const k of ["mny.tip.title", "mny.tip.notFound", "mny.tip.seeMoney"]) {
      expect(read("src/lib/i18n/enMoneyPages.ts")).toContain(`"${k}":`);
      expect(read("src/lib/i18n/esMoneyPages.ts")).toContain(`"${k}":`);
    }
  });
});

describe("FTU-1349: gift card copy names Declutter too (confirmed fixed on the train by 208a1c1223)", () => {
  it("FTU-1349: the intro and the card say job or Declutter, and a spendable gift offers Shop Declutter", () => {
    const en = read("src/lib/i18n/enAccount.ts");
    expect(en).toMatch(/"gc\.intro": "[^"]*Declutter/);
    expect(en).toMatch(/"gc\.goodToward": "[^"]*Declutter/);
    render(<CreditCard credit={row({ recipient_id: "u1" })} currentUserId="u1" onRedeem={() => {}} onShop={() => {}} />);
    expect(screen.getByRole("button", { name: "Shop Declutter" })).toBeTruthy();
  });
});
