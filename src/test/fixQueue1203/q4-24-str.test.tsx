/**
 * Fix queue 1203, Q4-24, Host automation (/profile?tab=str_settings).
 *
 * FTU-0636: Sync now re-reads the Ready to post card on the same screen (it waited out a 60 s staleTime).
 * FTU-0635: a connected calendar can be edited in place (Edit, and Fix link on a failed sync), saved on that row
 * only, then synced again; the off-state card says how to turn cleaning jobs on.
 *
 * @mutate src/pages/profile/StrSettings.tsx |       // FTU-0636: checkouts the sync imported show in Ready to post now, not after its 60 s staleTime.\n      queryClient.invalidateQueries({ queryKey: ["str-ready-turnovers"] }); |
 * @mutate src/pages/profile/StrSettings.tsx |         .eq("id", id)\n        .select("id"); |         .select("id");
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  connections: [] as unknown[],
  eventReads: 0,
  updates: [] as { payload: Record<string, unknown>; eq: [string, unknown][] }[],
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "host-1" }, profile: null, loading: false }),
}));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (rows: () => unknown[], onRead?: () => void) => {
    const b: Record<string, unknown> = {
      select: () => b,
      eq: () => b,
      gte: () => b,
      order: () => b,
      limit: () => b,
      then: (resolve: (v: unknown) => unknown) => { onRead?.(); return resolve({ data: rows(), error: null }); },
    };
    return b;
  };
  const connections = () => {
    const b = builder(() => state.connections) as Record<string, unknown>;
    b.update = (payload: Record<string, unknown>) => {
      const rec = { payload, eq: [] as [string, unknown][] };
      state.updates.push(rec);
      const u: Record<string, unknown> = {
        eq: (c: string, v: unknown) => { rec.eq.push([c, v]); return u; },
        select: () => u,
        then: (resolve: (v: unknown) => unknown) => resolve({ data: rec.eq.length ? [{ id: "conn-1" }] : [], error: null }),
      };
      return u;
    };
    return b;
  };
  return {
    supabase: {
      from: (t: string) =>
        t === "str_calendar_connections"
          ? connections()
          : t === "str_processed_events"
            ? builder(() => [], () => { state.eventReads += 1; })
            : builder(() => []),
      auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
});

const StrSettings = (await import("@/pages/profile/StrSettings")).default;

const base = {
  id: "conn-1",
  user_id: "host-1",
  platform: "airbnb",
  ical_url: "https://example.com/cal.ics",
  property_name: "Bayou Cottage",
  property_address: null,
  auto_create_cleaning: true,
  cleaning_budget: 80,
  cleaning_notes: null,
  is_active: true,
  last_synced_at: null,
  last_sync_error: null,
  created_at: "2026-10-01T00:00:00Z",
};

const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ results: [{ turnovers_imported: 1 }] }) }));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <StrSettings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q4-24 Host automation", () => {
  beforeEach(() => {
    state.connections = [base];
    state.eventReads = 0;
    state.updates = [];
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("FTU-0636: Sync now re-reads Ready to post on the same screen", async () => {
    renderPage();
    const sync = await screen.findByRole("button", { name: /Sync now/ });
    await waitFor(() => expect(state.eventReads).toBeGreaterThan(0));
    const before = state.eventReads;
    fireEvent.click(sync);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(state.eventReads).toBeGreaterThan(before));
  });

  it("FTU-0635: Fix link opens the calendar filled in with the link field focused, and saves that row, then syncs it", async () => {
    state.connections = [{ ...base, last_sync_error: "Feed returned 404" }];
    renderPage();
    expect(await screen.findByText("Sync failed")).toBeTruthy();
    expect(screen.queryByText(/reconnect\?/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fix link" }));
    const url = document.getElementById("ical-url") as HTMLInputElement;
    expect(url.value).toBe("https://example.com/cal.ics");
    expect(document.activeElement).toBe(url);
    expect((document.getElementById("str-property-name") as HTMLInputElement).value).toBe("Bayou Cottage");
    fireEvent.change(url, { target: { value: "https://example.com/fixed.ics" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(state.updates).toHaveLength(1));
    expect(state.updates[0].payload).toMatchObject({ ical_url: "https://example.com/fixed.ics", property_name: "Bayou Cottage", cleaning_budget: 80 });
    expect(state.updates[0].eq).toEqual([["id", "conn-1"]]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const calls = fetchMock.mock.calls as unknown as [string, { body: string }][];
    expect(JSON.parse(calls[0][1].body)).toEqual({ connection_id: "conn-1" });
  });

  it("FTU-0635: every card has Edit, and the off state says to turn cleaning jobs on there", async () => {
    state.connections = [{ ...base, auto_create_cleaning: false }];
    renderPage();
    expect(await screen.findByText("No cleaning jobs from this calendar. Turn on “Draft a cleaning job” in Edit.")).toBeTruthy();
    expect(screen.queryByText(/Reconnect the calendar/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText("Edit calendar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(screen.queryByText("Edit calendar")).toBeNull();
  });
});
