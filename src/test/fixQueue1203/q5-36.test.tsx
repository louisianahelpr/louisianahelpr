/**
 * Fix queue 12-03, packet Q5-36 (Declutter Wanted posts, errors, copy).
 * DEC-448 is proved in PGlite: src/test/pglite/q536WantedTakedownNextStep.pglite.mjs.
 *
 * @mutate src/lib/declutter/errors.ts | That Wanted post has ended. Tap Post again on it, then add photos. | That wanted post is closed. Post a new one to add photos.
 * @mutate src/components/declutter/useTaskSteps.ts | t("ddw.step.locDropoff") | declutterErrorMessage(err)
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createElement } from "react";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: (m: string) => toastError(m) }) }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => { throw new Error("location_required"); } }));
vi.mock("@/lib/helprTasks/api", () => ({
  markDelivered: vi.fn(), markPickedUp: vi.fn(), uploadTaskPhoto: async () => "p.jpg",
}));

import { declutterErrorMessage } from "@/lib/declutter/errors";
import { useTaskSteps } from "@/components/declutter/useTaskSteps";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclSell";

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, "utf8");
const msg = (code: string) => declutterErrorMessage(new Error(code));

describe("Q5-36", () => {
  it("DEC-449 the closed-post photo error points at Post again", () => {
    expect(msg("wanted_not_open")).toBe("That Wanted post has ended. Tap Post again on it, then add photos.");
  });

  it("DEC-454 every Wanted error says Wanted with a capital W, and the profile section is called Wanted", () => {
    for (const c of ["wanted_rate_limited", "wanted_open_limit", "wanted_not_found", "wanted_too_many_photos"]) {
      expect(msg(c)).toMatch(/Wanted/);
      expect(msg(c)).not.toMatch(/wanted/);
    }
    expect(t("dsl.wh.mineErr")).toBe("We couldn't load your Wanted posts.");
    expect(t("dsl.wh.mineLoading")).toBe("Loading your Wanted posts…");
    expect(read("src/pages/u/PublicProfilePage.tsx")).toContain('title={wordInLang("yp.pp.wanted", "Wanted")}');
    expect(read("src/components/profile/publicProfile/PublicProfileTabs.tsx")).toContain('label: wordInLang("yp.pp.wanted", "Wanted")');
  });

  it("FTU-0793 the empty-cart words name the real button, Buy now", () => {
    expect(t("dbuy.co.cartEmptyBody")).toContain("you tap Buy now, the item comes here");
    expect(t("decl.mv.noneBoughtBody")).toContain("you tap Buy now, the item comes here");
    expect(msg("offer_already_open")).not.toMatch(/under Offers/);
    expect(msg("invalid_offer_amount")).toContain("tap Buy now");
  });

  it("FTU-0863 the AI cap message does not promise a few minutes", () => {
    expect(msg("ai_rate_limited")).toBe("The photo tool needs a break. Try again a little later, or fill these in yourself.");
  });

  it("FTU-1000 FTU-1280 location off at the drop-off names the drop-off address, and the return names the seller's", async () => {
    toastError.mockClear();
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrap = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const { result } = renderHook(() => useTaskSteps("task", "user"), { wrapper: wrap });
    act(() => { result.current.delivered.mutate(new File(["x"], "a.jpg")); });
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError).toHaveBeenCalledWith("Turn on location so we can confirm you're at the drop-off address.");
    expect(t("ddw.step.locSeller")).toBe("Turn on location so we can confirm you're at the seller's address.");
    expect(read("src/components/declutter/DeliveryCantFinish.tsx")).toContain('t("ddw.step.locSeller")');
  });
});
