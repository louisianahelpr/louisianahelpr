/**
 * Fix queue 12-03, packet Q1-24 (Shops digital downloads), rendered, not read from the source:
 *
 *   SHO-352  Download (buyer) and Open (seller) called window.open after the shop-digital round trip, which iPhone
 *            Safari and the app's WKWebView block silently. Both now go through openDigitalDownload
 *            (src/lib/shops/digitalFiles.ts): openExternalUrl, the same tab on the web (the link is an attachment) and
 *            the in-app browser sheet in the app; a sheet that fails to open says so.
 *   SHO-354  "Report a problem" stayed on the card after a report (it refreshed a query key nobody uses), and every
 *            tap re-alerted the shop and every admin. The card now reads the handover row and swaps the link for
 *            "You reported a problem on {date}", the shop sees the same, and the server refuses a second report
 *            (already_reported) before any notice: src/test/pglite/shopsDigitalReportOnce.pglite.mjs (ALL PASS;
 *            6 FAIL with NEW_MIGRATION=skip; 5 FAIL with MUTANT=noCheck).
 *
 * @mutate src/lib/shops/digitalFiles.ts |     await openExternalUrl(url); |     window.open(url, "_blank", "noopener");
 * @mutate src/components/shops/ShopDigitalOrder.tsx |       {order.status === "accepted" && hoursLeft > 0 && !reporting && !reportedAt && !withdrawn && !handover.isLoading && ( |       {order.status === "accepted" && hoursLeft > 0 && !reporting && (
 * @mutate src/components/shops/ShopDigitalOrder.tsx |     void qc.invalidateQueries({ queryKey: ["shops", side === "shop" ? "shop-orders" : "my-orders"] }); |     void qc.invalidateQueries({ queryKey: ["shops", "orders"] });
 * @mutate src/components/shops/ShopDigitalOrder.tsx |       {reported && order.seller_id && <ShopProblemSide | {false && order.seller_id && <ShopProblemSide
 *
 * SHO-255 review (Q1-25): once reported, each side reads ONE notice, the shared problem card (ShopProblemSides.tsx):
 * the buyer's "You reported a problem" with "Take back my report", the shop's "The buyer reported a problem" with
 * "Tell us your side". It replaced the sho.dl.reportedBuyer / reportedShop lines (both keys stay, append-only).
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql | IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN\n    RAISE EXCEPTION 'already_reported' USING ERRCODE = '55000', | IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN\n    RAISE NOTICE 'already_reported' USING ERRCODE = '55000',
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const ext = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/openExternalUrl", () => ext);
const files = vi.hoisted(() => ({ fetchOrderDigitalFiles: vi.fn(), digitalDownloadUrl: vi.fn(), reportDigitalProblem: vi.fn() }));
vi.mock("@/lib/shops/digitalFiles", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/digitalFiles")>()), ...files }));
const handover = vi.hoisted(() => ({ fetchHandovers: vi.fn() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));

import ShopDigitalOrder from "@/components/shops/ShopDigitalOrder";
import { openDigitalDownload } from "@/lib/shops/digitalFiles";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { esShopOrders } from "@/lib/i18n/esShopOrders";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { SHOPS_RPC_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import type { ShopOrder } from "@/lib/shops/orders";

const URL_SIGNED = "https://fncmgoasalhdgfwzhsqa.supabase.co/storage/v1/object/sign/shop-digital/u/book.pdf?token=t&download=book.pdf";
const REPORTED_AT = "2026-12-04T15:00:00Z";
const order = (over: Partial<ShopOrder> = {}) => ({
  id: "o1", buyer_id: "b1", seller_id: "s1", shop_id: "shop1", status: "accepted", items_cents: 1200, tax_cents: 0,
  setup_fee_cents: 0, setup_fee_state: null, captured_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  is_digital: true, shop_order_lines: [],
  ...over,
}) as unknown as ShopOrder;

function draw(side: "buyer" | "shop", o = order()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  // The shop's problem card links to Support, so it draws inside a router.
  render(<QueryClientProvider client={qc}><MemoryRouter><ShopDigitalOrder order={o} side={side} /></MemoryRouter></QueryClientProvider>);
  return spy;
}
const noProblem = () => new Map([["o1", { order_id: "o1", problem_at: null }]]);
const problem = () => new Map([["o1", { order_id: "o1", problem_at: REPORTED_AT }]]);

beforeEach(() => {
  vi.clearAllMocks();
  files.fetchOrderDigitalFiles.mockResolvedValue([{ file_id: "f1", file_name: "book.pdf", byte_size: 2048 }]);
  files.digitalDownloadUrl.mockResolvedValue(URL_SIGNED);
  ext.openExternalUrl.mockResolvedValue(undefined);
  handover.fetchHandovers.mockResolvedValue(noProblem());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SHO-352: Download and Open work on iPhone (no window.open after the round trip)", () => {
  it("SHO-352: the buyer's Download opens the fresh link through openExternalUrl, never window.open", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    draw("buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    await waitFor(() => expect(ext.openExternalUrl).toHaveBeenCalledWith(URL_SIGNED));
    expect(files.digitalDownloadUrl).toHaveBeenCalledWith("f1");
    expect(open).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("SHO-352: when the in-app sheet fails to open, the buyer is told in plain words", async () => {
    ext.openExternalUrl.mockRejectedValueOnce(new Error("Browser plugin not available"));
    draw("buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("We couldn't open the download. Try again."));
  });

  it("SHO-352: openDigitalDownload rethrows with the words, so the seller's Open says it too", async () => {
    ext.openExternalUrl.mockRejectedValueOnce(new Error("nope"));
    await expect(openDigitalDownload(URL_SIGNED)).rejects.toMatchObject({ message: "download_open_failed", userMessage: enShopOrders["sho.dl.openFailed"] });
  });

  it("SHO-352: neither the buyer's card nor the seller's file list calls window.open any more", () => {
    for (const f of ["src/components/shops/ShopDigitalOrder.tsx", "src/components/shops/ShopDigitalFiles.tsx"]) {
      const code = blankComments(readFileSync(f, "utf8"));
      expect(code, f).not.toMatch(/window\.open\(/);
      expect(code, f).toMatch(/openDigitalDownload\(await digitalDownloadUrl\(fileId\)\)/);
    }
  });
});

describe("SHO-354: a download's problem is reported once", () => {
  it("SHO-354: before a report, the buyer sees the report link", async () => {
    draw("buyer");
    expect(await screen.findByRole("button", { name: "Report a problem with the file" })).toBeTruthy();
    expect(screen.queryByTestId("shop-digital-reported")).toBeNull();
  });

  it("SHO-354: after a report, the link is gone and the buyer sees when they reported it", async () => {
    handover.fetchHandovers.mockResolvedValue(problem());
    draw("buyer");
    const line = await screen.findByTestId("shop-digital-reported");
    expect(line.textContent).toContain(enShopOrders["sho.withdraw.title"]);
    expect(line.textContent).toContain(enShopOrders["sho.withdraw.body"]);
    expect(screen.queryByRole("button", { name: "Report a problem with the file" })).toBeNull();
  });

  it("SHO-354: sending the report refreshes My orders and the handover row, and the card flips to reported", async () => {
    files.reportDigitalProblem.mockResolvedValue(undefined);
    const spy = draw("buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem with the file" }));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Pages 3 to 9 are blank." } });
    handover.fetchHandovers.mockResolvedValue(problem());
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(files.reportDigitalProblem).toHaveBeenCalledWith("o1", "broken", "Pages 3 to 9 are blank."));
    const keys = spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey?: unknown }).queryKey));
    expect(keys).toContain(JSON.stringify(["shops", "my-orders"]));
    expect(keys).toContain(JSON.stringify(["shops", "handover", "o1"]));
    expect(await screen.findByTestId("shop-digital-reported")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Report a problem with the file" })).toBeNull();
  });

  it("SHO-354: a report the server already has (already_reported) closes the form and refreshes the card", async () => {
    files.reportDigitalProblem.mockRejectedValue(Object.assign(new Error("already_reported"), { userMessage: SHOPS_ERROR_COPY.already_reported }));
    const spy = draw("buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem with the file" }));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Blank pages." } });
    handover.fetchHandovers.mockResolvedValue(problem());
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You already reported this. Louisiana Helpr is looking at it."));
    expect(spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey?: unknown }).queryKey))).toContain(JSON.stringify(["shops", "handover", "o1"]));
    expect(await screen.findByTestId("shop-digital-reported")).toBeTruthy();
    expect(screen.queryByTestId("shop-digital-report")).toBeNull();
  });

  it("SHO-354: the shop sees the buyer's report instead of the 72-hour promise", async () => {
    handover.fetchHandovers.mockResolvedValue(problem());
    draw("shop");
    expect((await screen.findByTestId("shop-handover-problem")).textContent).toContain(enShopOrders["sho.side.titleBuyer"]);
    expect(screen.getByTestId("shop-digital-order-shop").textContent).not.toMatch(/You're paid|72 hours after the sale/);
  });

  it("SHO-354: with no report the shop still reads the 72-hour line", async () => {
    draw("shop");
    await waitFor(() => expect(handover.fetchHandovers).toHaveBeenCalled());
    expect(screen.getByTestId("shop-digital-order-shop").textContent).toMatch(/^Digital download\. You're paid \$\d+\.\d\d on \w{3}, \w{3} \d{1,2} at \d{1,2}:\d\d [AP]M, unless the buyer reports a problem with the file\.$/);
  });

  it("SHO-354: the newest shops_report_digital_problem refuses a second report before any notice", () => {
    // The newest definition, wherever it lives (Q4-20 restated it in 20261208005306 for its admin link).
    const sql = blankSqlComments(effectiveDefs(resolve(__dirname, "../../../supabase/migrations")).get("shops_report_digital_problem")?.stmt ?? "");
    const at = sql.lastIndexOf("CREATE OR REPLACE FUNCTION public.shops_report_digital_problem(");
    expect(at).toBeGreaterThan(-1);
    const fn = sql.slice(at);
    const refuse = fn.indexOf("RAISE EXCEPTION 'already_reported'");
    expect(refuse).toBeGreaterThan(-1);
    expect(refuse).toBeLessThan(fn.indexOf("INSERT INTO public.shop_handovers"));
    expect(refuse).toBeLessThan(fn.indexOf("PERFORM public.declutter_notify"));
    expect(fn).toMatch(/h\.problem_at IS NOT NULL\) THEN\s+RAISE EXCEPTION 'already_reported'/);
    expect(SHOPS_RPC_ERROR_COPY.shops_report_digital_problem.already_reported).toBe(SHOPS_ERROR_COPY.already_reported);
  });
});

describe("SHO-352, SHO-354, SHO-355: the new words are in English and Spanish and read like a person", () => {
  const en: Record<string, string> = { ...enShopOrders, ...enShopsBrowse };
  const es: Record<string, string> = { ...esShopOrders, ...esShopsBrowse };
  const keys = ["sho.dl.openFailed", "sho.dl.reportedBuyer", "sho.dl.reportedShop", "shb.err.serviceNoDelivery", "shb.err.alreadyReported"];
  it("SHO-352, SHO-354, SHO-355: every new key has both languages, no em dash, no exclamation mark", () => {
    expect(Object.keys(en).length).toBeGreaterThan(1141);
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      for (const s of [en[k], es[k]]) expect(s, k).not.toMatch(/[—!]/);
    }
    expect(en["shb.err.serviceNoDelivery"]).toBe(SHOPS_ERROR_COPY.service_no_delivery);
    expect(en["shb.err.alreadyReported"]).toBe(SHOPS_ERROR_COPY.already_reported);
  });
});
