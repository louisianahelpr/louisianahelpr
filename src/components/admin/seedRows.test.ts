/**
 * Owner 2026-11-04 ("nothing test account should show on any real admin stuff"): withoutTestPeople drops every
 * row that names a test (is_seed) account, keeps the rest, and throws on a failed read (never shows rows untagged).
 * Inventory guard: src/components/admin/adminReadsDropTestRows.test.ts.
 *
 * @mutate src/components/admin/seedRows.ts |   return rows.filter((r) => !people(r).some((id) => !!id && seed.has(id))); |   return rows;
 * DEC-586: the test-account answer comes from admin_test_user_ids (is_test_subject: is_seed, test_accounts, fixture
 * emails); profiles.is_seed only while that RPC is not deployed (PGRST202).
 * @mutate src/components/admin/seedRows.ts |   if (!isMissingRpcNamed(res.error, "admin_test_user_ids")) return new Set((unwrap(res) ?? []).map(String)); |   void res;
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const seedIds = vi.fn<() => Promise<{ data: { user_id: string }[] | null; error: { message: string } | null }>>();
const testIds = vi.fn<(fn: string, args: unknown) => Promise<{ data: string[] | null; error: { message: string; code?: string } | null }>>();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => testIds(fn, args),
    from: () => ({ select: () => ({ in: () => ({ eq: () => seedIds() }) }) }),
  },
}));

import { fetchSeedUserIds, withoutTestPeople } from "@/components/admin/seedRows";

// Until a test says otherwise the RPC is "not deployed", so the profiles.is_seed read answers.
beforeEach(() => {
  seedIds.mockReset();
  testIds.mockReset();
  testIds.mockResolvedValue({ data: null, error: { message: "not found", code: "PGRST202" } });
});

describe("fetchSeedUserIds (DEC-586)", () => {
  it("asks admin_test_user_ids, so a test account NOT marked is_seed is a test account too", async () => {
    testIds.mockResolvedValue({ data: ["listed-1", "mailinator-1"], error: null });
    const out = await fetchSeedUserIds(["real-1", "listed-1", "mailinator-1", "listed-1", null]);
    expect([...out].sort()).toEqual(["listed-1", "mailinator-1"]);
    expect(testIds).toHaveBeenCalledWith("admin_test_user_ids", { p_user_ids: ["real-1", "listed-1", "mailinator-1"] });
    expect(seedIds).not.toHaveBeenCalled();
  });
  it("a failed RPC throws (never reads as all-real); only PGRST202 falls back to is_seed", async () => {
    testIds.mockResolvedValue({ data: null, error: { message: "boom", code: "XX000" } });
    await expect(fetchSeedUserIds(["a"])).rejects.toThrow();
    testIds.mockResolvedValue({ data: null, error: { message: "not found", code: "PGRST202" } });
    seedIds.mockResolvedValue({ data: [{ user_id: "a" }], error: null });
    expect([...(await fetchSeedUserIds(["a", "b"]))]).toEqual(["a"]);
  });
});

describe("withoutTestPeople", () => {
  const rows = [
    { id: "a", poster: "real-1", helpr: "real-2" },
    { id: "b", poster: "seed-1", helpr: "real-2" },
    { id: "c", poster: "real-1", helpr: "seed-2" },
    { id: "d", poster: null, helpr: "real-3" },
  ];
  it("drops every row that names a test account on either side", async () => {
    seedIds.mockResolvedValue({ data: [{ user_id: "seed-1" }, { user_id: "seed-2" }], error: null });
    const out = await withoutTestPeople(rows, (r) => [r.poster, r.helpr]);
    expect(out.map((r) => r.id)).toEqual(["a", "d"]);
  });
  it("keeps every row when nobody is a test account, and asks nothing for an empty list", async () => {
    seedIds.mockResolvedValue({ data: [], error: null });
    expect((await withoutTestPeople(rows, (r) => [r.poster, r.helpr])).length).toBe(4);
    expect(await withoutTestPeople([], () => ["x"])).toEqual([]);
    expect(seedIds).toHaveBeenCalledTimes(1);
  });
  it("throws on a failed read", async () => {
    seedIds.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(withoutTestPeople(rows, (r) => [r.poster])).rejects.toThrow();
  });
});
