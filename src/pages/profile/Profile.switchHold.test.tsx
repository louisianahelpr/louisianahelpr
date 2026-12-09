/**
 * THE PROFILE LANDING PAINTS ONCE, WITH EVERY SWITCH-GATED ROW ALREADY IN
 * PLACE (Q1894).
 *
 * prod-audit run 39008504928, page-settle 375 /profile: cls 0.0599. The
 * Declutter row (hidden 'declutter' switch, on for testers) drew ~50 ms after
 * the rest of the landing and pushed the settings list 90px down (div
 * 325->415). Reproduced on a local build against prod data, poster-e2e, 375,
 * with the switch answer held 300 ms: shift 0.0594 in 3 of 3 runs before,
 * 0 of 3 after (~/.lh-shots/reds-1017/prof/{before-d300,after-d300}.log).
 *
 * Profile.tsx now keeps the landing's skeleton until every switch the landing
 * lays out around has answered (useFeatureStatus + the shared useArrivalGate,
 * capped at ARRIVAL_CAP_MS = 1.5 s after the profile is ready) so a hung read
 * never keeps Log out off screen.
 *
 * The CLASS: any useFeature("<key>") read in the landing's own files is a row
 * that can arrive late. The inventory below reads them from source, so a
 * switch added to the landing without being held here fails.
 */
// @mutate src/pages/profile/Profile.tsx | const showSkeleton = tab === "landing" ? !landingReady : loading; | const showSkeleton = loading;
// @mutate src/pages/profile/Profile.tsx | const landingReady = useArrivalGate(!loading, declutterSwitch.settled && shopsSwitch.settled && rentalsSwitch.settled && lateReadsSettled && payoutRow !== "pending"); | const landingReady = useArrivalGate(!loading, true);
// @mutate src/pages/profile/Profile.tsx |   const declutterSwitch = useFeatureStatus("declutter"); |   const declutterSwitch = { on: false, settled: true };
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const PROFILE = {
  id: "profile-1",
  user_id: "user-1",
  full_name: "Marie Boudreaux",
  phone: "3375550100",
  location: "Lafayette",
  zip_code: "70503",
  parish: "Lafayette",
  bio: "",
  skills: "",
  date_of_birth: "1980-01-01",
};

// The switch read is a promise the test settles. useFeature reads every switch
// in ONE batched call (feature_switches_for_me, nightly-red #2601), held under
// the key "(batch)" with the keys it asked for.
const switches = vi.hoisted(() => ({
  pending: new Map<string, { resolve: (v: unknown) => void; keys?: string[] }>(),
  mode: "hold" as "hold" | "error",
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: { p_key?: string; p_keys?: string[] }) => {
      if (fn !== "feature_enabled_for" && fn !== "feature_switches_for_me") return Promise.resolve({ data: null, error: null });
      if (switches.mode === "error") return Promise.resolve({ data: null, error: { message: "boom", code: "XX000" } });
      if (fn === "feature_switches_for_me") {
        return new Promise((ok) => switches.pending.set("(batch)", { resolve: ok, keys: args.p_keys ?? [] }));
      }
      return new Promise((ok) => switches.pending.set(String(args.p_key), { resolve: ok }));
    },
    from: vi.fn(),
    storage: { from: vi.fn() },
  },
}));
vi.mock("@/hooks/useAuthReady", () => {
  const value = { user: { id: "user-1" }, isReady: true };
  return { useAuthReady: () => value };
});
const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => {
    session.current ??= {
      user: { id: "user-1", email: "marie@example.com" },
      profile: PROFILE,
      isLoading: false,
      refresh: () => Promise.resolve(),
    };
    return session.current;
  },
}));
vi.mock("@/hooks/useProfileTabData", () => {
  const result = { data: undefined, isError: false, refetch: () => Promise.resolve() };
  const empty = () => result;
  return { useProfileStats: empty, useProfileReviews: empty, useProfileEarnings: empty, useProfileSchedule: empty, useProfileViolations: empty };
});
vi.mock("@/lib/parishLookup", () => ({ lookupParishByZip: () => Promise.resolve("Lafayette") }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useDeleteAccount", () => {
  const value = { isOpen: false, requestDelete: () => {}, dialogProps: {} };
  return { useDeleteAccount: () => value };
});
vi.mock("@/components/profile/AvatarCropDialog", () => {
  const value = { requestCrop: () => Promise.resolve(null), dialog: null };
  return { useAvatarCrop: () => value };
});
vi.mock("@/components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/profile/ProfileLanding", () => ({ ProfileLanding: () => <div data-testid="landing" /> }));
vi.mock("@/components/profile/ProfilePageSkeleton", () => ({ ProfilePageSkeleton: () => <div data-testid="skeleton" /> }));

import ProfilePage from "./Profile";

const renderLanding = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile"]}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const answer = async (key: string, on: boolean) => {
  await act(async () => {
    const batched = switches.pending.get("(batch)");
    if (batched) batched.resolve({ data: { [key]: on }, error: null });
    else switches.pending.get(key)?.resolve({ data: on, error: null });
    // React Query publishes the result on a later tick: let it land, so a
    // "not yet" assertion right after this is about the page, not the queue.
    await vi.advanceTimersByTimeAsync(50);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  switches.pending.clear();
  switches.mode = "hold";
});
afterEach(() => {
  vi.useRealTimers();
});

/** Files in profileLanding/ the landing no longer renders, so their switch reads hold no paint. EXACT. */
// @two-way src/pages/profile/Profile.switchHold.test.tsx:stale NOT_RENDERED entry
const NOT_RENDERED: Record<string, string> = {
  // Board 18 (2026-10-20): the landing is YouCard + YourActivity + YouMenu. The menu groups are read by
  // You › Settings (SettingsTab), and SettingsGroup by /jobs/settings; neither paints on the landing.
  "useProfileLandingDerived.tsx": "read by You › Settings (board 52), not the landing",
  "SettingsSection.tsx": "SettingsGroup is /jobs/settings' list; the landing no longer renders it",
  // QuotesEntryRow.tsx was here until 2026-10-19: quotes moved into Post a job and the file was deleted
  // (src/components/quotes/quotesMenuLink.test.tsx pins it gone).
};

describe("the Profile landing waits for its switches (Q1894)", () => {
  it("keeps the skeleton until EVERY switch answers, then paints the landing", async () => {
    renderLanding();
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(screen.queryByTestId("skeleton")).toBeTruthy();
    expect(screen.queryByTestId("landing")).toBeNull();
    // Every read starts with the page, not with the landing.
    // 2026-10-19: Declutter, Shops and Homes left the landing for the dock (design-small) and
    // Quotes moved into Post a job. 2026-10-20 (board 18): the activity tiles read Declutter, Shops and Homes.
    // ONE batched read for every switch (nightly-red #2601), and it covers them.
    expect([...switches.pending.keys()]).toEqual(["(batch)"]);
    expect(switches.pending.get("(batch)")?.keys).toContain("declutter");
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(screen.queryByTestId("landing"), "painted before the section switches answered").toBeNull();
    await answer("declutter", false);
    expect(await screen.findByTestId("landing")).toBeTruthy();
    expect(screen.queryByTestId("skeleton")).toBeNull();
  });

  it("an error is an answer: the landing paints", async () => {
    switches.mode = "error";
    renderLanding();
    expect(await screen.findByTestId("landing")).toBeTruthy();
  });

  it("never waits more than 1.5 s for a read that hangs", async () => {
    renderLanding();
    await act(async () => { await vi.advanceTimersByTimeAsync(1400); });
    expect(screen.queryByTestId("landing")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(screen.queryByTestId("landing")).toBeTruthy();
  });

  it("NOT_RENDERED is exact: each file is still in profileLanding/ and the landing renders none of them", () => {
    const landing = blankComments(readFileSync(resolve(__dirname, "../../components/profile/ProfileLanding.tsx"), "utf8"));
    const dir = readdirSync(resolve(__dirname, "../../components/profile/profileLanding"));
    for (const f of Object.keys(NOT_RENDERED)) {
      expect(dir, `stale NOT_RENDERED entry ${f} — remove it`).toContain(f);
      expect(landing).not.toMatch(new RegExp(`<${f.replace(/\.tsx?$/, "")}[\\s/>]`));
    }
  });

  it("every switch the landing's own files read is one Profile.tsx holds (inventory from source)", () => {
    const root = resolve(__dirname, "../../components/profile");
    const files = [
      resolve(root, "ProfileLanding.tsx"),
      ...readdirSync(resolve(root, "profileLanding"))
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !NOT_RENDERED[f])
        .map((f) => resolve(root, "profileLanding", f)),
      // YourActivity's tiles read the section switches through useSectionTabs (board 18).
      resolve(__dirname, "../../components/mobileNav/useSectionTabs.ts"),
    ];
    const read = new Set<string>();
    for (const f of files) {
      for (const m of blankComments(readFileSync(f, "utf8")).matchAll(/\buseFeature(?:Status)?\s*\(\s*"([a-z_]+)"\s*\)/g)) read.add(m[1]);
    }
    // FLOOR 1 -> 0 (2026-10-19): the landing reads only 'memberships' now (see NOT_RENDERED).
    expect(read.size, "found no useFeature reads in the landing: this guard has rotted").toBeGreaterThan(0);
    const profile = blankComments(readFileSync(resolve(__dirname, "Profile.tsx"), "utf8"));
    const held = new Set([...profile.matchAll(/\buseFeatureStatus\s*\(\s*"([a-z_]+)"\s*\)/g)].map((m) => m[1]));
    expect([...read].filter((k) => !held.has(k)), "a landing row gated on a switch Profile.tsx does not wait for").toEqual([]);
  });
});
