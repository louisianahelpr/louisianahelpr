/**
 * ADM-06 (audit 2026-12-27): the daily email said "Declutter payouts that failed: 0" exactly when a payout had given up and
 * needed the owner. Its "Needs a look" is now the admin home's own numbers, a line and a link for each queue.
 *
 * @mutate supabase/functions/_shared/ownerWaiting.ts |   payouts: ["payment on hold", "payments on hold", "payouts"],\n |
 * @mutate supabase/functions/_shared/ownerWaiting.ts | { out.incomplete = true; continue; } | continue;
 */
import { describe, expect, it } from "vitest";
import { OWNER_WAITING_LINES, ownerWaiting } from "../../../supabase/functions/_shared/ownerWaiting";
import { newestFunction } from "../helpers/parityReaders";
import { blankSqlComments } from "../helpers/blankNonCode";
import { adminNavGroups } from "@/components/admin/adminNavGroups";

describe("the daily email's Needs a look", () => {
  it("has a line for every queue the admin home counts, and no other, each opening a real admin screen", () => {
    const body = blankSqlComments(newestFunction("admin_queue_counts").body);
    const queues = [...body.matchAll(/^\s*\('([a-z_]+)', \$q\$/gm)].map((m) => m[1]).sort();
    expect(queues.length).toBeGreaterThan(12);
    expect(Object.keys(OWNER_WAITING_LINES).sort()).toEqual(queues);
    const views = adminNavGroups.flatMap((g) => g.items.map((i) => i.id as string));
    for (const [, , view] of Object.values(OWNER_WAITING_LINES)) expect(views).toContain(view);
  });

  it("names what is waiting, one or many, and never calls an unread queue nothing", () => {
    const zero = Object.fromEntries(Object.keys(OWNER_WAITING_LINES).map((k) => [k, 0]));
    expect(ownerWaiting({ ...zero, disputes: 1, payouts: 2 }, "https://x/admin")).toEqual({
      total: 3, incomplete: false,
      lines: [{ text: "1 job dispute to decide", url: "https://x/admin?view=disputes" }, { text: "2 payments on hold", url: "https://x/admin?view=payouts" }],
    });
    expect(ownerWaiting({ ...zero, fraud: null }, "https://x/admin")).toEqual({ total: 0, incomplete: true, lines: [] });
    expect(ownerWaiting(null, "https://x/admin")).toBeNull();
  });
});
