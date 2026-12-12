/**
 * Audit 11-10 F402: a signed-out member who taps an order, offer or order-talk link (from an email or text) saw the
 * public Browse grid with only "Sign up to buy, make offers or sell."; nothing said the order was waiting behind a log
 * in. The join card now reads the link: "Log in to see your order" (offer: "your offer"; tab=selling: "your sales"),
 * Log in is the filled button and keeps ?redirect= to the same link, and "New here?" leads the Sign up link. A plain
 * Browse visit keeps the old line. F359k (same problem, older id): ?tab=wanted&post=1 reads "Log in to post what you
 * want". Polish audit 11-27 #5: plain ?tab=wanted is one 15px link "Log in to post a Wanted", no box and no Sign up.
 *
 * @mutate src/components/declutter/DeclutterGuest.tsx |   const want = guestWants(location.search); |   const want = null;
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (q.has("offer")) return gw("g.want.offer"); |   if (q.has("offer")) return gw("g.want.order");
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (q.get("tab") === "selling") return gw("g.want.sales"); |
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (q.has("post")) return gw("g.want.post"); |
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (new URLSearchParams(location.search).get("tab") === "wanted" && | if (false &&
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

import { DeclutterGuestBrowseJoin } from "./DeclutterGuest";
import { esGuest } from "@/lib/i18n/esGuest";

afterEach(cleanup);

function show(url: string) {
  render(<MemoryRouter initialEntries={[url]}><DeclutterGuestBrowseJoin /></MemoryRouter>);
}

describe("F402: a guest's order link says the order is behind a log in", () => {
  it("?tab=buying&order=: 'Log in to see your order', Log in keeps the link, 'New here?' Sign up", () => {
    show("/declutter?tab=buying&order=o1");
    expect(screen.getByText("Log in to see your order")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?redirect=" + encodeURIComponent("/declutter?tab=buying&order=o1"));
    expect(screen.getByText("New here?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Join free" })).toBeInTheDocument();
    expect(screen.queryByText("Sign up to buy, make offers or sell.")).toBeNull();
  });

  it("?offer= says your offer; ?order_talk= says your order; ?tab=selling says your sales", () => {
    show("/declutter?offer=f1");
    expect(screen.getByText("Log in to see your offer")).toBeInTheDocument();
    cleanup();
    show("/declutter?tab=buying&order_talk=o1");
    expect(screen.getByText("Log in to see your order")).toBeInTheDocument();
    cleanup();
    show("/declutter?tab=selling");
    expect(screen.getByText("Log in to see your sales")).toBeInTheDocument();
  });

  it("FTUD-237: the plain Buying tab says what you're buying (EN + ES)", () => {
    show("/declutter?tab=buying");
    expect(screen.getByText("Log in to see what you’re buying")).toBeInTheDocument();
    expect(screen.queryByText("Log in to see your order")).toBeNull();
    expect(esGuest["g.want.buying"]).toBe("Inicie sesión para ver lo que está comprando");
  });

  it("F359k: ?tab=wanted&post=1 says log in to post; ?tab=wanted is one 'Looking for something? Join free to post what you want' sign-up link", () => {
    show("/declutter?tab=wanted&post=1");
    expect(screen.getByText("Log in to post what you want")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?redirect=" + encodeURIComponent("/declutter?tab=wanted&post=1"));
    cleanup();
    show("/declutter?tab=wanted");
    const link = screen.getByRole("link", { name: "Looking for something? Join free to post what you want" });
    expect(link).toHaveAttribute("href", "/signup?redirect=" + encodeURIComponent("/declutter?tab=wanted&post=1"));
    expect(screen.queryByRole("link", { name: "Join free" })).toBeNull();
    expect(screen.queryByText("New here?")).toBeNull();
    expect(document.querySelector('[data-guest-join="wanted"]')?.className).toContain("text-ds-15");
  });

  it("plain Browse draws no join line (the top bar's Join / Log in is the way in)", () => {
    show("/declutter");
    // Owner 2026-11-27 ("there is a repetitive sign up"): 11-25's slim line is gone; only an order/offer link gets a card.
    expect(document.querySelector('[data-guest-join="browse"]')).toBeNull();
    expect(screen.queryByText(/Join to buy or sell/)).toBeNull();
    expect(screen.queryByText(/Log in to see/)).toBeNull();
  });
});
