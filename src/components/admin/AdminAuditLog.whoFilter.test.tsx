/**
 * NOID-23 (admin audit: "no filters"): the audit log can be read by who acted, and each chip states its count.
 * ADM-04 (audit 2026-12-27): it showed 1 entry of 2,123, because it read the newest 200 rows and then dropped the test
 * ones, with no way to an older one. The server leaves tests out, counts and pages (admin_audit_entries; proof in
 * src/test/pglite/adminAudit1227.pglite.mjs), and the CSV holds every entry, not the page on screen.
 *
 * @mutate src/components/admin/AdminAuditLog.tsx | onClick={() => { setWho(value); setPage(0); }} | onClick={() => setWho(value)}
 * @mutate src/components/admin/AdminAuditLog.tsx | fetchAuditLog({ who, includeTest: showTest, page }) | fetchAuditLog({ who, includeTest: showTest, page: 0 })
 * @mutate src/components/admin/AdminAuditLog.tsx | total === null \|\| (page + 1) * AUDIT_PAGE < total | false
 * @mutate src/components/admin/adminLogReads.ts | if (counts && out.length >= counts[who]) return out; | return out;
 * @mutate src/components/admin/adminLogReads.ts | if (!counts \|\| rows.length === 0) throw new Error("The whole log could not be read."); | if (!counts \|\| rows.length === 0) return out;
 * @mutate src/components/admin/AdminAuditLog.tsx | meta: { persist: false }, | meta: {},
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ADMIN = "11111111-0000-0000-0000-000000000001";
type Row = { id: string; admin_id: string | null; action: string; target_type: string; target_id: string; details: null; created_at: string; admin_full_name: string | null };
/** lost: rows the server counts but can't hand over. old: the database before admin_audit_entries. */
const server = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], calls: [] as Record<string, unknown>[], lost: 0, old: false }));
const saved = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string, args: { p_who: string; p_offset: number; p_limit: number; p_include_test: boolean }) => {
      if (fn === "admin_test_user_ids") return { data: [], error: null };
      if (server.old) return { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_audit_entries", hint: null } };
      if (fn !== "admin_audit_entries") return { data: null, error: { message: `unexpected ${fn}` } };
      server.calls.push(args);
      const people = server.rows.filter((r) => r.admin_id);
      const automatic = server.rows.filter((r) => !r.admin_id);
      const fit = args.p_who === "people" ? people : args.p_who === "automatic" ? automatic : server.rows;
      return { data: { all: server.rows.length + server.lost, people: people.length, automatic: automatic.length, rows: fit.slice(args.p_offset, args.p_offset + args.p_limit) }, error: null };
    },
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const k of ["select", "order", "in", "eq"]) q[k] = () => q;
      q.range = async (from: number, to: number) => ({ data: server.rows.slice(from, to + 1), error: null });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "profiles" ? [] : server.rows, error: null }).then(ok);
      return q;
    },
  },
}));
vi.mock("@/lib/fileExport", () => ({ saveOrShareFile: (...a: unknown[]) => saved(...a) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import AdminAuditLog from "./AdminAuditLog";
import { fetchWholeAuditLog } from "./adminLogReads";

const row = (n: number, byAdmin: boolean): Row => ({
  id: `r${n}`, admin_id: byAdmin ? ADMIN : null, action: byAdmin ? "ban_user" : "set_feature_switch", target_type: "x", target_id: `t${n}`,
  details: null, created_at: "2026-10-30T10:00:00Z", admin_full_name: byAdmin ? "Camille Boudreaux" : null,
});
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminAuditLog /></QueryClientProvider>);
const shown = () => screen.queryAllByText(/^(Ban User|Set Feature Switch)$/i).length;
beforeEach(() => { server.calls = []; server.lost = 0; server.old = false; saved.mockReset(); });

describe("NOID-23: the audit log filters by who acted", () => {
  it("All, By an admin, Automatic: each with its count, each showing only its rows", async () => {
    server.rows = [row(1, true), row(2, false), row(3, false)];
    show();
    await waitFor(() => expect(screen.getByRole("button", { name: "All (3)" })).toBeTruthy());
    expect(shown()).toBe(3);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "By an admin (1)" })); });
    await waitFor(() => expect(shown()).toBe(1));
    expect(screen.getByRole("button", { name: "By an admin (1)" }).getAttribute("aria-pressed")).toBe("true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Automatic (2)" })); });
    await waitFor(() => expect(shown()).toBe(2));
  });
});

describe("ADM-04: the whole log can be read", () => {
  beforeEach(() => { server.rows = Array.from({ length: 2123 }, (_, i) => row(i, i % 2 === 0)); });

  it("says how many there are, and Older reaches the next page; a new filter starts at its first", async () => {
    show();
    expect(await screen.findByText("1 to 200 of 2,123, newest first.")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Older" })); });
    expect(await screen.findByText("201 to 400 of 2,123, newest first.")).toBeTruthy();
    expect(server.calls[server.calls.length - 1]).toMatchObject({ p_offset: 200, p_include_test: false });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^By an admin/ })); });
    expect(await screen.findByText("1 to 200 of 1,062, newest first.")).toBeTruthy();
  }, 20000);

  it("Export CSV holds every entry", async () => {
    show();
    await screen.findByText("1 to 200 of 2,123, newest first.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Export CSV" })); });
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const text = await new Promise<string>((done) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.readAsText((saved.mock.calls[0][0] as { blob: Blob }).blob);
    });
    expect(text.split("\n")).toHaveLength(2124);
  }, 20000);

  it("a log that can't be read to its end throws: never a short file that looks whole", async () => {
    server.lost = 40;
    await expect(fetchWholeAuditLog("all", false)).rejects.toThrow(/whole log/);
    server.lost = 0;
    server.old = true;
    await expect(fetchWholeAuditLog("all", false)).rejects.toThrow(/whole log/);
    server.rows = server.rows.slice(0, 12);
    expect(await fetchWholeAuditLog("all", false)).toHaveLength(12);
  });

  it("is never kept on the device", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><AdminAuditLog /></QueryClientProvider>);
    await screen.findByText("1 to 200 of 2,123, newest first.");
    expect(qc.getQueryCache().getAll().filter((q) => q.queryKey[0] === "admin-audit-log").map((q) => q.meta?.persist)).toEqual([false]);
  });
});
