/**
 * SHO-180 (Shops deep audit 12-03): Browse lists the shops the member follows, each linking to its page; nothing when
 * they follow none or the read fails. The read is the member's own shop_follows rows (RLS "member reads own").
 *
 * @mutate src/components/shops/ShopsHomeView.tsx |       <ShopsFollowing enabled={!!userId} /> | 
 * @mutate src/components/shops/ShopsFollowing.tsx |   if (rows.length === 0) return null; |   if (rows.length >= 0) return null;
 * @mutate src/lib/shops/api.ts | .filter((s): s is FollowedShop => !!s && typeof s.id === "string" && typeof s.name === "string"); | as FollowedShop[];
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const db = vi.hoisted(() => ({ rows: [] as unknown[], error: null as null | { message: string }, table: "" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      db.table = table;
      const chain = { select: () => chain, order: () => chain, limit: async () => ({ data: db.error ? null : db.rows, error: db.error }) };
      return chain;
    },
  },
}));

import ShopsFollowing from "./ShopsFollowing";
import { fetchMyFollowedShops } from "@/lib/shops/api";

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><ShopsFollowing enabled /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  db.rows = [];
  db.error = null;
});

describe("SHO-180: shops you follow", () => {
  it("reads the member's own follows; a shop they can no longer see drops out", async () => {
    db.rows = [{ shops: { id: "s1", name: "Bayou Cakes", area_label: "Mid City" } }, { shops: null }, { shops: [{ id: "s2", name: "Fig & Co", area_label: "" }] }];
    expect(await fetchMyFollowedShops()).toEqual([{ id: "s1", name: "Bayou Cakes", area_label: "Mid City" }, { id: "s2", name: "Fig & Co", area_label: "" }]);
    expect(db.table).toBe("shop_follows");
  });

  it("lists each followed shop as a link to its page", async () => {
    db.rows = [{ shops: { id: "s1", name: "Bayou Cakes", area_label: "Mid City" } }];
    show();
    expect(await screen.findByRole("heading", { name: "Shops you follow" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Bayou Cakes/ }).getAttribute("href")).toBe("/shops/s1");
  });

  it("follows none, or the read failed: nothing", async () => {
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("shops-following")).toBeNull();
  });

  it("Browse mounts it", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "ShopsHomeView.tsx"), "utf8"));
    expect(src).toMatch(/<ShopsFollowing enabled=\{!!userId\} \/>/);
  });
});
