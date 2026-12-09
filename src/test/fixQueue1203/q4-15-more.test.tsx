/**
 * Fix queue 12-03, packet Q4-15 (second pass): the findings the first pass left.
 *
 * FTU-0982 / FTU-1208: "Move pickup time" is gone once the seller's one move is used or the pickup time has started.
 *   The SQL half is proved red/green in PGlite: src/test/pglite/q415SellerMovedPickup.pglite.mjs
 *   (NEW_MIGRATION=skip -> 4 FAIL).
 * V-188: the profile's bottom bar says who it hires and what the tap does; it is phones only, and from lg up the same
 * button sits (360px, not sticky) inside the masthead card under the bio (placement: userProfileMounts.test.tsx).
 *
 * @mutate supabase/migrations/20261209170000_task_view_helpr_rating.sql |                  AND e.created_at >= t.accepted_at) END,\n    -- FTU-1275 | ) END,\n    -- FTU-1275
 * @mutate src/components/declutter/SellerMoveHelprPickup.tsx |   if (movedAlready \|\| started) { |   if (false) {
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | movedAlready={v.seller_moved_pickup} quiet | quiet
 * @mutate src/pages/user/InviteToJobBar.tsx | {name ? t("up.q415.hire", { name }) : t("up.q415.invite")} | {t("up.q415.invite")}
 * @mutate src/pages/user/InviteToJobBar.tsx | pt-3 pb-2 mt-6 lg:hidden | pt-3 pb-2 mt-6
 * @mutate src/pages/user/InviteToJobBar.tsx | "hidden lg:block lg:max-w-[360px] mt-4" | "sticky bottom-safe-nav z-10 hidden lg:block mt-4"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { SellerMoveHelprPickup } from "@/components/declutter/SellerMoveHelprPickup";
import { InviteToJobBar } from "@/pages/user/InviteToJobBar";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const ROOT = resolve(import.meta.dirname, "../../..");
const defs = latestFunctionDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.body ?? "").replace(/\s+/g, " ");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

afterEach(() => vi.clearAllMocks());

describe("fix queue 12-03 Q4-15 (second pass)", () => {
  it("FTU-0982 / FTU-1208: helpr_task_view gives the seller seller_moved_pickup by the already_moved rule", () => {
    expect(defs.size).toBeGreaterThan(500);
    expect(defs.get("helpr_task_view")?.file).toBe("20261209170000_task_view_helpr_rating.sql");
    const b = body("helpr_task_view");
    expect(b).toContain("'seller_moved_pickup', CASE WHEN v_role = 'pickup_contact' THEN EXISTS (SELECT 1 FROM public.helpr_task_events e WHERE e.task_id = t.id AND e.task_event = 'pickup_moved' AND e.actor_id = t.pickup_contact_id AND e.created_at >= t.accepted_at) END");
    // The same rule the move itself refuses with already_moved.
    expect(body("helpr_task_seller_move_pickup")).toContain("e.task_event = 'pickup_moved' AND e.actor_id = v_uid AND e.created_at >= t.accepted_at");
    // Every earlier key is still there (Q1-07's stuck_choice for the seller among them).
    expect(b).toContain("'stuck_choice', CASE WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END");
    expect(code("src/components/declutter/DeclutterDeliveryViews.tsx")).toContain("movedAlready={v.seller_moved_pickup}");
  });

  it("FTU-0982: after the one move, no Move pickup time button; one line says to message the Helpr", () => {
    wrap(<SellerMoveHelprPickup taskId="t1" orderId="o1" who="Dana" current={inHours(5)} movedAlready quiet />);
    expect(screen.queryByRole("button", { name: "Move pickup time" })).toBeNull();
    expect(screen.getByText("You've used your one pickup move. Message Dana to change it.")).toBeInTheDocument();
  });

  it("FTU-0982: once the pickup time has started, no button; it says to message the Helpr", () => {
    wrap(<SellerMoveHelprPickup taskId="t1" orderId="o1" who="Dana" current={inHours(-0.25)} quiet />);
    expect(screen.queryByRole("button", { name: "Move pickup time" })).toBeNull();
    expect(screen.getByText("The pickup time has started. Message Dana to change it.")).toBeInTheDocument();
  });

  it("FTU-1208: under 2 hours away but not started, and not moved yet, the button stays (a later time is allowed)", () => {
    wrap(<SellerMoveHelprPickup taskId="t1" orderId="o1" who="Dana" current={inHours(1)} movedAlready={false} quiet />);
    expect(screen.getByRole("button", { name: "Move pickup time" })).toBeInTheDocument();
  });

  it("V-188 / JOB-182: the bar says Offer <name> a job with what the tap does; the sticky bar is phones only, the inline one lg only at 360px", () => {
    wrap(<InviteToJobBar userId="u1" firstName="Eli" />);
    expect(screen.getByRole("button", { name: "Offer Eli a job" })).toBeInTheDocument();
    expect(screen.getByText("Post a job and offer it to Eli first. If they pass, it opens to everyone.")).toBeInTheDocument();
    const bar = document.querySelector("[data-invite-bar]")!;
    expect(bar.className.split(" ")).toEqual(expect.arrayContaining(["sticky", "lg:hidden"]));
    cleanup();
    wrap(<InviteToJobBar userId="u1" firstName="Eli" inline />);
    const inline = document.querySelector("[data-invite-inline]")!;
    expect(document.querySelector("[data-invite-bar]")).toBeNull();
    expect(inline.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "lg:block", "lg:max-w-[360px]", "mt-4"]));
    expect(inline.className).not.toContain("sticky");
    expect(screen.getByRole("button", { name: "Offer Eli a job" })).toBeInTheDocument();
  });

  it("V-188 / JOB-182: with no name on the profile it says Offer a job", () => {
    wrap(<InviteToJobBar userId="u1" firstName={null} />);
    expect(screen.getByRole("button", { name: "Offer a job" })).toBeInTheDocument();
  });

  it("FTU-0982 / FTU-1208 / V-188: every new string has Spanish, and none reads like AI", () => {
    const keys = ["ddv.q415.movedOnce", "ddv.q415.started", "up.q415.hire", "up.q415.invite", "up.q415.hireNote", "up.q415.inviteNote"] as const;
    for (const k of keys) {
      expect(enDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
      expect(`${enDeclSell[k]} ${esDeclSell[k]}`).not.toMatch(/—|seamless|effortless|unlock|!/i);
    }
  });
});
