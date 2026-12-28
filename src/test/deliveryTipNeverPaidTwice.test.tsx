/**
 * MONEY, review of 2026-12-28: Stripe's page closed and the screen made a new attempt id, whether the person had paid or
 * not. Until Stripe's notice was recorded (seconds), the same tip or bump could be paid a second time, and a tipper was
 * never told the first went through. The attempt stays now: the server answers it "already went through". (A screen drawn
 * again has a new attempt all the same; the server's own check for that is in the three edge tests.)
 *
 * @mutate src/components/declutter/DeliveryTipPanel.tsx |           setOpening(false);\n          void qc |           setOpening(false);\n          attempt.current = crypto.randomUUID();\n          void qc
 * @mutate src/components/declutter/DeliveryTipPanel.tsx |       if ((err as { message?: unknown } \| null)?.message === "tip_already_paid") { |       if (false) {
 * @mutate src/components/declutter/BumpRow.tsx |           setOpening(false);\n          void qc |           setOpening(false);\n          attempt.current = null;\n          void qc
 * @mutate src/components/declutter/BumpRow.tsx |   useEffect(() => { attempt.current = null; }, [until]);\n |
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |   useDeliveryTipReturn();\n |
 * @mutate src/components/declutter/useDeliveryTipReturn.ts |     reread();\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankComments } from "./helpers/blankNonCode";

const h = vi.hoisted(() => ({
  tips: [] as string[], bumps: [] as string[], paid: [] as { id: string; tip_cents: number }[], until: null as string | null,
  refuse: null as string | null, closed: null as null | (() => void), said: [] as string[], wrong: [] as string[],
}));
vi.mock("sonner", () => ({ toast: Object.assign((m: string) => { h.said.push(m); }, { error: (m: string) => { h.wrong.push(m); }, success: () => {}, dismiss: () => {} }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (_url: string, onReturn?: () => void) => { h.closed = onReturn ?? null; } }));
const page = { kind: "hosted" as const, url: "https://checkout.stripe.com/c/pay/x" };
const answer = () => { if (h.refuse) throw new Error(h.refuse); return page; };
vi.mock("@/lib/declutter/deliveryTip", () => ({
  fetchMyPaidDeliveryTips: async () => h.paid,
  startDeliveryTip: async (_task: string, _cents: number, attempt: string) => { h.tips.push(attempt); return answer(); },
}));
vi.mock("@/lib/declutter/bump", async (orig) => ({
  ...(await orig<object>()),
  fetchBumpedUntil: async () => new Map(h.until ? [["i1", h.until]] : []),
  startBump: async (_item: string, _days: number, attempt: string) => { h.bumps.push(attempt); return answer(); },
}));

import { DeliveryTipPanel } from "@/components/declutter/DeliveryTipPanel";
import { BumpRow } from "@/components/declutter/BumpRow";
import { useDeliveryTipReturn } from "@/components/declutter/useDeliveryTipReturn";

let qc: QueryClient;
const show = (ui: ReactNode, at = "/declutter") => render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>);
/** Stripe's page is up; then it goes away, paid or not. */
const pageCloses = async () => {
  await waitFor(() => expect(h.closed).not.toBeNull());
  const close = h.closed!;
  h.closed = null;
  await act(async () => { close(); });
};
beforeEach(() => {
  Object.assign(h, { tips: [], bumps: [], paid: [], until: null, refuse: null, closed: null, said: [], wrong: [] });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

describe("the delivery tip", () => {
  const pay = async () => fireEvent.click(await screen.findByRole("button", { name: /^Pay \$5\.\d\d$/ }));

  it("tapped again after Stripe's page closed is the same attempt, and 'already went through' is good news", async () => {
    show(<DeliveryTipPanel taskId="t1" helprFirstName="Marcus" />);
    fireEvent.click(await screen.findByRole("button", { name: /^\$5/ }));
    await pay();
    await pageCloses();
    h.refuse = "tip_already_paid";
    h.paid = [{ id: "tip1", tip_cents: 500 }];
    await pay();
    await waitFor(() => expect(h.said).toEqual(["This tip already went through. Thank you!"]));
    expect(h.wrong).toEqual([]);
    expect(h.tips).toHaveLength(2);
    expect(h.tips[1], "a second page for the tip they had just paid").toBe(h.tips[0]);
    expect(await screen.findByText("You tipped Marcus $5.00. Thank you.")).toBeTruthy();
  });

  it("a page that closed unpaid is a new attempt", async () => {
    show(<DeliveryTipPanel taskId="t1" helprFirstName="Marcus" />);
    fireEvent.click(await screen.findByRole("button", { name: /^\$5/ }));
    h.refuse = "tip_page_closed";
    await pay();
    await waitFor(() => expect(h.wrong).toHaveLength(1));
    h.refuse = null;
    await pay();
    await waitFor(() => expect(h.tips).toHaveLength(2));
    expect(h.tips[1]).not.toBe(h.tips[0]);
  });

  it("back from paying: says so once, reads the tips again, drops the flag; Buying is what runs it", async () => {
    const Buying = () => { useDeliveryTipReturn(); return <p data-testid="at">{useLocation().search}</p>; };
    const again = vi.spyOn(qc, "invalidateQueries");
    show(<Buying />, "/declutter?tab=buying&tipped=1");
    await waitFor(() => expect(h.said).toEqual(["Your tip went through. Thank you!"]));
    await waitFor(() => expect(screen.getByTestId("at").textContent).toBe("?tab=buying"));
    expect(again).toHaveBeenCalledWith({ queryKey: ["declutter", "delivery-tips"] });
    expect(blankComments(readFileSync("src/components/declutter/DeclutterBuyingViews.tsx", "utf8"))).toMatch(/\buseDeliveryTipReturn\(\);/);
    expect(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8")).toContain("/declutter?view=cart&tipped=1");
  });
});

describe("the bump", () => {
  const day = async () => fireEvent.click(await screen.findByText("1 day, $1"));

  it("tapped again after the page closed is the same attempt; once the bump is on, a tap is a new one", async () => {
    show(<ul><BumpRow item={{ id: "i1", status: "live" }} rowClassName="" /></ul>);
    await day();
    await pageCloses();
    await day();
    await pageCloses();
    expect(h.bumps).toHaveLength(2);
    expect(h.bumps[1], "a second page for the bump they had just paid").toBe(h.bumps[0]);
    h.until = new Date(Date.now() + 86_400_000).toISOString();
    await act(async () => { await qc.invalidateQueries({ queryKey: ["declutter"] }); });
    await waitFor(() => expect(document.querySelector("[data-bump-until]")).not.toBeNull());
    await day();
    await waitFor(() => expect(h.bumps).toHaveLength(3));
    expect(h.bumps[2]).not.toBe(h.bumps[0]);
  });
});
