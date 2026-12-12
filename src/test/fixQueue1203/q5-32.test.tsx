/**
 * Q5-32 (Declutter: Free items and donations). DEC-400, FTU-0721, DEC-402 and DEC-411 were already fixed on the train
 * (checked below so they stay fixed); this packet fixes FTU-0719, FTU-1330, DEC-409, FTU-0735, DEC-407 and DEC-397.
 */
// @mutate supabase/migrations/20261212100000_ftud_free_notices_no_strike_cap_porch.sql | AND (v_free OR (SELECT count(*) | AND ((SELECT count(*)
// @mutate supabase/migrations/20261211210250_q5_32_free_alert_and_reopen.sql | AND (q.pickup_at IS NULL OR q.pickup_at > now() + interval '30 minutes') | AND true
// @mutate src/components/declutter/FreeAsksToPick.tsx | #free-requests` | `
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchPhotos: vi.fn(async () => [{ item_id: "i1", storage_path: "u/cover.jpg", position: 0 }]),
}));

import { FreeAsksToPick } from "@/components/declutter/FreeAsksToPick";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(DEFS.get(fn)?.stmt ?? "");

describe("Q5-32", () => {
  it("DEC-407: the 'now free' alert says how to get the item and the 5-a-day cap never swallows it", () => {
    const s = body("declutter_price_drop_alert");
    expect(s).toContain("is now free. Open it to ask for it: pick a pickup time, and the giver picks who gets it.");
    expect(s).toMatch(/AND \(v_free OR \(SELECT count\(\*\)[\s\S]*?< 5\)/);
  });

  it("DEC-397: reopening asks needs no identity_check switch and skips asks whose pickup time is nearly gone", () => {
    const s = body("declutter_free_asks_reopen_on_back_up");
    expect(s.length).toBeGreaterThan(200);
    expect(s).not.toContain("identity_check");
    expect(s).toContain("q.pickup_at IS NULL OR q.pickup_at > now() + interval '30 minutes'");
  });

  it("FTU-0735 + DEC-409: each free-ask row has a photo and links to the requests list", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}><MemoryRouter>
        <FreeAsksToPick rows={[{ item_id: "i1", title: "Oak chair", asked: 2, first_at: "2026-12-01T00:00:00Z" }]} />
      </MemoryRouter></QueryClientProvider>,
    );
    expect(screen.getByText("Oak chair")).toBeTruthy();
    expect(container.querySelector("[data-listing-thumb]"), "a thumb on the row").not.toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/declutter/item/i1#free-requests");
  });

  it("DEC-409: the giver's requests section carries the anchor id and scrolls to it", () => {
    const s = read("src/components/declutter/DeclutterFreeClaim.tsx");
    expect(s).toMatch(/id="free-requests" data-free-requests=""/);
    expect(s).toContain('hash === "#free-requests"');
  });

  it("FTU-0719 + FTU-1330: Free shows a giver one line pointing to Selling, drops the dead 'mine' prop and the stale 'Yours' comment", () => {
    const s = read("src/components/declutter/DeclutterFreeView.tsx");
    expect(s).toContain("useFreeAsksToPick(userId, anyOwnFreeLive)");
    expect(s).toContain('to="/declutter?tab=selling"');
    expect(s).not.toContain("mine={");
    expect(s).not.toContain('marked "Yours"');
    for (const f of ["src/lib/i18n/enDeclBrowse.ts", "src/lib/i18n/esDeclutter.ts"]) {
      const l = read(f);
      expect(l, f).toContain('"decl.fv.asksOne"');
      expect(l, f).toContain('"decl.fv.asksMany"');
    }
    expect(read("src/lib/i18n/enDeclBrowse.ts")).toContain("Pick who gets them in Selling.");
  });

  it("DEC-400 + FTU-0721 + DEC-402 + DEC-411: already fixed on the train, kept fixed", () => {
    const s = read("src/components/declutter/DeclutterFreeView.tsx");
    expect(s).toContain("SectionActionPill");
    expect(s).toContain("useWatchToggle(userId, () => toastWatching(navigate))");
    expect(read("src/components/declutter/FreeAsksToPick.tsx")).toContain('t("dsl.free.toGive")');
    expect(read("src/lib/i18n/enListingParts.ts")).not.toContain("stopped price");
    expect(read("src/components/declutter/DeclutterGuestHome.tsx")).toContain('params.get("tab") === "free"');
  });

  it("DEC-409 + FTU-0719: the Requests pill and the giver's notice open #free-requests; Spanish names the Vendiendo tab", () => {
    expect([read("src/components/declutter/DeclutterHomeView.tsx"), read("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toContain("`/declutter/item/${item.id}#free-requests`} data-free-request-count");
    expect(body("declutter_free_asks_reopen_on_back_up")).toContain("NEW.id::text || '#free-requests'");
    const es = read("src/lib/i18n/esDeclutter.ts");
    expect(es).toContain("se lo da en Vendiendo.");
    expect(es).toContain("se los da en Vendiendo.");
    expect(es).not.toContain("da en Vender.");
  });
});
