/**
 * SPQ-02 (2026-12-30): a guest's cold /u/<handle> asks for the page from the entry's own chunk, and fetchPublicProfile
 * takes the answer once. This pins who it reads for (no stored session at all), what it asks, and what it never hands over.
 *
 * @mutate src/boot/publicProfileRead.ts | \|\| anyStoredSession()) return; | ) return;
 * @mutate src/boot/publicProfileRead.ts | (r.ok ? { handle | (r ? { handle
 * @mutate src/boot/publicProfileRead.ts | body: JSON.stringify({ p_handle: handle }) | body: JSON.stringify({ handle })
 * @mutate src/boot/publicProfileRead.ts | startPublicProfileRead(location.pathname); | void 0;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeProfilePage, takeProfileSectionsOpen, takeProfileSwitches } from "@/lib/profileBootPrefetch";
import { HANDLE_PATTERN } from "@/lib/profileLink/api";
import { HANDLE_IN_PATH, startPublicProfileRead } from "./publicProfileRead";

const PAGE = { handle: "pat-b", name: "Pat" };
let calls: { url: string; init: RequestInit }[] = [];
const answer = (r: { ok: boolean; json: () => Promise<unknown> }) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return r; }));

beforeEach(() => {
  calls = [];
  vi.stubEnv("VITE_SUPABASE_URL", "https://db.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "pk");
  answer({ ok: true, json: async () => PAGE });
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete (window as unknown as Record<string, unknown>).__lhProfilePrefetch;
  window.history.replaceState(null, "", "/");
});

describe("a guest's /u/<handle> read starts beside the page's code", () => {
  it("asks once as the anonymous role, and hands the page over once, for that handle only", async () => {
    startPublicProfileRead("/u/Pat-B/");
    expect(calls.map((c) => c.url)).toEqual(["https://db.test/rest/v1/rpc/public_profile_by_handle"]);
    expect(calls[0].init.body).toBe('{"p_handle":"pat-b"}');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer pk");
    expect(await takeProfilePage("someone-else")).toBeNull();
    expect(await takeProfilePage("pat-b")).toEqual({ data: PAGE });
    expect(await takeProfilePage("pat-b")).toBeNull();
  });

  it("hands over nothing else: no member's switches, no open sections", async () => {
    startPublicProfileRead("/u/pat-b");
    expect(await takeProfileSwitches("member-1")).toBeNull();
    expect(await takeProfileSectionsOpen()).toBeNull();
  });

  it("asks nothing with any stored session, or on another path", () => {
    localStorage.setItem("sb-test-auth-token", "{}");
    startPublicProfileRead("/u/pat-b");
    localStorage.clear();
    for (const p of ["/u", "/u/", "/u/a/b", "/user/pat", "/u/-pat", "/u/pat--b", "/u/ab"]) startPublicProfileRead(p);
    expect(calls).toEqual([]);
  });

  it("a refusal or a dropped connection hands nothing over", async () => {
    answer({ ok: false, json: async () => ({ message: "no" }) });
    startPublicProfileRead("/u/pat-b");
    expect(await takeProfilePage("pat-b")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    startPublicProfileRead("/u/pat-b");
    expect(await takeProfilePage("pat-b")).toBeNull();
  });

  it("reads the same handles the page does", () => {
    expect(HANDLE_IN_PATH.source).toBe(`^\\/u\\/(${HANDLE_PATTERN.source.slice(1, -1)})\\/?$`);
  });

  it("pathPageRoute starts it on /u/<handle>", async () => {
    vi.doMock("@/pages/u/PublicProfilePage", () => ({ default: () => null }));
    window.history.replaceState(null, "", "/u/pat-b");
    vi.resetModules();
    await import("./pathPageRoute");
    await vi.waitFor(() => expect(calls.length).toBe(1));
  });
});
