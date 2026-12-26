/**
 * ERR-02 (Q2902): Selling could turn into "We couldn't check your haul-aways" after any haul-away refresh. A second hook
 * watched the same cache key with queryFn: skipToken, and React Query keeps one set of options per key, so the watcher's
 * "no reader" replaced the screen's real one. Class: nobody in src watches a query that way; usePeekQuery reads the
 * cache instead.
 *
 * @mutate src/components/declutter/hauledAway.ts |   const rows = usePeekQuery<{ rows?: { item_id: string; state: string }[] }>(haulAwayKey(userId))?.data?.rows; |   const rows = (useQuery({ queryKey: haulAwayKey(userId), queryFn: skipToken }).data as { rows?: { item_id: string; state: string }[] } \| undefined)?.rows;
 * @mutate src/hooks/usePeekQuery.ts | qc.getQueryCache().subscribe(notifyManager.batchCalls(changed)) | (void changed, () => {})
 */
import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useHauledIds } from "@/components/declutter/hauledAway";
import { usePeekQuery } from "@/hooks/usePeekQuery";
import { blankComments } from "./helpers/blankNonCode";
import { readSource, walkSource } from "./helpers/walkSource";

const KEY = ["declutter", "haul-away", "u1"];

describe("ERR-02: watching a query never takes its reader away", () => {
  it("My listings' haul-away read still works after a refresh while Selling watches it", async () => {
    let n = 0;
    function Listings() {
      const q = useQuery({ queryKey: KEY, queryFn: async () => ({ rows: [{ item_id: `i${++n}`, state: "hauled" }] }) });
      return <p data-testid="listings">{q.isError ? `error: ${q.error.message}` : q.data?.rows[0].item_id ?? "loading"}</p>;
    }
    const Dash = () => <p data-testid="dash">{[...useHauledIds("u1")].join(",")}</p>;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = () => <QueryClientProvider client={qc}><Listings /><Dash /></QueryClientProvider>;
    const view = render(ui());
    await waitFor(() => expect(screen.getByTestId("dash").textContent).toBe("i1"));
    view.rerender(ui()); // the watcher renders last, as Selling's dashboard does
    await act(async () => { await qc.invalidateQueries({ queryKey: ["declutter", "haul-away"] }); });
    await waitFor(() => expect(screen.getByTestId("listings").textContent).toBe("i2"));
    await waitFor(() => expect(screen.getByTestId("dash").textContent).toBe("i2"));
  });

  it("reads nothing by itself: undefined until the owner starts the read", () => {
    const Peek = () => <p data-testid="peek">{usePeekQuery(["never", "read"])?.status ?? "none"}</p>;
    const qc = new QueryClient();
    render(<QueryClientProvider client={qc}><Peek /></QueryClientProvider>);
    expect(screen.getByTestId("peek").textContent).toBe("none");
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
  });

  it("no file in src hands useQuery a skipToken (the class)", () => {
    const files = walkSource(["src"], [".ts", ".tsx"]).filter((f) => !/\.test\.|src\/test\//.test(f));
    expect(files.length).toBeGreaterThan(1500);
    const bad = files.filter((f) => /\bskipToken\b/.test(blankComments(readSource(f) ?? "")));
    expect(bad).toEqual([]);
  });
});
