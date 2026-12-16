/**
 * Custom orders (20261106202917): the buyer's "Ask for a custom order" card on a shop's page. Shown only while the
 * shop takes custom orders; sends the trimmed description through shops_send_custom_request; a refusal reads in the
 * shop's plain words (rpcErrorCopy), never the code.
 *
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx |   if (!mode.data \|\| mode.data === "off") return null; |   if (!mode.data) return null;
 * @mutate src/lib/shops/customRequests.ts |     p_shop_id: shopId, p_description: description.trim(), p_wanted_date: wantedDate \|\| null, |     p_shop_id: shopId, p_description: description, p_wanted_date: wantedDate \|\| null,
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | disabled={!trimmed \|\| send.isPending \|\| | disabled={send.isPending \|\|
 * SHO-337 / SHO-341 / SHO-342 (fix queue 12-15): the sent line, inline refusals, the out-of-range hint and the refetch.
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx |     onError: (err) => setRefusal(shopsErrorMessage(err)), |     onError: () => undefined,
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx |       void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] }); |       void 0;
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | {needByOut ? t("shb.sp.cr.needByRange") : t("shb.sp.cr.needByHint")} | {t("shb.sp.cr.needByHint")}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const db = vi.hoisted(() => ({ row: { custom_orders: "full_hold" } as Record<string, unknown> | null, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row, error: null }) }) }) }),
    rpc: db.rpc,
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
// The app's date picker is a popover; a plain input stands in so a test can type a date.
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import ShopCustomRequestSheet from "./ShopCustomRequestSheet";

let lastQc: QueryClient;
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastQc = qc;
  // S2-021: the confirmation links to My orders, so the sheet sits in a router.
  return render(<MemoryRouter><QueryClientProvider client={qc}><ShopCustomRequestSheet shopId="sh1" /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  db.row = { custom_orders: "full_hold" };
  db.rpc.mockReset();
  toast.error.mockClear();
});

describe("asking a shop for a custom order", () => {
  it("is not offered while the shop has custom orders off", async () => {
    db.row = { custom_orders: "off" };
    const { container } = show();
    await waitFor(() => expect(db.row).not.toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });

  it("sends the trimmed description to this shop, then says what happens next", async () => {
    db.rpc.mockResolvedValue({ data: "req-1", error: null });
    show();
    const box = await screen.findByLabelText("What you'd like");
    const send = screen.getByRole("button", { name: "Send to the shop" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "  A blue birthday cake for 12  " } });
    fireEvent.click(send);
    await screen.findByText((_, el) => el?.tagName === "P" && el.textContent === "Sent. You'll get a notice when the shop answers. Its price shows in My orders, where you can order it.");
    expect(db.rpc.mock.calls).toEqual([["shops_send_custom_request", { p_shop_id: "sh1", p_description: "A blue birthday cake for 12", p_wanted_date: null }]]);
  });

  it("a shop still on the hidden half-up-front choice is paid in full, and never promises a deposit (shops audit 11-08 #1)", async () => {
    db.row = { custom_orders: "deposit_50" };
    const { container } = show();
    expect(await screen.findByText(/Asking is free and nothing is charged/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/half/i);
  });

  it("a refusal reads in plain words, never the code", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "custom_orders_off", code: "55000" } });
    show();
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));
    // SHO-342: the refusal stays beside the text the buyer has to change, not in a passing toast.
    expect((await screen.findByRole("alert")).textContent).toBe("This shop isn't taking custom orders right now.");
    expect(screen.getByLabelText("What you'd like").getAttribute("aria-invalid")).toBe("true");
    expect(toast.error).not.toHaveBeenCalled();
    // Editing the text clears it.
    fireEvent.change(screen.getByLabelText("What you'd like"), { target: { value: "A pie" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("SHO-341: the intro says asking is free, the 7 days and that the buyer decides; the hint says the shop sees the date", async () => {
    show();
    expect(await screen.findByText("Tell the shop what you'd like made. Asking is free and nothing is charged. The shop answers within 7 days with a price, and then you choose whether to order it.")).toBeTruthy();
    expect(screen.getByLabelText("What you'd like").getAttribute("placeholder")).toBe("Size, colors, flavors, how many, and any names or words to add");
    expect(screen.getByText("The shop sees this date. If it hasn't answered by then, the request ends.")).toBeTruthy();
  });

  it("SHO-337: a Need-by date out of range says why Send is greyed", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.change(screen.getByLabelText("Need it by (optional)"), { target: { value: "2020-01-01" } });
    expect(screen.getByText("Pick a date from tomorrow to 6 months out.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send to the shop" }) as HTMLButtonElement).disabled).toBe(true);
    // SHO-342: Clear date empties the optional date and Send comes back.
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
    expect((screen.getByRole("button", { name: "Send to the shop" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Pick a date from tomorrow to 6 months out.")).toBeNull();
  });

  it("SHO-337: a sent request refreshes the custom requests so My orders shows it", async () => {
    db.rpc.mockResolvedValue({ data: "req-1", error: null });
    show();
    const spy = vi.spyOn(lastQc, "invalidateQueries");
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));
    await screen.findByRole("link", { name: "My orders" });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["shops", "custom-requests"] });
  });
});
