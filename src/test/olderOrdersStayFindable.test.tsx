/**
 * DBU-01: a finished order older than 30 days is still findable. "Show older orders" reads it, and a link to one (Money >
 * Spent) opens it instead of saying "We couldn't find that order". Server half: src/test/pglite/dbu01OpenOrdersStay.pglite.mjs.
 *
 * @mutate src/components/declutter/useCartWithOlder.ts | enabled: !!cart.data && (asked \|\| missing) | enabled: false
 * @mutate src/components/declutter/useCartWithOlder.ts | settled: !!cart.data && (!missing \|\| older.isSuccess) | settled: !!cart.data
 * @mutate src/components/declutter/useCartWithOlder.ts | (asked \|\| l.order_id === linked) | asked
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const st = vi.hoisted(() => ({ older: vi.fn(), created: "2026-01-01T00:00:00Z" }));
const OLD = "11111111-2222-4333-8444-555555555555";
const OLD2 = "21111111-2222-4333-8444-555555555555";
const row = (id: string, order: string, side = "buyer") => ({ line_id: id, order_id: order, my_side: side, status: "paid", order_status: "handed_over" });
vi.mock("@/lib/declutter/api", () => ({ fetchMyCart: () => Promise.resolve([row("a", "99999999-2222-4333-8444-555555555555")]) }));
vi.mock("@/lib/declutter/olderOrders", () => ({ fetchMyOlderOrders: () => st.older() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1", created_at: st.created } }) }));

import { useCartWithOlder } from "@/components/declutter/useCartWithOlder";
import { OlderOrdersToggle } from "@/components/declutter/OlderOrdersToggle";

const wrap = (url: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}>{children}</MemoryRouter></QueryClientProvider>;
};
const ids = (d: { order_id: string | null }[] | undefined) => (d ?? []).map((l) => l.order_id);

beforeEach(() => { st.older.mockReset().mockResolvedValue([row("b", OLD), row("c", OLD2)]); st.created = "2026-01-01T00:00:00Z"; });

describe("DBU-01: older orders stay findable", () => {
  it("reads nothing older until it is asked for", async () => {
    const { result } = renderHook(() => useCartWithOlder(), { wrapper: wrap("/declutter?tab=buying") });
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(st.older).not.toHaveBeenCalled();
    expect(result.current.data).toHaveLength(1);
  });

  it("a link to an old order brings that order alone, and is not called missing before it was looked for", async () => {
    let answer: (v: unknown) => void = () => {};
    st.older.mockReturnValue(new Promise((r) => { answer = r; }));
    const { result } = renderHook(() => useCartWithOlder(), { wrapper: wrap(`/declutter?tab=buying&order=${OLD}`) });
    await waitFor(() => expect(st.older).toHaveBeenCalled());
    expect(result.current.settled).toBe(false);
    answer([row("b", OLD), row("c", OLD2)]);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(ids(result.current.data)).toContain(OLD);
    expect(ids(result.current.data)).not.toContain(OLD2);
  });

  it("Show older orders lists them all; a member with none is told so", async () => {
    const { result } = renderHook(() => useCartWithOlder(), { wrapper: wrap("/declutter?tab=buying&older=1") });
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    st.older.mockResolvedValue([]);
    render(<OlderOrdersToggle side="buyer" />, { wrapper: wrap("/declutter?tab=buying") });
    fireEvent.click(screen.getByRole("button", { name: "Show older orders" }));
    expect(await screen.findByText("No finished orders from more than 30 days ago.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide older orders" })).toBeTruthy();
  });

  it("is not offered to someone who joined this month", () => {
    st.created = new Date().toISOString();
    render(<OlderOrdersToggle side="seller" />, { wrapper: wrap("/declutter?tab=selling") });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
