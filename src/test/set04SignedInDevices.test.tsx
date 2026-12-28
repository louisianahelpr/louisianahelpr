/**
 * SET-04 (settings audit 12-27): "Where you're logged in" listed past log-ins, so a stranger's phone stayed there after
 * Log out of all devices. It lists the live log-ins now (public.my_signed_in_devices, proved in PGlite:
 * set08NoticeSwitchesAgree.pglite.mjs). While that function is not deployed it says "Recent log-ins" instead.
 *
 * Red before (origin/main 06372e872f): the hook read login_history and never called the function.
 *
 * @mutate src/components/profile/securitySessions.ts |   if (!now.error) return { live: true, | if (false) return { live: true,
 * @mutate src/components/profile/securitySessions.ts |   return { live: false, groups: |   return { live: true, groups:
 * @mutate src/components/profile/SecurityTab.tsx | t(sessionsLive ? "sec.whereLoggedIn" : "sec.recentLogins") | t("sec.whereLoggedIn")
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { esAccount } from "@/lib/i18n/esAccount";
import { sessionSeenInLang, sessionSeenWords } from "@/components/profile/sessionSeenWords";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130 Safari/537.36";
let live: unknown;
let history: unknown[] = [];
const from = vi.fn(() => ({ select: () => ({ order: () => ({ limit: async () => ({ data: history, error: null }) }) }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => live, from: () => from() } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const { useSecuritySessions } = await import("@/components/profile/securitySessions");

const read = async () => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSecuritySessions(), { wrapper });
  await waitFor(() => expect(result.current.sessionsLoading).toBe(false));
  return result.current;
};
beforeEach(() => { history = []; from.mockClear(); });

describe("SET-04", () => {
  it("lists the live log-ins, this one first, one row per device, with its last use", async () => {
    live = { data: [
      { user_agent: IPHONE, ip_address: "10.0.0.1", last_used_at: "2026-12-27T10:00:00Z", is_this_device: false },
      { user_agent: MAC, ip_address: "10.0.0.2", last_used_at: "2026-12-20T10:00:00Z", is_this_device: true },
      { user_agent: IPHONE, ip_address: "10.0.0.1", last_used_at: "2026-12-26T10:00:00Z", is_this_device: false },
    ], error: null };
    const r = await read();
    expect(r.sessionsLive).toBe(true);
    expect(r.sessionGroups.map((g) => [g.label, g.isThisDevice, g.lastSeenAt])).toEqual([
      ["Mac · Chrome", true, "2026-12-20T10:00:00Z"],
      ["iPhone · Safari", false, "2026-12-27T10:00:00Z"],
    ]);
    expect(from, "past log-ins are not read").not.toHaveBeenCalled();
  });

  it("before the function is deployed: past log-ins, and the card says that is what they are", async () => {
    live = { data: null, error: { code: "PGRST202", message: "Could not find the function public.my_signed_in_devices" } };
    history = [{ id: "1", created_at: "2026-12-20T10:00:00Z", ip_address: null, user_agent: IPHONE }];
    const r = await read();
    expect(r.sessionsLive).toBe(false);
    expect(r.sessionGroups).toHaveLength(1);
    const words = sessionSeenWords({ isThisDevice: false, lastSeenAt: "2026-12-20T10:00:00Z", now: Date.parse("2026-12-30T10:00:00Z"), loggedIn: true });
    expect(words).toBe("Logged in Dec 20");
    expect(sessionSeenInLang(words, "es")).toBe("Logged in Dec 20"); // through sec.seen.loggedIn (English here: Spanish isn't loaded)
    expect(esAccount["sec.seen.loggedIn" as keyof typeof esAccount]).toBe("Inició sesión {when}");
    expect(readFileSync("src/components/profile/SecurityTab.tsx", "utf8")).toContain('t(sessionsLive ? "sec.whereLoggedIn" : "sec.recentLogins")');
  });

  it("any other failure says it couldn't load, never an old list", async () => {
    live = { data: null, error: { code: "57014", message: "timeout" } };
    history = [{ id: "1", created_at: "2026-12-20T10:00:00Z", ip_address: null, user_agent: IPHONE }];
    const r = await read();
    expect(r.sessionsFetchFailed).toBe(true);
    expect(r.sessionGroups).toEqual([]);
  });
});
