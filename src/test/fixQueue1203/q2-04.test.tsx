/**
 * Fix queue 1203, packet Q2-04 (Shops: section switch, entry points and Browse). One test per finding, named by its id.
 * The SQL behaviour runs verbatim in PGlite:
 *   SHO-257  src/test/pglite/fixQueueQ204Capture.pglite.mjs    ALL PASS; 9 FAILED with NEW_MIGRATION=skip
 *   SHO-226  src/test/pglite/fixQueueQ204Reminders.pglite.mjs  ALL PASS; 6 FAILED with NEW_MIGRATION=skip
 *
 * Red before (origin/train/ftux-1203 32e17a572c), each measured by running this file against that tree:
 *   SHO-257  shop_order_captured ran PERFORM shop_delivery_open_task with no guard (a NULL pickup point threw after capture).
 *   SHO-226  sweep_needs_you_reminders had no last call: holds at 2 AM / 11 PM lost rung 2, at 9:30 AM lost rung 1.
 *   SHO-006  a failed 'shops' switch read showed "Coming soon" (ShopsGate) or the public page (ShopPage), no Try again.
 *   SHO-478  a 409 refusal was a toast; step 2 showed nothing.
 *   SHO-008  a found shop answered "noindex, follow" even with Shops open to everyone; vercel.json noindexed /shops/*.
 *
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |     EXCEPTION WHEN OTHERS THEN\n      v_task_err := SQLERRM; |     EXCEPTION WHEN no_data_found THEN\n      v_task_err := SQLERRM;
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |     ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end THEN | ELSIF false THEN
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && failed && !checking) return <ShopsCheckFailed | if (false) return <ShopsCheckFailed
 * @mutate src/pages/shops/ShopPage.tsx |   if (failed && lastAnswer === null) return | if (false) return
 * @mutate src/hooks/useDeleteAccount.ts |       if (refused) setRefusal(refused); |       if (false) setRefusal(refused);
 * @mutate src/components/profile/DeleteAccountDialog.tsx |         {refusal && <DeleteAccountRefusal | {false && <DeleteAccountRefusal
 * @mutate api/share.ts |     noindexHeader: !indexable, |     noindexHeader: true,
 * @mutate api/share.ts |   const indexable = shopsOpen && (shop as { paused?: unknown }).paused !== true; |   const indexable = shopsOpen;
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && allowOpenOrders && uid && openOrder.data === true) { |   if (false) {
 * @mutate src/lib/deleteRefusal.ts |     case "shop_payout":\n | \n
 * @mutate src/lib/deleteRefusal.ts |       return { body: "deleteRefusal.declutter", action: { label: "deleteRefusal.openDeclutter", to: "/declutter" } }; |       return { body: "deleteRefusal.job", action: { label: "deleteRefusal.openMyJobs", to: "/jobs?tab=posted" } };
 * @mutate src/hooks/useDeleteAccount.ts |       void runCheck(); |       void 0;
 * @mutate src/hooks/useDeleteAccount.ts |       refusal: refusal ?? checkRefusal, |       refusal,
 * @mutate src/components/profile/DeleteAccountDialog.tsx |         primaryHidden={refusal !== null} |         primaryHidden={false}
 * @mutate src/components/profile/DeleteAccountDialog.tsx |         {refusal !== null && <DeleteAccountRefusal | {false && <DeleteAccountRefusal
 *
 * Review round (this commit): red on 969524fd2b, measured by running this file there: the payout code, the declutter
 * link, the step-1 check (FTU-0609), the paused shop's robots, and an open order on a failed switch read. The check's
 * server half: src/test/edge/fixQueueQ204DeleteCheck.test.ts.
 * @mutate src/components/shops/PublicShopView.tsx |     robots: indexable ? SHOP_PAGE_ROBOTS_OPEN : SHOP_PAGE_ROBOTS, |     robots: SHOP_PAGE_ROBOTS,
 *
 * Review round 2: red on 092373d645, measured by running this file there: a Helpr's job or series opened Posted, a
 * Declutter seller with money held opened Buying, and readDeleteRefusal dropped "poster" / "worker".
 * @mutate src/lib/deleteRefusal.ts |   return side === "worker" ? "/jobs?tab=working" : "/jobs?tab=posted"; |   return "/jobs?tab=posted";
 * @mutate src/lib/deleteRefusal.ts | to: r.side === "seller" ? "/declutter?tab=selling" : "/declutter?tab=buying" | to: "/declutter?tab=buying"
 * @mutate src/lib/deleteRefusal.ts | const SIDES: readonly DeleteRefusalSide[] = ["buyer", "seller", "poster", "worker"]; | const SIDES: readonly DeleteRefusalSide[] = ["buyer", "seller"];
 *
 * SHO-014 (12-07, Shops Browse in Español): red on origin/train/ftux-1203 1eb0863746's tree, measured by running this
 * file with the source files put back to that tree: categories, groups, hours, badges, rating words, Coming soon, the
 * title and the filter button all read English in Spanish.
 * @mutate src/components/shops/shopsUi.tsx |   return wordInLang(`shb.cat.${slug}`, english); |   return english;
 * @mutate src/components/shops/shopsUi.tsx | label: wordInLang(`shb.group.${c.group_slug}`, c.group_label), | label: c.group_label,
 * @mutate src/lib/shops/hours.ts |     return { open: true, label: wordInLang("shb.hours.openUntil", `Open now · until ${time}`, { time }) }; |     return { open: true, label: `Open now · until ${time}` };
 * @mutate src/lib/shops/hours.ts | : wordInLang(`shb.hours.on.${day}`, WEEKDAYS[day]); | : WEEKDAYS[day];
 * @mutate src/components/shops/shopsUi.tsx |                 {tr(label)}\n              </Button> |                 {label}\n              </Button>
 * @mutate src/components/shops/shopsUi.tsx | {tr("shb.rating.none")} | No reviews yet
 * @mutate src/components/shops/shopsUi.tsx |       body={tr("shb.soonBody")} |       body={SHOPS_OPENS_SOON_BODY}
 * @mutate src/components/shops/ShopProfile.tsx | {t(`shb.day.${i}` as MsgKey)} | {day}
 * @mutate src/components/sections/SectionSearchRow.tsx | : wordInLang("section.filters", "Filters")) | : "Filters")
 * @mutate src/components/sections/SectionGateFrame.tsx |   const title = section === "shops" ? t("nav.shops") : sectionLabel; |   const title = sectionLabel;
 * @mutate src/components/shops/ShopsHomeView.tsx | category={s.category_label ? shopCategoryWord(s.category, s.category_label) : categoryLabel(categories.data, s.category)} | category={s.category_label ?? categoryLabel(categories.data, s.category)}
 * @mutate src/pages/shops/ShopsPage.tsx | label={t("shb.loading")} | label="Loading Shops"
 * @mutate src/pages/shops/ShopPage.tsx | <ShopsCheckFailed title={tr("shb.pub.shop")} | <ShopsCheckFailed title="Shop"
 * @mutate src/components/shops/ShopPageLoading.tsx | <AppPage title={t("shb.pub.shop")} backTo="/"> | <AppPage title="Shop" backTo="/">
 * @mutate src/components/shops/ShopPageLoading.tsx | {t("shb.loadingMore")}</p> | Loading</p>
 */
import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { ensureOgShellSnapshot } from "@/test/helpers/ogShellSnapshot";
import { toast } from "sonner";

const rpc = vi.fn();
const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/declutter/bootPrefetch", () => ({ takeFirstScreenSwitches: async () => null }));
vi.mock("@/lib/profileBootTake", () => ({ takeProfileSwitches: async () => null, takeProfileSectionsOpen: async () => null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "9a0b9a0c-0000-4000-8000-000000000001" }, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children?: ReactNode }) => <div data-app-page="">{children}</div> }));
vi.mock("@/components/shops/ShopView", () => ({ default: () => <p>SHOP MEMBER VIEW</p> }));
vi.mock("@/components/shops/PublicShopView", () => ({ default: () => <p>SHOP PUBLIC VIEW</p> }));
const hasOpenOrder = vi.fn(async () => false);
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), fetchHasOpenShopOrder: () => hasOpenOrder() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const toastError = vi.mocked(toast.error);

const sql = (f: string) => blankSqlComments(readFileSync(f, "utf8"));
const code = (f: string) => blankComments(readFileSync(f, "utf8"));
const defs = effectiveDefs("supabase/migrations");
const def = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

function wrap(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={["/profile?tab=settings"]}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}
const client = () => new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
const FAIL = { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } };

beforeEach(() => {
  rpc.mockReset();
  invoke.mockReset();
  hasOpenOrder.mockReset();
  hasOpenOrder.mockResolvedValue(false);
  toastError.mockReset();
});

// ── SHO-257 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-257: Accept records the capture even when the Helpr task can't open", () => {
  it("SHO-257: shop_order_captured opens the task inside its own EXCEPTION block and falls back to a pickup", () => {
    const d = defs.get("shop_order_captured");
    expect(d?.file).toContain("20261221210904_shops_notices_name_and_open_the_order.sql"); // SHO-485, then SHO-488/489, restated it (words and links only)
    const f = def("shop_order_captured");
    const open = f.indexOf("PERFORM public.shop_delivery_open_task(o.id);");
    expect(open).toBeGreaterThan(0);
    // The capture is written BEFORE the task is tried, and the task sits in a nested block that catches every error.
    expect(f.indexOf("SET captured_at = now()")).toBeLessThan(open);
    const block = f.slice(f.lastIndexOf("BEGIN", open), f.indexOf("RETURN jsonb_build_object('result', 'captured', 'order_id', o.id);", open));
    expect(block).toMatch(/EXCEPTION WHEN OTHERS THEN\s+v_task_err := SQLERRM;/);
    expect(block).toContain("PERFORM public.shop_delivery_refund(o.id, 'no_helpr');");
    expect(block).toContain("SET helpr_unfilled_at = now()");
    expect(block).toContain("'Pick up your order at the shop'");
    expect(block).toContain("'The buyer will pick it up'");
    expect(block).toContain("PERFORM public.log_cron_defect('shop_order_captured'");
    // The fallback can fail too without undoing the capture.
    expect(block.match(/EXCEPTION WHEN OTHERS THEN/g)?.length).toBe(2);
  });
});

// ── SHO-226 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-226: quiet hours no longer eat a shop's order reminders", () => {
  it("SHO-226: the sweep sends a shop order's overnight rung in the last half hour before quiet hours", () => {
    expect(defs.get("sweep_needs_you_reminders")?.file).toContain("20261221210904_shops_notices_name_and_open_the_order.sql"); // restated by Q4-46 (DEC-242 / DEC-461), then SHO-492 (the shop reminder's ref), then SHO-488/489 (names and opens the order); these lines verbatim
    const f = def("sweep_needs_you_reminders");
    expect(f).toContain("v_last_call boolean := (p_now AT TIME ZONE 'America/Chicago')::time >= time '20:20';");
    expect(f).toContain("v_night_end timestamptz := (((p_now AT TIME ZONE 'America/Chicago')::date + 1) + time '08:00') AT TIME ZONE 'America/Chicago';");
    expect(f).toContain("OR (v_last_call AND so.accept_by <= v_night_end + interval '2 hours'))");
    expect(f).toMatch(/ELSIF r\.step = 'shop_order' AND v_last_call AND r\.deadline <= v_night_end THEN\s+v_rung := 2;/);
    // Quiet hours still send nothing, and the sweep's caps are unchanged.
    expect(f).toMatch(/IF public\.needs_you_reminder_quiet\(p_now\) THEN\s+RETURN 0;/);
    expect(f).toContain("AND s.sent_at >= v_day_start) >= 2;");
    // Declutter's offer and refund branches keep their 12-hour window.
    expect(f).toContain("o.respond_by > p_now AND o.respond_by <= p_now + interval '12 hours'");
    const grants = sql(`supabase/migrations/${defs.get("sweep_needs_you_reminders")?.file}`); // the newest definition's own grants
    expect(grants).toContain("REVOKE ALL ON FUNCTION public.sweep_needs_you_reminders(timestamptz) FROM PUBLIC, anon, authenticated;");
  });
});

// ── SHO-006 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-006: a failed switch read offers Try again, never 'Coming soon'", () => {
  it("SHO-006: ShopsGate: the read rejects twice, the screen says we couldn't check with Try again, and Try again opens Shops", async () => {
    const { ShopsGate } = await import("@/components/shops/shopsUi");
    rpc.mockResolvedValueOnce(FAIL).mockResolvedValueOnce(FAIL).mockResolvedValue({ data: { shops: true }, error: null });
    render(<ShopsGate title="Shops"><p>SHOPS HOME</p></ShopsGate>, { wrapper: wrap(client()) });
    expect(await screen.findByText("We couldn't check Shops right now")).toBeTruthy();
    expect(screen.queryByText("Coming soon")).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("SHOPS HOME")).toBeTruthy();
  });

  it("SHO-006 (review): a member with an open order keeps it on a failed switch read, under the paused notice", async () => {
    const { ShopsGate } = await import("@/components/shops/shopsUi");
    rpc.mockResolvedValue(FAIL);
    hasOpenOrder.mockResolvedValue(true);
    render(<ShopsGate title="Shops" allowOpenOrders><p>MY ORDERS</p></ShopsGate>, { wrapper: wrap(client()) });
    expect(await screen.findByText("MY ORDERS")).toBeTruthy();
    expect(screen.queryByText("We couldn't check Shops right now")).toBeNull();
    // No open order: the failed read is still "couldn't check", with Try again.
    hasOpenOrder.mockResolvedValue(false);
    const second = client();
    render(<ShopsGate title="Shops" allowOpenOrders><p>NOT SHOWN</p></ShopsGate>, { wrapper: wrap(second) });
    expect(await screen.findByText("We couldn't check Shops right now")).toBeTruthy();
    expect(screen.queryByText("NOT SHOWN")).toBeNull();
  });

  it("SHO-006: ShopsGate still says Coming soon when the server answered off", async () => {
    const { ShopsGate } = await import("@/components/shops/shopsUi");
    rpc.mockResolvedValue({ data: { shops: false }, error: null });
    render(<ShopsGate title="Shops"><p>SHOPS HOME</p></ShopsGate>, { wrapper: wrap(client()) });
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("We couldn't check Shops right now")).toBeNull();
  });

  it("SHO-006: /shops/:id: a member whose read failed gets Try again, not the public page's 'opens soon'", async () => {
    const { default: ShopPage } = await import("@/pages/shops/ShopPage");
    rpc.mockResolvedValueOnce(FAIL).mockResolvedValueOnce(FAIL).mockResolvedValue({ data: { shops: true }, error: null });
    render(<ShopPage />, { wrapper: wrap(client()) });
    expect(await screen.findByText("We couldn't check Shops right now")).toBeTruthy();
    expect(screen.queryByText("SHOP PUBLIC VIEW")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("SHOP MEMBER VIEW")).toBeTruthy();
  });

  it("SHO-006: both words exist in English and Spanish", async () => {
    const { enShopsBrowse } = await import("@/lib/i18n/enShopsBrowse");
    const { esShopsBrowse } = await import("@/lib/i18n/esShopsBrowse");
    for (const k of ["shb.gate.failedTitle", "shb.gate.failedBody"] as const) {
      expect(enShopsBrowse[k]).toBeTruthy();
      expect((esShopsBrowse as Record<string, string>)[k]).toBeTruthy();
      expect(enShopsBrowse[k]).not.toMatch(/—/);
    }
  });
});

// ── SHO-478 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-478: a refused deletion stays on screen, says what to do, and links to it", () => {
  const refused = (body: Record<string, unknown>, status = 409) => ({
    data: null,
    error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: new Response(JSON.stringify(body), { status }) }),
  });

  it("SHO-478: delete-own-account names what blocked it (code, and the shop side) beside its sentence", () => {
    const fn = code("supabase/functions/delete-own-account/index.ts");
    expect(fn).toContain('code: active.reason ?? "job",');
    expect(fn).toContain("...(active.side ? { side: active.side } : {}),");
    expect(fn).toContain('JSON.stringify({ error: FEE_DEBT_BLOCKS_DELETION_MESSAGE, code: "fee_owed" })');
    const purge = code("supabase/functions/_shared/accountPurge.ts");
    expect(purge).toContain('side: rows.data[0].seller_id === userId ? "seller" : "buyer"');
  });

  it("SHO-478: a 409 sets the refusal for the dialog and fires no toast; a 500 stays a toast", async () => {
    const { useDeleteAccount } = await import("@/hooks/useDeleteAccount");
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: wrap(client()) });
    act(() => { result.current.requestDelete(); });
    act(() => { result.current.dialogProps.setDeleteStep(2); result.current.dialogProps.setDeleteConfirmText("DELETE"); });
    invoke.mockResolvedValueOnce(refused({ error: "You have a Shops order in progress: ...", code: "shops", side: "seller" }));
    act(() => { result.current.dialogProps.onDelete(async () => true); });
    await waitFor(() => expect(result.current.dialogProps.refusal).not.toBeNull());
    expect(result.current.dialogProps.refusal).toMatchObject({ code: "shops", side: "seller" });
    expect(result.current.dialogProps.open).toBe(true);
    expect(result.current.dialogProps.deletingAccount).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
    invoke.mockResolvedValueOnce(refused({ error: "Couldn't verify account state. Please try again." }, 500));
    act(() => { result.current.dialogProps.onDelete(async () => true); });
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't verify account state. Please try again."));
    expect(result.current.dialogProps.refusal).toBeNull();
  });

  it("SHO-478: step 2 shows the refusal as an alert with the shop's words and a button to the Shop dashboard", async () => {
    const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");
    const props = {
      open: true, onOpenChange: vi.fn(), deleteStep: 2 as const, setDeleteStep: vi.fn(), deleteConfirmText: "DELETE",
      setDeleteConfirmText: vi.fn(), deletingAccount: false, onDelete: vi.fn(), accountDeleted: false, onAcknowledgeDeleted: vi.fn(),
    };
    const { rerender } = render(<DeleteAccountDialog {...props} refusal={{ code: "shops", side: "seller", message: "server words" }} />, { wrapper: wrap(client()) });
    const alert = document.querySelector('[data-delete-refusal="shops"]') as HTMLElement;
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("You can't delete your account yet");
    expect(alert.textContent).toContain("Your shop has an order in progress.");
    const link = screen.getByRole("link", { name: "Open my shop dashboard" });
    expect(link.getAttribute("href")).toBe("/shops/dashboard");
    fireEvent.click(link);
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    rerender(<DeleteAccountDialog {...props} refusal={{ code: "shops", side: "buyer", message: "server words" }} />);
    expect(screen.getByRole("link", { name: "Open my orders" }).getAttribute("href")).toBe("/shops/orders");
    // An unknown code (an older deploy) still shows the server's own sentence, in the dialog.
    rerender(<DeleteAccountDialog {...props} refusal={{ code: null, side: null, message: "server words" }} />);
    expect(document.querySelector('[data-delete-refusal="unknown"]')?.textContent).toContain("server words");
    rerender(<DeleteAccountDialog {...props} refusal={null} />);
    expect(document.querySelector("[data-delete-refusal]")).toBeNull();
  });

  it("SHO-478 (review): a shop owed a payout gets its own code, words and the dashboard; 'declutter' opens Declutter, not jobs", async () => {
    const { deleteRefusalView, readDeleteRefusal } = await import("@/lib/deleteRefusal");
    const r = refused({ error: "x", code: "shop_payout" });
    const payout = readDeleteRefusal(r.error, { error: "x", code: "shop_payout" }, "x");
    expect(payout).toMatchObject({ code: "shop_payout" });
    expect(deleteRefusalView(payout!)).toEqual({ body: "deleteRefusal.shopPayout", action: { label: "deleteRefusal.openShopDashboard", to: "/shops/dashboard" } });
    expect(deleteRefusalView({ code: "declutter", side: null, message: "" })).toEqual({ body: "deleteRefusal.declutter", action: { label: "deleteRefusal.openDeclutter", to: "/declutter" } });
    expect(deleteRefusalView({ code: "job", side: null, message: "" }).action?.to).toBe("/jobs?tab=posted");
    // The server: the payout branch answers 'shop_payout' with its own sentence, for the member and the admin.
    const purge = code("supabase/functions/_shared/accountPurge.ts");
    expect(purge).toContain('detail: `shop payout ${owed.data[0].id}`, reason: "shop_payout" };');
    expect(code("supabase/functions/delete-own-account/index.ts")).toMatch(/active\.reason === "shop_payout"\s*\?\s*SHOP_PAYOUT_BLOCKS_DELETION_MESSAGE/);
    expect(code("supabase/functions/admin-delete-user/index.ts")).toMatch(/active\.reason === "shop_payout"\s*\?\s*`This user's shop is still owed a payout/);

    const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");
    const props = {
      open: true, onOpenChange: vi.fn(), deleteStep: 2 as const, setDeleteStep: vi.fn(), deleteConfirmText: "DELETE",
      setDeleteConfirmText: vi.fn(), deletingAccount: false, onDelete: vi.fn(), accountDeleted: false, onAcknowledgeDeleted: vi.fn(),
    };
    const { rerender } = render(<DeleteAccountDialog {...props} refusal={{ code: "shop_payout", side: null, message: "x" }} />, { wrapper: wrap(client()) });
    expect(document.querySelector('[data-delete-refusal="shop_payout"]')?.textContent).toContain("Your shop is still owed a payout for an order.");
    expect(screen.getByRole("link", { name: "Open my shop dashboard" }).getAttribute("href")).toBe("/shops/dashboard");
    rerender(<DeleteAccountDialog {...props} refusal={{ code: "declutter", side: null, message: "x" }} />);
    expect(document.querySelector('[data-delete-refusal="declutter"]')?.textContent).toContain("You have a Declutter sale or delivery still in progress.");
    expect(screen.getByRole("link", { name: "Open Declutter" }).getAttribute("href")).toBe("/declutter");
    expect(screen.queryByRole("link", { name: "Open my jobs" })).toBeNull();
  });

  it("FTU-0609 (review 2): the button opens the member's own list: Posted or Working, Buying or Selling", async () => {
    const { deleteRefusalView, readDeleteRefusal } = await import("@/lib/deleteRefusal");
    const read = (body: Record<string, unknown>) => readDeleteRefusal(refused(body).error, body, "x");
    const to = (body: Record<string, unknown>) => deleteRefusalView(read(body)!).action?.to;
    expect(read({ code: "job", side: "worker" })).toMatchObject({ code: "job", side: "worker" });
    expect(read({ code: "job", side: "poster" })).toMatchObject({ code: "job", side: "poster" });
    expect(read({ code: "job", side: "nonsense" })).toMatchObject({ code: "job", side: null });
    expect(to({ code: "job", side: "worker" })).toBe("/jobs?tab=working");
    expect(to({ code: "job", side: "poster" })).toBe("/jobs?tab=posted");
    expect(to({ code: "job" })).toBe("/jobs?tab=posted");
    expect(to({ code: "series", side: "worker" })).toBe("/jobs?tab=working");
    expect(to({ code: "series", side: "poster" })).toBe("/jobs?tab=posted");
    expect(to({ code: "declutter_held", side: "seller" })).toBe("/declutter?tab=selling");
    expect(to({ code: "declutter_held", side: "buyer" })).toBe("/declutter?tab=buying");
    expect(to({ code: "declutter_held" })).toBe("/declutter?tab=buying");
    expect(to({ code: "shops", side: "seller" })).toBe("/shops/dashboard");
    expect(to({ code: "shops", side: "buyer" })).toBe("/shops/orders");
  });

  it("FTU-0609: opening the dialog asks the server read-only; a refusal comes back before DELETE and the password", async () => {
    const { useDeleteAccount } = await import("@/hooks/useDeleteAccount");
    invoke.mockResolvedValueOnce(refused({ error: "server words", code: "shops", side: "buyer" }));
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: wrap(client()) });
    act(() => { result.current.requestDelete(); });
    expect(invoke).toHaveBeenCalledWith("delete-own-account", { body: { check: true } });
    await waitFor(() => expect(result.current.dialogProps.refusal).toMatchObject({ code: "shops", side: "buyer" }));
    expect(result.current.dialogProps.deleteStep).toBe(1);
    expect(toastError).not.toHaveBeenCalled();
    // Moving between steps keeps it; reopening asks again and clears an old answer.
    act(() => { result.current.dialogProps.setDeleteStep(2); result.current.dialogProps.setDeleteStep(1); });
    expect(result.current.dialogProps.refusal).not.toBeNull();
    invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    act(() => { result.current.requestDelete(); });
    expect(result.current.dialogProps.refusal).toBeNull();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    expect(result.current.dialogProps.refusal).toBeNull();
  });

  it("FTU-0609: the check fails open: a 500, an older deploy's 400 or a throw shows nothing and no toast", async () => {
    const { useDeleteAccount } = await import("@/hooks/useDeleteAccount");
    for (const answer of [refused({ error: "Couldn't verify account state. Please try again." }, 500), refused({ error: "Invalid confirmation" }, 400)]) {
      invoke.mockResolvedValueOnce(answer);
      const { result, unmount } = renderHook(() => useDeleteAccount(), { wrapper: wrap(client()) });
      act(() => { result.current.requestDelete(); });
      await waitFor(() => expect(invoke).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(result.current.dialogProps.refusal).toBeNull();
      unmount();
      invoke.mockReset();
    }
    invoke.mockRejectedValueOnce(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: wrap(client()) });
    act(() => { result.current.requestDelete(); });
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.dialogProps.refusal).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("FTU-0609: step 1 shows the refusal in place of Continue; with no refusal Continue is there", async () => {
    const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");
    const props = {
      open: true, onOpenChange: vi.fn(), deleteStep: 1 as const, setDeleteStep: vi.fn(), deleteConfirmText: "",
      setDeleteConfirmText: vi.fn(), deletingAccount: false, onDelete: vi.fn(), accountDeleted: false, onAcknowledgeDeleted: vi.fn(),
    };
    const { rerender } = render(<DeleteAccountDialog {...props} refusal={null} />, { wrapper: wrap(client()) });
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
    expect(document.querySelector("[data-delete-refusal]")).toBeNull();
    rerender(<DeleteAccountDialog {...props} refusal={{ code: "shops", side: "buyer", message: "x" }} />);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(document.querySelector('[data-delete-refusal="shops"]')?.getAttribute("role")).toBe("alert");
    expect(screen.getByRole("link", { name: "Open my orders" }).getAttribute("href")).toBe("/shops/orders");
  });

  it("SHO-478: every refusal's words are in English and Spanish, plain (no em dash)", async () => {
    const { enScreens } = await import("@/lib/i18n/enScreens");
    const { es } = await import("@/lib/i18n/es");
    const keys = Object.keys(enScreens).filter((k) => k.startsWith("deleteRefusal."));
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      expect((es as Record<string, string>)[k], k).toBeTruthy();
      expect((enScreens as Record<string, string>)[k], k).not.toMatch(/—/);
    }
    expect((es as Record<string, string>)["deleteRefusal.title"]).toBe("Todavía no puede eliminar su cuenta");
  });
});

// ── SHO-008 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-008: shop pages are indexed once Shops opens to everyone", () => {
  const SHOP_ID = "5b0c9a4e-1111-4222-8333-444455556666";
  const state = { open: ["declutter"] as string[] | "fail", paused: false };
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/rest/v1/rpc/shops_public_shop")) {
        const card = state.paused
          ? { id: "5b0c9a4e-1111-4222-8333-444455556666", name: "Bayou Bakes", paused: true }
          : { name: "Bayou Bakes", about: "King cakes.", category_label: "Bakery", area_label: "Lafayette", photos: [] };
        return new Response(JSON.stringify(card),
          { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (String(url).endsWith("/rest/v1/rpc/features_open_to_everyone")) {
        if (state.open === "fail") return new Response("boom", { status: 500 });
        return new Response(JSON.stringify(state.open), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error("unexpected fetch");
    });
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const get = (id: string) => handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=shop&_id=${id}`));

  it("SHO-008: a found shop under 'everyone' gets 'index, follow' and no X-Robots-Tag", async () => {
    state.open = ["declutter", "shops"];
    const res = await get(SHOP_ID);
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="index, follow"');
    expect(html.match(/<meta name="robots" content="[^"]*"/g)).toEqual(['<meta name="robots" content="index, follow"']);
  });

  it("SHO-008 (review): a paused shop stays noindex after the flip, in the page and the header", async () => {
    state.open = ["declutter", "shops"];
    state.paused = true;
    try {
      const res = await get(SHOP_ID);
      expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(await res.text()).toContain('<meta name="robots" content="noindex, follow"');
    } finally {
      state.paused = false;
    }
  });

  it("SHO-008: before the flip, or when the switch can't be read, a shop stays noindex in the page and the header", async () => {
    for (const open of [["declutter"], "fail"] as const) {
      state.open = open as string[] | "fail";
      const res = await get(SHOP_ID);
      expect(res.headers.get("X-Robots-Tag"), String(open)).toBe("noindex");
      expect(await res.text()).toContain('<meta name="robots" content="noindex, follow"');
    }
    // A link to no shop is noindex whatever the switch says.
    state.open = ["shops"];
    const gone = await get("mine");
    expect(gone.headers.get("X-Robots-Tag")).toBe("noindex");
  });

  it("SHO-008: vercel.json's noindex header covers /shops/mine, /orders, /dashboard and any non-id path, never a shop id", () => {
    const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const shops = v.headers.filter((h) => h.source.startsWith("/shops"));
    expect(shops.length).toBe(1);
    expect(shops[0].headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex" });
    // path-to-regexp: "/shops/:path(<re>)" matches ^/shops/(<re>)/?$ (case-insensitive, as Vercel compiles it).
    const m = /^\/shops\/:path\((.*)\)$/.exec(shops[0].source);
    expect(m).not.toBeNull();
    const re = new RegExp(`^/shops/(${m![1]})/?$`, "i");
    for (const p of ["/shops/mine", "/shops/orders", "/shops/dashboard", "/shops/not-a-shop"]) expect(re.test(p), p).toBe(true);
    expect(re.test(`/shops/${SHOP_ID}`)).toBe(false);
    expect(re.test(`/shops/${SHOP_ID.toUpperCase()}`)).toBe(false);
  });

  it("SHO-008: the public shop page says 'index, follow' only for a found live shop with Shops open to everyone", () => {
    const view = code("src/components/shops/PublicShopView.tsx");
    expect(view).toContain('const SHOP_PAGE_ROBOTS_OPEN = "index, follow";');
    expect(view).toContain("const openToEveryone = useOpenToEveryoneAnswer(!!shop);");
    expect(view).toContain('const indexable = !!shop && !isPausedShop(shop) && !!openToEveryone?.has("shops");');
    expect(view).toContain("robots: indexable ? SHOP_PAGE_ROBOTS_OPEN : SHOP_PAGE_ROBOTS,");
  });
});

// ── SHO-014 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("SHO-014: Shops Browse reads Spanish in Español", () => {
  const ENGLISH = /\b(Open now|Closed|opens|today|tomorrow|until|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|ID checked|Licensed|Insured|Permit on file|Registered business|No reviews yet|Not rated yet|Rated|reviews?|Coming soon|Filters|Badges)\b/;
  let lang: typeof import("@/lib/i18n/language");
  beforeAll(async () => {
    lang = await import("@/lib/i18n/language");
  });
  const spanish = async () => {
    await act(async () => {
      lang.setLang("es");
      await lang.ensureLangLoaded();
    });
  };
  afterAll(() => lang.__resetLangForTests());
  beforeEach(() => lang.__resetLangForTests());

  const CATS = [
    { slug: "bakery", group_slug: "food_to_order", group_label: "Food to order", label: "Bakery and cakes", position: 100 },
    { slug: "plumbing", group_slug: "trades", group_label: "Trades", label: "Plumbing", position: 301 },
  ];

  it("SHO-014: category and group names come by slug in Spanish; English keeps the server's words", async () => {
    const { categoryLabel, categoryGroups, shopCategoryWord } = await import("@/components/shops/shopsUi");
    expect(categoryLabel(CATS, "bakery")).toBe("Bakery and cakes");
    expect(categoryGroups(CATS).map((g) => g.label)).toEqual(["Food to order", "Trades"]);
    await spanish();
    expect(categoryLabel(CATS, "bakery")).toBe("Panadería y pasteles");
    expect(categoryLabel(CATS, "nope")).toBe("Otro");
    expect(categoryGroups(CATS).map((g) => g.label)).toEqual(["Comida por encargo", "Oficios"]);
    // The shop page's category line (the server's English label) by slug too.
    expect(shopCategoryWord("plumbing", "Plumbing")).toBe("Plomería");
    // A slug added later with no Spanish yet keeps the server's words, never a raw key.
    expect(shopCategoryWord("brand_new", "Brand new")).toBe("Brand new");
  });

  it("SHO-014: every seeded shop category and group has its Spanish, and its English matches the server's label", async () => {
    const { enShopsBrowse } = await import("@/lib/i18n/enShopsBrowse");
    const { esShopsBrowse } = await import("@/lib/i18n/esShopsBrowse");
    const en = enShopsBrowse as Record<string, string>;
    const es = esShopsBrowse as Record<string, string>;
    const seeds = ["supabase/migrations/20261017224153_shop_categories_v2.sql", "supabase/migrations/20261019210636_shop_category_declutter_estate_sales.sql"];
    const rows = seeds.flatMap((f) => [...sql(f).matchAll(/\('([a-z_]+)', '([a-z_]+)', '([^']+)', '([^']+)', \d+\)/g)].map((m) => ({ slug: m[1], group: m[2], groupLabel: m[3], label: m[4] })));
    expect(rows.length).toBeGreaterThan(80);
    for (const r of rows) {
      expect(en[`shb.cat.${r.slug}`], r.slug).toBe(r.label);
      expect(en[`shb.group.${r.group}`], r.group).toBe(r.groupLabel);
      expect(es[`shb.cat.${r.slug}`], r.slug).toBeTruthy();
      expect(es[`shb.group.${r.group}`], r.group).toBeTruthy();
    }
  });

  it("SHO-014: open now / closed reads Spanish; English is unchanged", async () => {
    const { openStatus } = await import("@/lib/shops/hours");
    const TUE_1030 = new Date("2026-10-20T15:30:00Z");
    const tue = [{ weekday: 2, opens: "09:00", closes: "17:00" }];
    const fri = [{ weekday: 5, opens: "09:00", closes: "17:00" }];
    const wed = [{ weekday: 3, opens: "08:30", closes: "17:00" }];
    expect(openStatus(tue, TUE_1030)?.label).toBe("Open now · until 5 PM");
    expect(openStatus(fri, TUE_1030)?.label).toBe("Closed · opens Friday 9 AM");
    await spanish();
    expect(openStatus(tue, TUE_1030)?.label).toBe("Abierto ahora · hasta las 5 PM");
    expect(openStatus(fri, TUE_1030)?.label).toBe("Cerrado · abre el viernes a las 9 AM");
    expect(openStatus(wed, TUE_1030)?.label).toBe("Cerrado · abre mañana a las 8:30 AM");
  });

  it("SHO-014: badges, rating words and the hours card read Spanish, with no English left", async () => {
    const { ShopBadgeList, ShopRating } = await import("@/components/shops/shopsUi");
    const { ShopHoursCard } = await import("@/components/shops/ShopProfile");
    await spanish();
    const all = { id_checked: true, licensed: true, insured: true, permit: true, registered: true };
    const { container, unmount } = render(
      <div>
        <ShopBadgeList badges={all} />
        <ShopRating rating={null} count={0} />
        <ShopRating rating={null} count={2} />
        <ShopRating rating={4.5} count={7} />
        <ShopHoursCard hours={[{ weekday: 1, opens: "09:00", closes: "17:00" }]} />
      </div>,
      { wrapper: wrap(client()) },
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Identidad verificada");
    expect(text).toContain("Negocio registrado");
    expect(text).toContain("Todavía no hay reseñas");
    expect(text).toContain("2 reseñas hasta ahora · el promedio de estrellas aparece con 3");
    expect(text).toContain("Calificación de 4.5 de 5, de 7 reseñas");
    expect(text).toContain("Lunes");
    expect(text).toContain("9 AM a 5 PM");
    expect(text).toContain("Cerrado");
    expect(screen.getByRole("list", { name: "Insignias" })).toBeTruthy();
    expect(text).not.toMatch(ENGLISH);
    unmount();
  });

  it("SHO-014: Shops switched off says Muy pronto with its Spanish line", async () => {
    const { ShopsGate } = await import("@/components/shops/shopsUi");
    rpc.mockResolvedValue({ data: { shops: false }, error: null });
    await spanish();
    const { container } = render(<ShopsGate title="Tiendas"><p>SHOPS HOME</p></ShopsGate>, { wrapper: wrap(client()) });
    expect(await screen.findByText("Muy pronto")).toBeTruthy();
    expect(container.textContent).toContain("Pronto abrirán tiendas locales aquí.");
    expect(container.textContent).not.toMatch(ENGLISH);
  });

  it("SHO-014: the shared search row's filter button is Filtros in Spanish", async () => {
    const { SectionSearchRow } = await import("@/components/sections/SectionSearchRow");
    await spanish();
    const { unmount } = render(<SectionSearchRow value="" onChange={() => {}} placeholder="Buscar tiendas" onFilters={() => {}} pinned />);
    expect(screen.getByRole("button", { name: "Filtros" })).toBeTruthy();
    unmount();
    render(<SectionSearchRow value="" onChange={() => {}} placeholder="Buscar tiendas" onFilters={() => {}} filterCount={2} pinned />);
    expect(screen.getByRole("button", { name: "Filtros (2 activos)" })).toBeTruthy();
  });

  it("SHO-014: the Shops title is the dock's word (nav.shops) on Browse, its gate and its loading frame; no shop's + is Open a shop", async () => {
    const { es } = await import("@/lib/i18n/es");
    expect(es["nav.shops"]).toBe("Tiendas");
    expect(code("src/pages/shops/ShopsPage.tsx")).toContain('<ShopsGate title={t("nav.shops")}');
    expect(code("src/components/shops/ShopsHomeView.tsx")).toContain('<SectionScreen section="shops" title={t("nav.shops")}');
    expect(code("src/components/shops/shopsUi.tsx")).toContain('<SectionScreen section="shops" title={tr("nav.shops")}');
    expect(code("src/components/sections/SectionGateFrame.tsx")).toContain('const title = section === "shops" ? t("nav.shops") : sectionLabel;');
    // No shop: the + is named by the member's language, not the section's English "Add an item or open a shop".
    expect(code("src/components/shops/ShopsHomeView.tsx")).toContain('const add = myShop.data ? ADD_AN_ITEM : { label: t("shb.openShop"), cta: t("shb.openShop"), path: "/shops/mine" };');
  });

  it("SHO-014: a Browse card's category line reads Spanish even when the browse row carries the server's English label", async () => {
    const { default: ShopsHomeView } = await import("@/components/shops/ShopsHomeView");
    const row = { id: "5a0b9a0c-0000-4000-8000-000000000014", name: "Bayou Bakes", category: "bakery", category_label: "Bakery and cakes", group_slug: "food_to_order", area_label: "Mid-City" };
    rpc.mockImplementation(async (name: unknown) => {
      if (name === "shops_browse") return { data: [row], error: null };
      if (name === "shops_my_shop_id") return { data: null, error: null };
      return { data: { shops: true }, error: null };
    });
    await spanish();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container, unmount } = render(
      <MemoryRouter initialEntries={["/shops"]}>
        <QueryClientProvider client={qc}><ShopsHomeView /></QueryClientProvider>
      </MemoryRouter>,
    );
    await screen.findByText("Bayou Bakes");
    await waitFor(() => expect(container.textContent).toContain("Panadería y pasteles"));
    expect(container.textContent).not.toMatch(/Bakery/);
    unmount();
  });

  it("SHO-014: the Shops loading frame and /shops/:id's titles read Spanish, not the literal English", async () => {
    const { default: ShopPageLoading } = await import("@/components/shops/ShopPageLoading");
    await spanish();
    const { unmount } = render(<MemoryRouter><ShopPageLoading /></MemoryRouter>);
    expect(screen.getByRole("status").textContent).toBe("Cargando…");
    unmount();
    expect(code("src/pages/shops/ShopsPage.tsx")).toContain('<SectionGateFrame section="shops" label={t("shb.loading")} />');
    expect(code("src/pages/shops/ShopsPage.tsx")).not.toContain("Loading Shops");
    expect(code("src/pages/shops/ShopPage.tsx")).toContain('<ShopsCheckFailed title={tr("shb.pub.shop")}');
    expect(code("src/components/shops/ShopPageLoading.tsx")).toContain('<AppPage title={t("shb.pub.shop")} backTo="/">');
    const { es } = await import("@/lib/i18n/es");
    expect(es["shb.loading"]).toBe("Cargando tiendas");
    expect(es["shb.pub.shop"]).toBe("Tienda");
  });

  it("SHO-014: the new words are plain (no em dash) and every one has its Spanish", async () => {
    const { enShopsBrowse } = await import("@/lib/i18n/enShopsBrowse");
    const { esShopsBrowse } = await import("@/lib/i18n/esShopsBrowse");
    const keys = (Object.keys(enShopsBrowse) as (keyof typeof enShopsBrowse)[]).filter((k) => /^shb\.(hours|day|badge|badges|rating|soonBody|cat|group)\b/.test(k));
    expect(keys.length).toBeGreaterThan(100);
    for (const k of keys) {
      expect(esShopsBrowse[k], k).toBeTruthy();
      expect(`${enShopsBrowse[k]} ${esShopsBrowse[k]}`, k).not.toMatch(/—/);
    }
  });
});
