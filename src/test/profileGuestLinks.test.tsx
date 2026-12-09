/**
 * Share-profile audit 11-05 (~/.lh-shots/audit-1105-share-profile.md), Builder 2:
 *  L3 a guest's Hire me went to sign-up only; a guest with an account had to find Log in. Now a "Log in" link sits under
 *     it and comes back the same way (/u/<handle>?hire=1, which continues the tap).
 *  L8 Wanted's "Have one? Sign up to reply" went to /declutter, not back to the post. Now each post has its own
 *     "I have this": the Wanted quick-list that answers THAT post (quickListHref), through sign-up for a guest;
 *     never on your own page.
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | <Link to={signedIn ? wantedAnswerHref(w) : guestAware(quickListHref(w), signedIn)} | <Link to={guestAware("/declutter", signedIn)}
 * @mutate src/pages/u/PublicProfilePage.tsx |                   {!isMe && (\n                    <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full"> |                   {(\n                    <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const rpc = vi.fn();
let signedIn: { id: string } | null = null;
let myHandle: string | null = null;
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: signedIn, ready: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: myHandle ? { handle: myHandle } : null }) }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");
const { readWantedAnswer } = await import("@/lib/declutter/wanted");

const POST = { id: "7a1b2c3d-1111-4222-8333-444455556666", what: "Kids bike", category: "kids", max_price_cents: 4000, created_at: "2026-11-01T12:00:00Z" };
const PAGE = {
  handle: "eli-b", name: "Eli B.", photo_url: null, member_since: "2025-03-01T12:00:00Z",
  stats: { review_count: 0, avg_rating: null }, listings: [], jobs: [],
  helpr: { jobs_done: 0, categories: [], reviews: [] }, wanted: [POST, { ...POST, id: "8a1b2c3d-1111-4222-8333-444455556666", what: "Lawn mower" }],
};

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/u/eli-b"]}>
        <Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const redirectOf = (href: string) => decodeURIComponent(new URL(href, "https://x.test").searchParams.get("redirect") ?? "");

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async () => ({ data: PAGE, error: null }));
  signedIn = null;
  myHandle = null;
});

describe("the share profile brings a guest back where they were going (audit L3, L8)", () => {
  // Polish audit 11-27 #5 (one sign-up action per guest screen): the "New here? Join free · Have an account? Log in"
  // line under Hire me is gone (L3 and F068 had added it); Hire me goes through sign-up back to the hire, and the
  // header's Join / Log in covers the rest.
  // @mutate src/pages/u/PublicProfilePage.tsx |       {/* Polish audit 11-27 #5: no "New here? | <p data-testid="pp-hire-join"><a href="/login">Log in</a></p>{/* x
  // Q3-09 (FTU-0197 / FTU-0202): the note moved to profileCopy.ts; Eli lists no skills and has done no jobs, so it says so.
  // @mutate src/components/profile/publicProfile/profileCopy.ts | You pay only when you hire, and your payment is held safely until the work is done.`, { First | Your payment is held safely.`, { First
  // FTU-0201 (Q4-29): a guest's Hire me opens the offer form like a member's and signs up at Post a job's last step,
  // so it is a button, not a sign-up link (tests: fixQueue1203/q4-29.test.tsx, hireMeOnProfile.test.tsx).
  it("a guest's Hire me is the one action, a button that starts the offer; the line says it is free to look", async () => {
    show();
    const hire = await screen.findByTestId("pp-hire");
    expect(screen.queryByTestId("pp-hire-join")).toBeNull();
    expect(screen.queryByTestId("pp-hire-login")).toBeNull();
    expect(hire.textContent).not.toMatch(/New here\?|Have an account\?/);
    expect(hire.querySelector('a[href^="/signup"]')).toBeNull();
    expect(hire.querySelector("button")?.textContent).toContain("Hire me");
    expect(hire.textContent).toContain(
      "Eli hasn’t listed skills yet. Offer a job at your price and they can say yes or no. You pay only when you hire, and your payment is held safely until the work is done.",
    );
  });

  it("F231: a member gets the offer line, never the guest's 'Free to look'", async () => {
    signedIn = { id: "u1" };
    show();
    const hire = await screen.findByTestId("pp-hire");
    expect(hire.textContent).toContain("Offer a job at your price and they can say yes or no.");
    expect(hire.textContent).not.toContain("Free to look");
  });

  it("L3: a member sees no Log in link", async () => {
    signedIn = { id: "u1" };
    show();
    await screen.findByTestId("pp-hire");
    expect(screen.queryByTestId("pp-hire-login")).toBeNull();
  });

  it("L8: each Wanted post's reply goes, through sign-up, to the quick-list that answers THAT post", async () => {
    show();
    const links = await screen.findAllByTestId("pp-wanted-reply");
    expect(links.length).toBeGreaterThan(1);
    const back = redirectOf(links[0].getAttribute("href")!);
    expect(back.startsWith("/declutter/sell?")).toBe(true);
    const a = readWantedAnswer(new URLSearchParams(back.split("?")[1]));
    expect(a).toEqual({ wantedId: POST.id, maxCents: 4000, what: "Kids bike" });
    expect(redirectOf(links[1].getAttribute("href")!)).toContain(PAGE.wanted[1].id);
  });

  it("L8: a member goes straight to it; never on your own page", async () => {
    signedIn = { id: "u1" };
    const { unmount } = show();
    const [first] = await screen.findAllByTestId("pp-wanted-reply");
    // Fix queue 1203 FTU-1325: a member answers THAT post on the Wanted tab, where I have this can offer a listing
    // they already have (no duplicate listing); the quick list is the fallback when the post is out of reach.
    expect(first.getAttribute("href")).toBe(`/declutter?tab=wanted&answer=${POST.id}`);
    unmount();
    myHandle = "eli-b";
    show();
    await screen.findByText("Kids bike");
    expect(screen.queryByTestId("pp-wanted-reply")).toBeNull();
  });
});
