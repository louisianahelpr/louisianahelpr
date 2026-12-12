/**
 * A sold item's card read that fails says so, and the log keeps the REAL error.
 *
 * MEASURED 2026-12-01 (read-only SQL on prod error_logs, row 3332f98d, /declutter/item/:id, source QueryCache, key
 * "declutter"): the row's message was "Cannot convert undefined or null to object". fetchSoldItemCard
 * (src/lib/declutter/api.ts) asked rpcErrorMessage for the words of "declutter_sold_item_card" through an `as never`
 * cast; RPC_ERROR_COPY has no entry for it (the function raises no codes, 20261109194234), so codeNamedIn ran
 * Object.keys(undefined) inside rpcData's catch and that TypeError REPLACED whatever the database had answered. The
 * log named a bug in our own error path and nothing about the failed read, and the page showed no card and no word.
 *
 *   · an RPC with no copy answers null from rpcErrorMessage / rpcErrorCode, never a throw;
 *   · rpcData throws the database's own error even when the words lookup itself throws;
 *   · fetchSoldItemCard rejects with the database's error, and the cache hook logs THAT message;
 *   · the card says, in plain words, that it could not load, with Try again.
 *
 * @mutate src/lib/lifecycleErrors.ts |   if (!raw \|\| !codes) return null; |   if (!raw) return null;
 * @mutate src/lib/declutter/api.ts |       msg = words(thrown);\n    } catch { |       msg = words(thrown);\n    } catch (lookupFailed) {\n      throw lookupFailed;
 * @mutate src/components/declutter/DeclutterItemRows.tsx |   if (sold.isError) { |   if (false) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";

const db = vi.hoisted(() => ({ answer: { data: null, error: null } as { data: unknown; error: unknown; status?: number }, calls: 0 }));
const reportSpy = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async () => { db.calls++; return db.answer; } },
}));
vi.mock("@/lib/errorLogger", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/errorLogger")>()), report: reportSpy }));

import { codeNamedIn, rpcErrorCode, rpcErrorMessage, type MappedRpc } from "@/lib/lifecycleErrors";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { fetchSoldItemCard, rpcData } from "@/lib/declutter/api";
import { reportCacheError } from "@/lib/queryClient";
import { SoldItemCard } from "@/components/declutter/DeclutterItemRows";

const ITEM = "0f0e0d0c-0b0a-4908-8706-050403020100";
/** What Postgres answers a read that ran out of time (PostgREST 500). */
const TIMEOUT = { message: "canceling statement due to statement timeout", code: "57014", details: null, hint: null };
const UNMAPPED = "declutter_sold_item_card" as MappedRpc;

beforeEach(() => {
  db.answer = { data: null, error: null };
  db.calls = 0;
  reportSpy.mockClear();
});

describe("an RPC with no copy has no words, and asking never throws", () => {
  it("the sold card's RPC really has no copy entry (what the bug needed)", () => {
    expect(Object.prototype.hasOwnProperty.call(RPC_ERROR_COPY, "declutter_sold_item_card")).toBe(false);
  });

  it("rpcErrorMessage answers null for it", () => {
    expect(rpcErrorMessage(UNMAPPED, TIMEOUT)).toBeNull();
  });

  it("rpcErrorCode answers null for it", async () => {
    await expect(rpcErrorCode(UNMAPPED, TIMEOUT)).resolves.toBeNull();
  });

  it("codeNamedIn answers null for a missing table, and still finds a real code (the floor)", () => {
    expect(codeNamedIn(undefined as unknown as Record<string, string>, TIMEOUT)).toBeNull();
    expect(codeNamedIn({ not_authorized: "x" }, { message: "P0001: not_authorized" })).toBe("not_authorized");
  });
});

describe("rpcData never loses the database's error", () => {
  it("a words lookup that throws leaves the real error thrown", () => {
    const words = () => { throw new TypeError("Cannot convert undefined or null to object"); };
    expect(() => rpcData({ data: null, error: TIMEOUT, status: 500 }, words)).toThrow("canceling statement due to statement timeout");
  });

  it("a mapped code still carries its words and is a designed refusal (the floor)", () => {
    let thrown: { userMessage?: string; designedRefusal?: boolean } = {};
    try {
      rpcData({ data: null, error: { message: "P0001: some_code" } }, () => "Plain words.");
    } catch (e) {
      thrown = e as typeof thrown;
    }
    expect(thrown.userMessage).toBe("Plain words.");
    expect(thrown.designedRefusal).toBe(true);
  });
});

describe("fetchSoldItemCard", () => {
  it("rejects with the database's own error, code and status kept", async () => {
    db.answer = { data: null, error: TIMEOUT, status: 500 };
    const failed = await fetchSoldItemCard(ITEM).then(() => null, (e: Error & { code?: string; status?: number }) => e);
    expect(failed?.message).toBe("canceling statement due to statement timeout");
    expect(failed?.code).toBe("57014");
    expect(failed?.status).toBe(500);
  });

  it("still answers the card when the read works (the floor)", async () => {
    db.answer = { data: { title: "Oak rocking chair", photo_id: null }, error: null };
    await expect(fetchSoldItemCard(ITEM)).resolves.toEqual({ title: "Oak rocking chair", photo_id: null, category: null });
  });
});

function open() {
  const qc = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => reportCacheError("QueryCache", error, query.queryKey) }),
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}><SoldItemCard itemId={ITEM} /></QueryClientProvider>);
}

describe("the sold card on the item page", () => {
  it("a failed read says so in plain words, logs the real error, and Try again reads again", async () => {
    db.answer = { data: null, error: TIMEOUT, status: 500 };
    open();
    await screen.findByText("We couldn't load this item's details.");
    const shown = document.querySelector("[data-sold-item-error]")?.textContent ?? "";
    expect(shown).toMatch(/Couldn't do that just now\. Check your connection and try again\./);
    expect(shown).not.toMatch(/canceling statement|Cannot convert|undefined/);
    expect(document.querySelector("[data-sold-item]")).toBeNull();

    // Two reports: the read's own error (the cache hook) and ErrorState's "a person saw an error screen" warning.
    const calls = reportSpy.mock.calls as [Error, { severity: string; tags: Record<string, string> }][];
    expect(calls.map(([e]) => e.message).join(" | ")).not.toMatch(/Cannot convert/);
    const fromCache = calls.filter(([, o]) => o.tags.source === "QueryCache");
    expect(fromCache).toHaveLength(1);
    const [logged, opts] = fromCache[0];
    expect(logged.message).toBe("canceling statement due to statement timeout");
    expect(opts.severity).toBe("error");
    expect(opts.tags).toMatchObject({ source: "QueryCache", key: "declutter" });

    db.answer = { data: { title: "Oak rocking chair", photo_id: null }, error: null };
    const before = db.calls;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("region", { name: "Oak rocking chair, sold" })).toBeInTheDocument();
    expect(db.calls).toBe(before + 1);
    // The card is on screen (the wait above), so the error notice it replaced is gone in the same paint.
    expect(document.querySelector("[data-sold-item-error]")).toBeNull();
  });

  it("an item that was not a sale shows nothing, and no error (the floor)", async () => {
    db.answer = { data: null, error: null };
    const { container } = open();
    await waitFor(() => expect(db.calls).toBe(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
    expect(reportSpy).not.toHaveBeenCalled();
  });
});
