/**
 * Money's earnings read asks for everything at once (e2e-journeys 51782713182, 2026-12-25: on a slow phone the page
 * was still on its skeleton after 15 s, in both browsers). The crew roster was read first and the jobs only after it
 * answered, so every member waited for two round trips in a row, though almost nobody has a crew job. The roster is
 * now read beside the jobs; only a member with a crew job their own read missed pays for one more.
 *
 * @mutate src/hooks/useProfileTabData.ts |       const [rosterRes, jobsRes, tipsRes] = await Promise.all([ |       await supabase.from("group_job_helpers").select("job_id").eq("helper_id", id); const [rosterRes, jobsRes, tipsRes] = await Promise.all([
 * @mutate src/hooks/useProfileTabData.ts | const crew = crewIds.length ? | const crew = false ?
 * @mutate src/hooks/useProfileTabData.ts | .filter((jobId) => !own.some((j) => j.id === jobId)); | ;
 */
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

type Answer = { data: unknown; error: null | { message: string } };
const h = vi.hoisted(() => ({ asked: [] as Array<{ what: string; answer: (a: { data: unknown; error: null | { message: string } }) => void }> }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const filters: string[] = [];
      const c: Record<string, unknown> = {};
      for (const k of ["select", "eq", "neq", "order", "or"]) c[k] = () => c;
      c.in = (col: string, ids: string[]) => {
        filters.push(`${col} in ${ids.join(",")}`);
        return c;
      };
      c.then = (ok: (v: Answer) => unknown, no: (e: unknown) => unknown) =>
        new Promise<Answer>((answer) => h.asked.push({ what: [table, ...filters].join(" "), answer })).then(ok, no);
      return c;
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { useProfileEarnings } from "@/hooks/useProfileTabData";

const job = (id: string, created_at: string) => ({ id, created_at, status: "completed" });
const reply = (what: string, data: unknown) => {
  const i = h.asked.findIndex((a) => a.what === what);
  expect(i, `never asked for ${what}; asked: ${h.asked.map((a) => a.what).join(" | ")}`).toBeGreaterThan(-1);
  h.asked.splice(i, 1)[0].answer({ data, error: null });
};

function run() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useProfileEarnings("me", true), { wrapper });
}

beforeEach(() => {
  h.asked = [];
});

describe("Money's earnings read", () => {
  it("asks for the roster, the jobs and the tips together, and needs nothing more", async () => {
    const { result } = run();
    await waitFor(() => expect(h.asked.map((a) => a.what).sort()).toEqual(["group_job_helpers", "jobs", "tips"]));
    reply("group_job_helpers", []);
    reply("jobs", [job("a", "2026-12-01T00:00:00Z")]);
    reply("tips", [{ id: "t", job_id: "a" }, { id: "x", job_id: "gone" }]);
    await waitFor(() => expect(result.current.data?.jobs.map((j) => j.id)).toEqual(["a"]));
    expect(result.current.data?.tips.map((t) => t.id)).toEqual(["t"]);
    expect(h.asked).toEqual([]);
  });

  it("a crew job that names somebody else as its lead is still counted, once, newest first", async () => {
    const { result } = run();
    await waitFor(() => expect(h.asked).toHaveLength(3));
    reply("group_job_helpers", [{ job_id: "a" }, { job_id: "crew" }, { job_id: "crew" }]);
    reply("jobs", [job("b", "2026-12-20T00:00:00Z"), job("a", "2026-12-01T00:00:00Z")]);
    reply("tips", []);
    await waitFor(() => expect(h.asked.map((a) => a.what)).toEqual(["jobs id in crew"]));
    reply("jobs id in crew", [job("crew", "2026-12-10T00:00:00Z")]);
    await waitFor(() => expect(result.current.data?.jobs.map((j) => j.id)).toEqual(["b", "crew", "a"]));
  });

  it("a roster that cannot be read is an error, never a smaller total", async () => {
    const { result } = run();
    await waitFor(() => expect(h.asked).toHaveLength(3));
    h.asked.splice(h.asked.findIndex((a) => a.what === "group_job_helpers"), 1)[0].answer({ data: null, error: { message: "down" } });
    reply("jobs", []);
    reply("tips", []);
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
