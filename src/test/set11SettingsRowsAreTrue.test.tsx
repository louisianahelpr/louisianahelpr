/**
 * SET-11, SET-13, SET-19, SET-20, SET-22 (settings audit 12-27): small settings rows that said something untrue.
 *
 * Red before (origin/main 06372e872f): "No saved address yet." under a row showing an address; the search-engine switch
 * back at its old place; "Expires 1/25" on a dead card; English Report and Block words; "tú" beside "usted".
 *
 * @mutate src/components/profile/ShowInSearchSwitch.tsx |       void refresh();\n | \n
 * @mutate src/components/profile/SavedAddresses.tsx | rows.length === 0 && fromJob ? ( | false && fromJob ? (
 * @mutate src/components/profile/PaymentMethods.tsx | new Date(c.exp_year, c.exp_month, 1) | new Date(c.exp_year, c.exp_month - 1, 1)
 * @mutate src/pages/user/VisitorProfileActions.tsx | {t("msg.blockUser")} | Block user
 * @mutate src/lib/i18n/esJobsTools.ts | "No vuelva a correr buscando quien limpie" | "No corras más buscando a tu limpiador"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enAccount } from "@/lib/i18n/enAccount";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";

const refresh = vi.fn();
const inserts: unknown[] = [];
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, refresh }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/pages/post-job/useSavedJobAddress", () => ({
  useSavedJobAddress: () => ({ savedAddress: { streetAddress: "1 Oak St", city: "Lafayette", addrState: "LA", zipCode: "70501" }, otherSavedAddresses: [] }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
      update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: "u1" }], error: null }) }) }),
      insert: (row: unknown) => { inserts.push(row); return { select: async () => ({ data: [{ id: "a1" }], error: null }) }; },
    }),
  },
}));
const { ShowInSearchSwitch } = await import("@/components/profile/ShowInSearchSwitch");
const { SavedAddressRow } = await import("@/components/profile/SavedAddresses");
const { cardExpired } = await import("@/components/profile/PaymentMethods");

const wrap = (ui: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider></MemoryRouter>);
beforeEach(() => { refresh.mockClear(); inserts.length = 0; });

describe("SET-13", () => {
  it("a saved search-engine choice refreshes the kept profile", async () => {
    wrap(<ShowInSearchSwitch userId="u1" initial={false} />);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });
});

describe("SET-11", () => {
  it("the last job's address is named as that, is in the list, and can be kept", async () => {
    wrap(<SavedAddressRow />);
    expect(screen.getByText("From your last job")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Saved address/ }));
    const keep = await screen.findByRole("button", { name: "Keep it" });
    expect(document.querySelector("[data-address-from-job]")?.textContent).toContain("1 Oak St");
    expect(screen.queryByText(enAccount["acct.addr.none"])).toBeNull();
    fireEvent.click(keep);
    await waitFor(() => expect(inserts).toEqual([{ user_id: "u1", street: "1 Oak St", city: "Lafayette", zip: "70501" }]));
  });
});

describe("SET-20", () => {
  it("a card is good through its last month, and expired after it", () => {
    const card = { exp_month: 1, exp_year: 2025 };
    expect(cardExpired(card, new Date(2025, 0, 31, 23))).toBe(false);
    expect(cardExpired(card, new Date(2025, 1, 1))).toBe(true);
    expect(cardExpired({ exp_month: null, exp_year: null })).toBe(false);
  });
});

describe("SET-19", () => {
  it("Help says where to change a name or phone number", () => {
    const qs = FAQ_SECTIONS.flatMap((s) => s.items);
    expect(qs.find((i) => i.q === "How do I change my name or phone number?")?.a).toMatch(/Settings › Edit profile/);
  });
});

describe("SET-22: the app speaks to a Spanish reader as usted", () => {
  it("no Spanish word list says tú", () => {
    const files = readdirSync("src/lib/i18n").filter((f) => /^es\w*\.ts$/.test(f) && !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(50);
    const TU = /(?<![\wáéíóúñ])(?:tú|tus?|contigo|tienes|puedes|quieres|necesitas|eres|estás|inténtalo|te (?:avisa|escribe|encuentr|llega|queda|paga))(?![\wáéíóúñ])/i;
    const bad = files.flatMap((f) => blankComments(readFileSync(`src/lib/i18n/${f}`, "utf8")).split("\n").filter((l) => TU.test(l.replace(/^\s*"[^"]+":/, ""))).map((l) => `${f}: ${l.trim().slice(0, 120)}`));
    expect(bad).toEqual([]);
  });
  it("Report and Block on a profile come from the word list, and the instructions name the same words", () => {
    const src = blankComments(readFileSync("src/pages/user/VisitorProfileActions.tsx", "utf8"));
    expect(src).toContain('{t("msg.reportUser")}');
    expect(src).toContain('{t("msg.blockUser")}');
    for (const f of ["esAccount", "esPublic"]) {
      const words = readFileSync(`src/lib/i18n/${f}.ts`, "utf8");
      expect(words).not.toContain("«Block user»");
      expect(words).toContain("«Bloquear al usuario»");
    }
  });
});
