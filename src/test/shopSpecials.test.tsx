/**
 * SHO-502: a shop had no way to post a special though the owner approved it (free, up to 30 days). The shop's editor card,
 * the card on its page, and the rules in the database (proof: src/test/pglite/shopSpecials.pglite.mjs; RED with
 * NEW_MIGRATION=skip).
 *
 * @mutate src/lib/shops/specials.ts | d.ends_on > addDays(d.starts_on, SPECIAL_MAX_DAYS) | false
 * @mutate src/lib/shops/specials.ts | if (d.starts_on < today && d.starts_on !== keptStart) return "dates"; | 
 * @mutate src/components/shops/ShopSpecial.tsx | if (!s?.live) return null; | if (!s) return null;
 * @mutate src/components/shops/ShopSpecialEditor.tsx | if (!problem) save.mutate(form); | save.mutate(form);
 * @mutate src/components/shops/ShopSpecialEditor.tsx | disabled={busy \|\| !!lockedNote} | disabled={busy}
 * @mutate src/components/shops/ShopView.tsx | <ShopSpecial shopId={s.id} /> | {null}
 * @mutate src/components/shops/PublicShopView.tsx | <ShopSpecial shopId={shop.id} /> | {null}
 * @mutate src/components/shops/ShopEditView.tsx | <ShopSpecialEditor shopId={myId.data} lockedNote={lockedNote} /> | {null}
 * @mutate supabase/migrations/20261221210909_shop_specials.sql | AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)\n       AND public.feature_enabled_for_user('shops', f.user_id)\n       AND NOT EXISTS | AND NOT EXISTS
 * @mutate supabase/migrations/20261221210909_shop_specials.sql | BETWEEN starts_on AND starts_on + 30) | BETWEEN starts_on AND starts_on + 300)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { addDays, louisianaToday } from "@/lib/shops/preorders";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import ShopSpecial from "@/components/shops/ShopSpecial";
import ShopSpecialEditor from "@/components/shops/ShopSpecialEditor";
import { fetchShopSpecial, specialProblem } from "@/lib/shops/specials";

const today = louisianaToday();
const RUNNING = { title: "King cake week", body: "Ten percent off", starts_on: today, ends_on: addDays(today, 6), live: true };
const show = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
/** Every rpc answers from this map; a name that is not in it fails the test loudly. */
const answers = (map: Record<string, unknown>) =>
  rpc.mockImplementation(async (name: string) => {
    if (!(name in map)) throw new Error(`unexpected rpc ${name}`);
    return map[name] as object;
  });
const ok = (data: unknown) => ({ data, error: null });
const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

beforeEach(() => {
  rpc.mockReset();
});

describe("SHO-502: the special on the shop's page", () => {
  it("shows a running special with its last day", async () => {
    answers({ shops_shop_special: ok(RUNNING) });
    show(<ShopSpecial shopId="s1" />);
    expect(await screen.findByText("King cake week")).toBeTruthy();
    expect(screen.getByText("Ten percent off")).toBeTruthy();
    expect(screen.getByText(/^Through /)).toBeTruthy();
  });

  it("shows nothing for one that has not started, even to its owner", async () => {
    answers({ shops_shop_special: ok({ ...RUNNING, live: false }) });
    const { container } = show(<ShopSpecial shopId="s1" />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });

  it("reads as no special until the function is live, and passes on any other error", async () => {
    answers({ shops_shop_special: { data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_shop_special(p_shop_id) in the schema cache" } } });
    await expect(fetchShopSpecial("s1")).resolves.toBeNull();
    answers({ shops_shop_special: { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } });
    await expect(fetchShopSpecial("s1")).rejects.toThrow(/timeout/);
  });

  it("is on the member page, the public page and My shop", () => {
    expect(src("src/components/shops/ShopView.tsx")).toContain("<ShopSpecial shopId={s.id} />");
    expect(src("src/components/shops/PublicShopView.tsx")).toContain("<ShopSpecial shopId={shop.id} />");
    expect(src("src/components/shops/ShopEditView.tsx")).toContain("<ShopSpecialEditor shopId={myId.data} lockedNote={lockedNote} />");
  });
});

describe("SHO-502: the owner's special form", () => {
  it("saves a title and a week from today, and says so", async () => {
    answers({ shops_shop_special: ok(null), shops_set_my_special: ok({ ...RUNNING, ends_on: addDays(today, 7) }) });
    show(<ShopSpecialEditor shopId="s1" />);
    fireEvent.change(await screen.findByLabelText("What's the special?"), { target: { value: "  King cake week " } });
    fireEvent.click(screen.getByRole("button", { name: "Save special" }));
    expect((await screen.findByTestId("shop-special-saved")).textContent).toBe("Special saved.");
    expect(rpc).toHaveBeenCalledWith("shops_set_my_special", { p_title: "King cake week", p_body: "", p_starts_on: today, p_ends_on: addDays(today, 7) });
  });

  it("asks for a title instead of sending a blank one", async () => {
    answers({ shops_shop_special: ok(null) });
    show(<ShopSpecialEditor shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Save special" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/title of 3 to 80/);
    expect(rpc.mock.calls.some(([n]) => n === "shops_set_my_special")).toBe(false);
  });

  it("takes a running special down and clears the form", async () => {
    let gone = false;
    rpc.mockImplementation(async (name: string) => {
      if (name === "shops_remove_my_special") { gone = true; return ok(true); }
      return ok(gone ? null : RUNNING);
    });
    show(<ShopSpecialEditor shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Take the special down" }));
    expect((await screen.findByTestId("shop-special-saved")).textContent).toBe("Special taken down.");
    expect((screen.getByLabelText("What's the special?") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("button", { name: "Take the special down" })).toBeNull();
  });

  it("a locked shop can't save and is told why", async () => {
    answers({ shops_shop_special: ok(null) });
    show(<ShopSpecialEditor shopId="s1" lockedNote="Your shop is hidden." />);
    expect(((await screen.findByRole("button", { name: "Save special" })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("shop-special-locked").textContent).toBe("Your shop is hidden.");
  });

  it("holds the same date rules as the server", () => {
    const d = (from: number, to: number) => ({ title: "King cake week", body: "", starts_on: addDays(today, from), ends_on: addDays(today, to) });
    expect(specialProblem(d(0, 30), today)).toBeNull();
    expect(specialProblem(d(0, 31), today)).toBe("dates");
    expect(specialProblem(d(3, 2), today)).toBe("dates");
    expect(specialProblem(d(-2, 3), today)).toBe("dates");
    expect(specialProblem(d(-2, 3), today, addDays(today, -2))).toBeNull();
  });
});

describe("SHO-502: the database rules", () => {
  const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
  const tell = defs.get("shop_specials_tell_followers");
  const body = blankSqlComments(tell?.stmt ?? "");

  it("tells followers with the same skips as a new item, once", () => {
    expect(body.length).toBeGreaterThan(1500);
    expect(body.match(/NOT public\.are_users_blocked\(f\.user_id, v_shop\.owner_id\)/g)).toHaveLength(2);
    expect(body.match(/public\.feature_enabled_for_user\('shops', f\.user_id\)/g)).toHaveLength(2);
    expect(body.match(/interval '24 hours'/g)).toHaveLength(2);
    expect(body).toMatch(/NEW\.followers_told_at IS NOT NULL OR/);
  });

  it("the table holds one special per shop and 30 days", () => {
    const mig = blankSqlComments(readFileSync(join(process.cwd(), "supabase/migrations", tell!.file), "utf8"));
    expect(mig).toMatch(/shop_id uuid NOT NULL UNIQUE REFERENCES public\.shops/);
    expect(mig).toMatch(/CHECK \(ends_on BETWEEN starts_on AND starts_on \+ 30\)/);
    expect(mig).toMatch(/REVOKE ALL ON TABLE public\.shop_specials FROM PUBLIC, anon, authenticated/);
  });
});
