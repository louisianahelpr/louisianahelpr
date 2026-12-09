// Q180 — OWNER RULE (2026-09-23): nobody enters the app until their email is
// verified. "In order to actually finish sign up they must verify their email.
// So once they sign up the verify email goes to email then they verify and come
// back to the page to actually enter. They can't enter until they verify email."
//
// The bug this pins: ProtectedRoute's email gate read
// `!allowPending && !user.email_confirmed_at`, so every route mounted with that
// (since-deleted, Q205a) prop — /home, /jobs, /posts, /messages —
// let an unconfirmed account in to "browse while they wait". The route list is
// DERIVED from the route table in src/App.tsx (every `<Route path=…>` whose
// element mounts `<ProtectedRoute`), not typed here, so a route added tomorrow
// is covered the day it lands. Each route is rendered with the EXACT props its
// table entry passes, so a per-route bypass prop re-added in App.tsx and
// honoured by ProtectedRoute turns that route's cases red.
//
// SOURCE-TEXT + jsdom: `useCurrentUser` is mocked, so this proves the CLIENT
// gate. The server half is Supabase Auth's "confirm email" setting
// (`mailer_autoconfirm: false` on /auth/v1/settings, measured 2026-09-23),
// which refuses a password session to an unconfirmed address.
//
// PROVEN RED 2026-09-23: against the pre-fix ProtectedRoute (git HEAD
// ff4ace98c) 14 of 20 cases failed — every route then mounted with a bypass
// prop (/home, /jobs, /posts, /messages, /profile,
// /complete-profile) rendered PROTECTED for an unconfirmed account. The first
// registered mutation below (skipping the email gate outright) re-opens it.
// @mutate src/components/ProtectedRoute.tsx | if (!user.email_confirmed_at) { | if (false) {
// Q205a: re-adding a per-route bypass prop to the route table is red too.
// @mutate src/App.tsx | <ProtectedRoute fallback={<DashboardRouteSkeleton />}><HomeDashboard /> | <ProtectedRoute allowPending fallback={<DashboardRouteSkeleton />}><HomeDashboard />
//
// Q193 (owner 2026-09-23): the verify-email destination is /signup-pending,
// the 3-step "Check Your Email" page — the old /account-pending card was
// deleted ("no duplicate pages with the same info"). And there is no approval
// gate: a confirmed, complete account whose approval_status still says
// `pending` or `denied` is let into EVERY protected route.
// PROVEN RED 2026-09-23 against HEAD 40fd919ff's ProtectedRoute: 41 of 42
// failed — all 11 protected routes (and 4 of them, twice) sent
// the unverified account to /account-pending instead of /signup-pending, and
// all 11 bounced a complete, confirmed account whose approval_status was
// `pending` or `denied` (22 cases).
// @mutate src/components/ProtectedRoute.tsx | return <Navigate to="/signup-pending" replace />; | return <Navigate to="/account-pending" replace />;
// Q288 (2026-09-23): profiles.approval_status is dropped, so no stored value
// can gate anyone; the admit check below now runs once per route, and any gate
// that bounces a confirmed, complete, unbanned account turns it red.
// @mutate src/components/ProtectedRoute.tsx | if (isLockedOut(profile.ban_status, profile.auto_suspended_until)) { | if (!profile.is_legacy_user \|\| isLockedOut(profile.ban_status, profile.auto_suspended_until)) {

import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const useCurrentUserMock = vi.fn();
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => useCurrentUserMock(),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  AhaEvent: { ForcedLogoutBounce: "forced_logout_bounce" },
}));

import ProtectedRoute from "@/components/ProtectedRoute";

type RouteRow = { path: string; props: Record<string, true> };

// Every `<Route path="…" element={… <ProtectedRoute …>…</ProtectedRoute> …}>`
// in the route table, with the boolean props it is mounted with (Q205a: none
// today; `fallback` only changes the loading skeleton and is not a gate).
const appSrc = blankComments(readFileSync(resolve(__dirname, "../App.tsx"), "utf8"));
const protectedRoutes: RouteRow[] = appSrc
  .split("\n")
  .filter((line) => /<Route\s+path="/.test(line) && line.includes("<ProtectedRoute"))
  .map((line) => {
    const path = line.match(/<Route\s+path="([^"]+)"/)![1];
    const open = line.indexOf("<ProtectedRoute");
    // The opening tag's attributes: up to the first `>` outside `{…}`, with
    // every `name={…}` / `name="…"` pair removed, leaving bare boolean props.
    let depth = 0;
    let end = open + "<ProtectedRoute".length;
    for (; end < line.length; end++) {
      const ch = line[end];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    let attrs = line.slice(open + "<ProtectedRoute".length, end);
    for (let prev = ""; prev !== attrs; ) {
      prev = attrs;
      attrs = attrs.replace(/\{[^{}]*\}/g, "");
    }
    attrs = attrs.replace(/\b[A-Za-z]+\s*=\s*("[^"]*")?/g, "").replace(/\/$/, "");
    const props: Record<string, true> = {};
    for (const m of attrs.matchAll(/\b([A-Za-z]+)\b/g)) props[m[1]] = true;
    return { path, props };
  });

const completeApproved = {
  full_name: "Ada Boudreaux",
  avatar_url: "https://example.test/a.png",
  date_of_birth: "1990-01-01",
  phone: "(504) 555-0100",
  location: "New Orleans",
  accepted_terms_at: "2026-09-01T00:00:00Z", // owner 11-14: the Terms record is the finished sign-up (a city alone no longer is)
  is_legacy_user: false,
};

const concrete = (path: string) => path.replace(/:[^/]+/g, "x");

const renderRoute = (row: RouteRow, profile: Record<string, unknown> | null) => {
  useCurrentUserMock.mockReturnValue({
    user: { id: "u1", email: "new@example.test", email_confirmed_at: null },
    profile,
    isLoading: false,
    isError: false,
    refresh: vi.fn(),
  });
  render(
    <MemoryRouter initialEntries={[concrete(row.path)]}>
      <Routes>
        <Route
          path={row.path}
          element={
            <ProtectedRoute {...(row.props as Record<string, never>)}>
              <div>PROTECTED</div>
            </ProtectedRoute>
          }
        />
        <Route path="/signup-pending" element={<div>VERIFY_EMAIL</div>} />
        <Route path="/complete-profile" element={<div>COMPLETE_PROFILE</div>} />
        <Route path="/login" element={<div>LOGIN</div>} />
      </Routes>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  useCurrentUserMock.mockReset();
  cleanup();
});

describe("Q180: the email gate covers EVERY protected route", () => {
  it("the route table was actually read (inventory floor)", () => {
    // Every <ProtectedRoute in App.tsx must sit on a one-line <Route path=…>,
    // or the parser above would skip it silently.
    const uses = (appSrc.match(/<ProtectedRoute\b/g) ?? []).length;
    expect(uses).toBe(protectedRoutes.length);
    expect(protectedRoutes.length).toBeGreaterThan(8);
    const paths = protectedRoutes.map((r) => r.path);
    for (const p of ["/home", "/jobs", "/posts", "/messages", "/profile", "/complete-profile"]) {
      expect(paths).toContain(p);
    }
  });

  it("no protected route is mounted with a per-route gate prop (Q205a)", () => {
    // The retired allowPending / allowUnapproved props were accepted and
    // ignored after Q193, then deleted. A bare boolean prop on a
    // <ProtectedRoute> in the route table is a per-route bypass in the making.
    // The one named exception, exact by route and prop. Owner 10-30: guests see shared jobs; signed-in unverified
    // accounts still go to verify-email (the it.each below renders /jobs/:id with this prop and proves it).
    // F071 (owner 11-09): guests may VIEW /explore and /search too; only their actions are gated.
    const GUEST_EXCEPTIONS = ["/explore: allowGuest", "/search: allowGuest", "/helprs: allowGuest", "/jobs/:id: allowGuest"];
    // Owner 11-20 (ease batch): a guest may START a job post (kept on the device, finished after sign-up).
    // Owner 11-21 (src/lib/guestSellDraft.ts): a guest may fill the one-item Declutter listing the same way.
    const GUEST_AND_FULL_PROFILE = ["/declutter/sell", "/post-job"];
    // Owner 11-14: fullProfile ADDS a gate (the full profile on a commitment route, src/lib/profileGateRoutes.ts); it
    // never lets anyone past one. Its routes are held equal to isCommitmentPath in src/test/deferredCompleteProfile.test.tsx.
    const FULL_PROFILE = ["/declutter/move", "/declutter/sell", "/messages", "/post-job", "/quotes/send/:id", "/rentals/listings/:id/edit", "/rentals/listings/new"];
    // FTU-0886: /shops/dashboard and /shops/mine ask the full profile inside the page, past ShopsGate
    // (held in src/test/deferredCompleteProfile.test.tsx and src/test/fixQueue1203/q4-51.test.tsx).
    const withProps = protectedRoutes.filter((r) => Object.keys(r.props).length > 0);
    expect(withProps.filter((r) => !("fullProfile" in r.props)).map((r) => `${r.path}: ${Object.keys(r.props).join(",")}`)).toEqual(GUEST_EXCEPTIONS);
    expect(withProps.filter((r) => "fullProfile" in r.props).map((r) => `${r.path}: ${Object.keys(r.props).join(",")}`).sort()).toEqual(FULL_PROFILE.map((p) => `${p}: ${GUEST_AND_FULL_PROFILE.includes(p) ? "fullProfile,allowGuest" : "fullProfile"}`));
  });

  it("the guest exception's route is mounted with its prop, and an unverified account there still goes to verify-email", () => {
    const row = protectedRoutes.find((r) => r.path === "/jobs/:id")!;
    expect(Object.keys(row.props)).toEqual(["allowGuest"]);
    renderRoute(row, completeApproved);
    expect(screen.getByText("VERIFY_EMAIL")).toBeTruthy();
    expect(screen.queryByText("PROTECTED")).toBeNull();
  });

  it.each(protectedRoutes.map((r) => [r.path, r] as const))(
    "protected route %s sends an unverified account to verify-email",
    (_path, row) => {
      renderRoute(row, completeApproved);
      expect(screen.getByText("VERIFY_EMAIL")).toBeTruthy();
      expect(screen.queryByText("PROTECTED")).toBeNull();
    },
  );

  it.each(protectedRoutes.map((r) => [r.path, r] as const))(
    "protected route %s admits a confirmed, complete account (no approval gate, Q193)", (_path, row) => {
    useCurrentUserMock.mockReturnValue({
      user: { id: "u1", email: "ok@example.test", email_confirmed_at: "2026-09-01T00:00:00Z" },
      profile: { ...completeApproved },
      isLoading: false,
      isError: false,
      refresh: vi.fn(),
    });
    render(
      <MemoryRouter initialEntries={[concrete(row.path)]}>
        <Routes>
          <Route path={row.path} element={<ProtectedRoute><div>PROTECTED</div></ProtectedRoute>} />
          <Route path="*" element={<div>BOUNCED</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("PROTECTED")).toBeTruthy();
  });

  it.each(protectedRoutes.map((r) => [r.path, r] as const))(
    "protected route %s does not render optimistically while the profile loads",
    (_path, row) => {
      renderRoute(row, null);
      expect(screen.getByText("VERIFY_EMAIL")).toBeTruthy();
      expect(screen.queryByText("PROTECTED")).toBeNull();
    },
  );
});
