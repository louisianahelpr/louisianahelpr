/**
 * IPH-01 / 02 / 03 (audit 2026-12-27): coming back from Stripe in the iPhone app ends the wait, once, whichever way
 * the payment page went away.
 *
 * The fake plugin below behaves as the real one does (node_modules/@capacitor/browser BrowserPlugin.swift): Done sends
 * `browserFinished`; Browser.close() dismisses the sheet and sends NOTHING. The old tests' fake never said so, which is
 * how "Opening secure checkout…" shipped stuck: only `browserFinished` was listened for.
 *
 * @mutate src/lib/deepLinkRouter.ts |       endExternalPage("link"); |
 * @mutate src/lib/openExternalUrl.ts |       void handle?.remove();\n      onReturn(how); |       onReturn(how);
 * @mutate src/lib/externalPageReturn.ts |   waiting.clear(); |
 * @mutate src/components/profile/earningsTab/ConnectReturnBanner.tsx |   if (arrived && arrived !== connectReturn) setConnectReturn(arrived); |
 * @mutate src/pages/post-job/RedirectingOverlay.tsx | onClick={leaveExternalPage} | onClick={() => undefined}
 * @mutate src/lib/openExternalUrl.ts |   if (isNativePlatform) Browser.close().catch(() => undefined); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";

type UrlListener = (event: { url: string }) => void;
const phone = vi.hoisted(() => ({
  sheet: null as string | null,
  finished: new Set<() => void>(),
  url: null as UrlListener | null,
}));
vi.mock("@capacitor/browser", () => ({
  Browser: {
    addListener: async (name: string, fn: () => void) => {
      if (name === "browserFinished") phone.finished.add(fn);
      return { remove: async () => { phone.finished.delete(fn); } };
    },
    open: async ({ url }: { url: string }) => {
      if (phone.sheet) throw new Error("Unable to display URL");
      phone.sheet = url;
    },
    close: async () => {
      if (!phone.sheet) throw new Error("No active window to close!");
      phone.sheet = null; // and nobody is told
    },
  },
}));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: async (name: string, fn: UrlListener) => { if (name === "appUrlOpen") phone.url = fn; return { remove: vi.fn() }; },
    getLaunchUrl: async () => ({}),
  },
}));
vi.mock("@/lib/nativeInit", async (real) => ({ ...(await real<typeof import("@/lib/nativeInit")>()), isNativePlatform: true }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { AppOpenedFromDeepLink: "app_opened_from_deep_link" } }));
const reported = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorLogger", () => ({ report: reported }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));

import { openExternalUrl } from "@/lib/openExternalUrl";
import { endExternalPage } from "@/lib/externalPageReturn";
import { resetDeepLinkRouterForTests, startDeepLinkRouting } from "@/lib/deepLinkRouter";
import { ConnectReturnBanner } from "@/components/profile/earningsTab/ConnectReturnBanner";
import { RedirectingOverlay } from "@/pages/post-job/RedirectingOverlay";

const done = () => { phone.sheet = null; for (const fn of [...phone.finished]) fn(); };
const settle = () => new Promise<void>((r) => { setTimeout(r, 0); });
const stripeSendsBack = async (path: string) => { phone.url!({ url: `helpr://${path}` }); await settle(); };
const CHECKOUT = "https://checkout.stripe.com/c/pay/x";

let navigate: ReturnType<typeof vi.fn<(to: string) => void>>;
beforeEach(async () => {
  endExternalPage("closed");
  phone.sheet = null;
  phone.finished.clear();
  reported.mockClear();
  resetDeepLinkRouterForTests();
  navigate = vi.fn<(to: string) => void>();
  await startDeepLinkRouting((to) => navigate(to));
});
afterEach(cleanup);

describe("the payment page goes away", () => {
  it("IPH-01: Stripe's back link tells the waiting screen, before the link's page opens", async () => {
    const order: string[] = [];
    navigate.mockImplementation((to) => { order.push(to); });
    await openExternalUrl(CHECKOUT, (how) => { order.push(how); });
    await stripeSendsBack("/post-job?checkout=cancelled&left_job=j1");
    expect(phone.sheet).toBeNull();
    expect(order, "the screen behind Stripe's page was never told it closed").toEqual(["link", "/post-job?checkout=cancelled&left_job=j1"]);
  });

  it("IPH-01: Done tells it too, and only once", async () => {
    const onReturn = vi.fn();
    await openExternalUrl(CHECKOUT, onReturn);
    done();
    done();
    expect(onReturn.mock.calls).toEqual([["closed"]]);
  });

  it("IPH-03: after a paid return, closing any later in-app page runs nothing for the old job", async () => {
    const oldJob = vi.fn();
    await openExternalUrl(CHECKOUT, oldJob);
    await stripeSendsBack("/payment-success?job_id=j1");
    expect(oldJob).toHaveBeenCalledTimes(1);
    expect(phone.finished.size, "the old page's listener was left behind").toBe(0);
    const tracking = vi.fn();
    await openExternalUrl("https://tools.usps.com/x", tracking);
    done();
    expect(oldJob).toHaveBeenCalledTimes(1);
    expect(tracking).toHaveBeenCalledTimes(1);
  });

  it("a page that never opened leaves nobody waiting, and a second tap never ends the first page's wait", async () => {
    const first = vi.fn();
    const second = vi.fn();
    await openExternalUrl(CHECKOUT, first);
    await expect(openExternalUrl(CHECKOUT, second)).rejects.toThrow("Unable to display URL");
    expect(first).not.toHaveBeenCalled();
    done();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("one screen's failing callback is reported and never stops the way back", async () => {
    const other = vi.fn();
    await openExternalUrl(CHECKOUT, () => { throw new Error("boom"); });
    phone.sheet = null;
    await openExternalUrl(CHECKOUT, other);
    await stripeSendsBack("/posts");
    expect(other).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/posts");
    expect(reported).toHaveBeenCalledTimes(1);
  });
});

describe("the wait itself", () => {
  it("IPH-01: once Stripe's page has been up, the wait offers the way back, which ends it", async () => {
    const onReturn = vi.fn();
    await openExternalUrl(CHECKOUT, onReturn);
    render(<RedirectingOverlay pageOpened />);
    fireEvent.click(screen.getByRole("button", { name: "Go back to my job" }));
    expect(onReturn.mock.calls).toEqual([["closed"]]);
    expect(phone.sheet, "Stripe's page stayed up over the job they went back to").toBeNull();
    // Pressed again with nothing left open: the plugin refuses, and nobody hears of it.
    fireEvent.click(screen.getByRole("button", { name: "Go back to my job" }));
    await settle();
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it("before the page is up there is nothing to go back from", () => {
    render(<RedirectingOverlay />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Please don't close this page")).toBeTruthy();
  });
});

describe("IPH-02: back from adding a bank while Money is still open", () => {
  let go: (to: string) => void = () => {};
  function Money() {
    go = useNavigate();
    return <><ConnectReturnBanner /><i data-testid="at">{useLocation().search}</i></>;
  }
  it("says so when ?connect= arrives late, clears the address, and says it again for the next return", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=earnings"]}><Money /></MemoryRouter>);
    const line = () => document.querySelector("[data-connect-return]")?.getAttribute("data-connect-return") ?? null;
    expect(line()).toBeNull();
    act(() => go("/profile?tab=earnings&connect=refresh"));
    expect(line()).toBe("refresh");
    expect(screen.getByTestId("at").textContent).toBe("?tab=earnings");
    act(() => go("/profile?tab=earnings&connect=success"));
    expect(line()).toBe("success");
    expect(screen.getByTestId("at").textContent).toBe("?tab=earnings");
  });
});
