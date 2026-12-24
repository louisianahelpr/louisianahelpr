/**
 * Q5-145 FTU-0257: Stripe's boost return lands on /home. The poster is taken on
 * to the job in Jobs › Posted, the toasts no longer name "My Posts", and a
 * deliberate cancel at Stripe gets a neutral toast, not a red error.
 * @mutate src/pages/home/useBoostReturn.ts | if (goToJob) navigate(`/posts?job=${jobId}`, { replace: true }); |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useBoostReturn } from "@/pages/home/useBoostReturn";
import { enHome } from "@/lib/i18n/enHome";
import { esHome } from "@/lib/i18n/esHome";

const JOB = "10000000-0000-4000-8000-000000000001";
const POSTER = "20000000-0000-4000-8000-000000000002";

let row: { data: unknown; error: unknown } = { data: null, error: null };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => row }) }) }) },
}));
const plain = vi.fn();
const success = vi.fn();
const error = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign((...a: unknown[]) => plain(...a), {
    success: (...a: unknown[]) => success(...a),
    error: (...a: unknown[]) => error(...a),
  }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

function run(search: string) {
  const setSearchParams = vi.fn();
  const navigate = vi.fn();
  renderHook(() => useBoostReturn({ userId: POSTER, searchParams: new URLSearchParams(search), setSearchParams, navigate }));
  return { setSearchParams, navigate };
}

describe("Q5-145 boost return", () => {
  beforeEach(() => {
    plain.mockReset(); success.mockReset(); error.mockReset();
    row = { data: { customer_id: POSTER, boost_expires_at: new Date(Date.now() + 3600e3).toISOString() }, error: null };
  });

  it("FTU-0257 a paid boost takes the poster to the job in Jobs › Posted", async () => {
    const { navigate } = run(`boosted=${JOB}`);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/posts?job=${JOB}`, { replace: true }));
    expect(success).toHaveBeenCalledWith(enHome["home.boost.live"].replace("{hours}", "24"), expect.anything());
  });

  it("FTU-0257 a cancel at Stripe is a neutral toast and also goes to the job", async () => {
    const { navigate } = run(`boost_cancelled=${JOB}`);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/posts?job=${JOB}`, { replace: true }));
    expect(error).not.toHaveBeenCalled();
    expect(plain).toHaveBeenCalledWith(enHome["home.boost.cancelled"]);
  });

  it("FTU-0257 a failed read names Jobs › Posted, not My Posts, and stays put", async () => {
    row = { data: null, error: { message: "boom" } };
    const { navigate, setSearchParams } = run(`boosted=${JOB}`);
    await waitFor(() => expect(setSearchParams).toHaveBeenCalled());
    expect(error).toHaveBeenCalledWith(expect.stringContaining("Jobs › Posted"));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("FTU-0257 boost toasts read plain in English and Spanish (no My Posts, no em dash)", () => {
    const src = readFileSync("src/pages/home/useBoostReturn.ts", "utf8");
    expect(src).not.toMatch(/toast[^(]*\(\s*"[^"]*My Posts/);
    for (const dict of [enHome, esHome] as Record<string, string>[]) {
      const lines = Object.entries(dict).filter(([k]) => k.startsWith("home.boost."));
      expect(lines.length).toBe(6);
      for (const [, v] of lines) {
        expect(v).not.toMatch(/—|My Posts/);
      }
    }
  });
});
