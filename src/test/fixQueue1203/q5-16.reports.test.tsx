/**
 * Fix queue 12-03, Q5-16, DEC-600: the Reports queue. A Wanted post held by the automatic check has no reporter, so
 * "Message Reporter" is gone (it used to sit there disabled with "This account no longer exists"); a report with a real
 * reporter still has it. Declutter listings and Wanted posts wear the Package icon the Declutter admin tab uses.
 *
 * @mutate src/components/admin/AdminReports.tsx |                     {!(report.reported_type === WANTED_REPORT && !report.reporter_id) && ( |                     {true && (
 * @mutate src/components/admin/adminReports/reportRowBits.tsx |   if (type === LISTING_REPORT \|\| type === WANTED_REPORT) return <Package className="w-4 h-4" />; |   if (false) return null;
 */
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, rpc: {} as Record<string, unknown[]> }));

vi.mock("@/integrations/supabase/client", () => {
  const CHAIN = ["select", "eq", "neq", "in", "is", "not", "or", "order", "gte", "lte", "gt", "lt", "ilike", "match", "filter", "contains", "range", "limit"];
  const builder = (rows: unknown[]) => {
    const b: Record<string, unknown> = {};
    for (const m of CHAIN) b[m] = () => b;
    b.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
    b.single = async () => ({ data: rows[0] ?? null, error: null });
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null, count: rows.length }).then(res, rej);
    return b;
  };
  return {
    supabase: {
      from: (t: string) => builder(db.tables[t] ?? []),
      rpc: async (name: string) => ({ data: db.rpc[name] ?? [], error: null }),
      functions: { invoke: async () => ({ data: {}, error: null }) },
      auth: {
        getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }),
        getSession: async () => ({ data: { session: null }, error: null }),
      },
      channel: () => { const ch = { on: () => ch, subscribe: () => ch }; return ch; },
      removeChannel: () => undefined,
    },
  };
});
vi.mock("@/components/UserAvatar", () => ({ default: () => null, UserAvatar: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import AdminReports from "@/components/admin/AdminReports";
import { typeIcon } from "@/components/admin/adminReports/reportRowBits";

const PAST = "2026-10-30T12:00:00Z";
const report = (reporter_id: string | null) => ({
  id: "r-1", reporter_id, reported_id: "w-1", reported_type: "declutter_wanted", reason: "spam",
  description: "Asks people to pay off the app.", status: "pending", created_at: PAST, updated_at: PAST,
  assigned_to: null, resolution_notes: null,
});

function mount() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><AdminReports /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  db.tables = {
    profiles: [
      { user_id: "u-1", full_name: "Clementine Arceneaux", email: "clem@example.com" },
      { user_id: "u-2", full_name: "Hank Broussard", email: "hank@example.com" },
    ],
  };
  db.rpc = {
    declutter_admin_reported_wanted: [{
      wanted_id: "w-1", what: "Looking for a crib in Lafayette", poster_id: "u-1", status: "open",
      removed: false, is_seed: false, photo_paths: [], photos_held: [],
    }],
  };
});

describe("Q5-16 Reports queue", () => {
  it("DEC-600: an automatic check (no reporter) has no Message Reporter button", async () => {
    db.tables.reports = [report(null)];
    mount();
    await screen.findByText("Looking for a crib in Lafayette");
    expect(screen.queryByRole("button", { name: /Message Reporter/ })).toBeNull();
    expect(screen.queryByTitle("This account no longer exists")).toBeNull();
  });

  it("DEC-600: a report with a real reporter still offers it", async () => {
    db.tables.reports = [report("u-2")];
    mount();
    await screen.findByText("Looking for a crib in Lafayette");
    expect(await screen.findByRole("button", { name: /Message Hank/ })).toBeInTheDocument();
  });

  it("DEC-600: Declutter listings and Wanted posts get the Package icon, not the jobs one", () => {
    for (const type of ["declutter_item", "declutter_wanted"]) {
      const { container, unmount } = render(<>{typeIcon(type)}</>);
      expect(container.querySelector("svg.lucide-package"), type).not.toBeNull();
      expect(container.querySelector("svg.lucide-briefcase"), type).toBeNull();
      unmount();
    }
    const { container } = render(<>{typeIcon("job")}</>);
    expect(container.querySelector("svg.lucide-briefcase")).not.toBeNull();
  });
});
