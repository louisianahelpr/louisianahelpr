/**
 * JOB-211: hidden Jobs cards are kept on the account and work on Working too, not one browser's Posted list.
 *
 * @mutate src/pages/posts/hiddenCardsSync.ts |   if (readOwner(tab) === null) { |   if (readOwner(tab) !== userId) {
 * @mutate src/pages/posts/hiddenCardsSync.ts |       undo();\n |
 * @mutate src/components/job-card/postedHiddenCounts.ts | if (!hidden.has(a.job_id) | if (hidden.size >= 0
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as { user_id: string; job_id: string; jobs_list: string }[], fail: null as null | { code: string; message: string }, writes: [] as string[] }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError }) }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const eqs: Record<string, string> = {};
      let ids: string[] | null = null;
      let op: "select" | "delete" = "select";
      const mine = (r: Record<string, string>) => Object.entries(eqs).every(([k, v]) => r[k] === v) && (!ids || ids.includes(r.job_id));
      const q: Record<string, unknown> = {
        select: () => q, order: () => q, limit: () => q,
        delete: () => { op = "delete"; return q; },
        eq: (k: string, v: string) => { eqs[k] = v; return q; },
        in: (_k: string, v: string[]) => { ids = v; return q; },
        upsert: async (rows: typeof db.rows) => {
          if (db.fail) return { error: db.fail };
          for (const r of rows) { db.writes.push(`${r.user_id}:${r.jobs_list}:${r.job_id}`); db.rows.push(r); }
          return { error: null };
        },
        then: (ok: (v: unknown) => unknown) => {
          if (db.fail) return Promise.resolve({ data: null, error: db.fail }).then(ok);
          const hit = db.rows.filter(mine);
          if (op === "delete") db.rows = db.rows.filter((r) => !mine(r));
          return Promise.resolve({ data: hit, error: null }).then(ok);
        },
      };
      return q;
    },
  },
}));

import { useAccountHiddenCards } from "@/pages/posts/hiddenCardsSync";
import { workingCountsLessHidden } from "@/components/job-card/postedHiddenCounts";
import { workingCardCanHide } from "@/components/job-card/activityFilters";

const ids = (r: { current: { dismissed: ReadonlySet<string> } }) => [...r.current.dismissed].sort();

beforeEach(() => { localStorage.clear(); db.rows = []; db.fail = null; db.writes = []; toastError.mockClear(); });

describe("JOB-211: hidden cards follow the account", () => {
  it("a hide on one phone is there on the next, for that list only", async () => {
    const first = renderHook(() => useAccountHiddenCards("applied", "u1"));
    act(() => first.result.current.dismissIds(["j1"]));
    await waitFor(() => expect(db.rows).toEqual([{ user_id: "u1", job_id: "j1", jobs_list: "working" }]));
    first.unmount();
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage"));
    const next = renderHook(() => useAccountHiddenCards("applied", "u1"));
    await waitFor(() => expect(ids(next.result)).toEqual(["j1"]));
    const posted = renderHook(() => useAccountHiddenCards("posted", "u1"));
    await act(async () => { await Promise.resolve(); });
    expect(ids(posted.result)).toEqual([]);
  });

  it("ids hidden before this shipped go up once; another member on this phone never uploads them", async () => {
    localStorage.setItem("activity:dismissed:posted", JSON.stringify(["old"]));
    const a = renderHook(() => useAccountHiddenCards("posted", "u1"));
    await waitFor(() => expect(db.writes).toEqual(["u1:posted:old"]));
    await waitFor(() => expect(localStorage.getItem("activity:dismissed:owner:posted")).toBe("u1"));
    a.unmount();
    const b = renderHook(() => useAccountHiddenCards("posted", "u2"));
    await waitFor(() => expect(ids(b.result)).toEqual([]));
    expect(db.writes).toEqual(["u1:posted:old"]);
  });

  it("a refused save puts the card back and says so", async () => {
    const { result } = renderHook(() => useAccountHiddenCards("posted", "u1"));
    await waitFor(() => expect(localStorage.getItem("activity:dismissed:owner:posted")).toBe("u1"));
    db.fail = { code: "42501", message: "denied" };
    act(() => result.current.dismissIds(["j9"]));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't hide that. Check your connection and try again."));
    expect(ids(result)).toEqual([]);
  });

  it("before the table is live, a hide still works on this device", async () => {
    db.fail = { code: "PGRST205", message: "Could not find the table 'public.job_card_hidden' in the schema cache" };
    const { result } = renderHook(() => useAccountHiddenCards("posted", "u1"));
    act(() => result.current.dismissIds(["j1"]));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(ids(result)).toEqual(["j1"]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("Working: only finished or cancelled cards may hide, and a hidden one leaves the counts", () => {
    type App = Parameters<typeof workingCardCanHide>[0];
    const app = (job_id: string, status: string, job: object) => ({ id: `a-${job_id}`, job_id, status, job: { id: job_id, ...job } }) as unknown as App;
    const done = app("j1", "approved", { status: "cancelled", payment_status: "refunded" });
    const live = app("j2", "approved", { status: "in_progress", payment_status: "paid" });
    expect(workingCardCanHide(done)).toBe(true);
    expect(workingCardCanHide(live)).toBe(false);
    const counts = { all: 2, cancelled: 1 };
    expect(workingCountsLessHidden(counts, [done, live], new Set(["j1", "j2"]))).toMatchObject({ all: 1, cancelled: 0 });
  });
});
