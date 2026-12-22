/**
 * Fix queue 1203 Q4-78 (Declutter: admin and moderation).
 *
 * DEC-583 / FTU-1644: "Message <name>" on a report wrote a one-way bell notice ("Message from our team", linked to
 * /profile) with no toast either way, and closed as if sent when createNotification returned an error (it never
 * throws). Now it opens AdminMessageUserDialog: the two-way "Louisiana Helpr Team" thread in Messages
 * (admin_send_team_message), "Sent to <name>" on success, the real error and the dialog kept open on failure.
 *
 * DEC-574: taking down a listing or Wanted post, or removing a question, answer or review, resolves every open report
 * on the same target (20261211004101). PGlite proof: src/test/pglite/q478ReportsResolveTogether.pglite.mjs.
 *
 * DEC-171 (small call S5): the seller's porch photo after the booked day is refused (porch_day_over), and a retake keeps
 * the first set_out_at and does not tell the buyer again (20261211004102). The Q4-78 review (20261211060000) adds
 * porch_photo_closed for a retake after the day, and the seller card stops offering the photo and the retake then. PGlite proof:
 * src/test/pglite/q478PorchPhotoByTheDay.pglite.mjs.
 *
 * FTU-0978: the Helpr's "Delivery done" with no payout account says "Set up payouts in You › Money" and opens
 * /profile?tab=payment (20261211060100; first Earnings in 20261211004103, then renamed: the screen is called Money).
 * PGlite proof: src/test/pglite/q478DeliveryDoneSaysEarnings.pglite.mjs. Spanish: noticeInSpanish has all three notices.
 *
 * @mutate src/components/admin/AdminReports.tsx |       <AdminMessageUserDialog profile={messageTarget} initialText={messageTarget?.opener} onClose={() => setMessageTarget(null)} /> |
 * @mutate src/components/admin/AdminReports.tsx | initialText={messageTarget?.opener} |
 * @mutate src/components/admin/AdminMessageUserDialog.tsx |  const onlyOpener = !!initialText && trimmed === initialText.trim(); |  const onlyOpener = false;
 * @mutate src/components/admin/AdminReports.tsx | setMessageTarget({ user_id: report.reporter_id, full_name: report.reporter_name ?? null, opener: "About your report:" }); | setMessageTarget({ user_id: report.reported_id, full_name: report.reporter_name ?? null, opener: "About your report:" });
 * @mutate supabase/migrations/20261211004101_q4_78_reports_resolve_together.sql |           OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating'))) |           OR false)
 * @mutate supabase/migrations/20261212194402_dec438_wanted_takedown_photos_purged.sql |           OR (reported_type = 'declutter_wanted' AND reported_id = p_wanted_id AND status IN ('pending', 'new', 'investigating'))) |           OR false)
 * @mutate supabase/migrations/20261211004101_q4_78_reports_resolve_together.sql |           OR (reported_type = 'declutter_review' AND reported_id = p_review_id AND status IN ('pending', 'new', 'investigating'))) |           OR false)
 * @mutate supabase/migrations/20261211004101_q4_78_reports_resolve_together.sql | AND reported_type IN ('declutter_answer', CASE WHEN p_part = 'question' THEN 'declutter_question' END))) | AND reported_type IN ('declutter_answer')))
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | THEN format('"%s" is delivered. Add your bank in You › Money to get your | THEN format('"%s" is delivered. Add your bank in Settings to get your
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql |          THEN '/profile?tab=payment' ELSE '/declutter?tab=deliver' END |          THEN '/declutter?tab=deliver' ELSE '/declutter?tab=deliver' END
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |     IF (now() AT TIME ZONE 'America/Chicago')::date > v_day THEN |     IF false THEN
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |       UPDATE public.declutter_handovers SET set_out_photo_path = p_photo_path, set_out_distance_m = v_m |       UPDATE public.declutter_handovers SET set_out_photo_path = p_photo_path, set_out_at = now(), set_out_distance_m = v_m
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql |       RETURN jsonb_build_object('result', 'set_out', 'distance_m', v_m, 'retake', true);\n |
 * @mutate src/lib/declutter/errors.ts |   porch_day_over: "Your pickup day has passed. Pick another day with the buyer.",\n |
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  calls: [] as { name: string; args: Record<string, unknown> }[],
  sendError: null as { message: string; code?: string } | null,
  notified: [] as unknown[],
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const CHAIN = ["select", "eq", "neq", "in", "is", "not", "or", "order", "gte", "lte", "gt", "lt", "ilike", "match", "filter", "contains", "range", "limit"];
  const builder = (t: string, rows: unknown[]) => {
    let seedOnly: boolean | null = null;
    const b: Record<string, unknown> = {};
    for (const m of CHAIN) b[m] = () => b;
    b.eq = (k: string, v: unknown) => { if (k === "is_seed") seedOnly = v as boolean; return b; };
    b.insert = (row: unknown) => { if (t === "notifications") db.notified.push(row); return b; };
    const out = () => (seedOnly === null ? rows : rows.filter((r) => ((r as { is_seed?: boolean }).is_seed ?? false) === seedOnly));
    b.maybeSingle = async () => ({ data: out()[0] ?? null, error: null });
    b.single = async () => ({ data: out()[0] ?? null, error: null });
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: out(), error: null, count: out().length }).then(res, rej);
    return b;
  };
  return {
    supabase: {
      from: (t: string) => builder(t, db.tables[t] ?? []),
      rpc: async (name: string, args: Record<string, unknown>) => {
        db.calls.push({ name, args });
        if (name === "admin_send_team_message") {
          return db.sendError ? { data: null, error: db.sendError } : { data: { id: "m-1" }, error: null };
        }
        return { data: [], error: null };
      },
      functions: { invoke: async () => ({ data: {}, error: null }) },
      auth: {
        getUser: async () => ({ data: { user: { id: "admin-1" } }, error: null }),
        getSession: async () => ({ data: { session: null }, error: null }),
      },
      channel: () => { const ch = { on: () => ch, subscribe: () => ch }; return ch; },
      removeChannel: () => undefined,
    },
  };
});
vi.mock("sonner", () => ({ toast: toasts }));
vi.mock("@/components/UserAvatar", () => ({ default: () => null, UserAvatar: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { default: AdminReports } = await import("@/components/admin/AdminReports");

const PAST = "2026-10-30T12:00:00Z";
beforeEach(() => {
  db.calls.length = 0;
  db.notified.length = 0;
  db.sendError = null;
  toasts.success.mockReset();
  toasts.error.mockReset();
  db.tables = {
    reports: [{
      id: "r-1", reporter_id: "u-2", reported_id: "u-1", reported_type: "user", reason: "spam",
      description: "Asks people to pay off the app.", status: "pending", created_at: PAST, updated_at: PAST,
      assigned_to: null, resolution_notes: null,
    }],
    profiles: [
      { user_id: "u-1", full_name: "Clementine Arceneaux", email: "clem@example.com" },
      { user_id: "u-2", full_name: "Hank Broussard", email: "hank@example.com" },
    ],
  };
});

function renderQueue() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AdminReports />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
async function openAndSend(button: RegExp, words: string) {
  fireEvent.click(await screen.findByRole("button", { name: button }));
  const box = await screen.findByRole("textbox", { name: /Message to/ });
  fireEvent.change(box, { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Send Message" }));
  return box;
}

describe("Q4-78 DEC-583 / FTU-1644: Message on a report is the two-way team thread", () => {
  it("DEC-583 FTU-1644: Message <reporter> sends a team message the member can answer, and says Sent to <name>", async () => {
    renderQueue();
    const box = await openAndSend(/Message Hank/, "Thanks for the report. We took the post down.");
    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    const sent = db.calls.filter((c) => c.name === "admin_send_team_message");
    expect(sent).toHaveLength(1);
    expect(sent[0].args).toMatchObject({ p_user_id: "u-2", p_content: "Thanks for the report. We took the post down." });
    expect(toasts.success.mock.calls[0][0]).toBe("Sent to Hank B.");
    expect(db.notified).toEqual([]);
    await waitFor(() => expect(box.isConnected).toBe(false));
    expect(screen.queryByRole("textbox", { name: /Message to/ })).toBeNull();
  });

  it("DEC-583 FTU-1644: Message <reported member> goes to the reported member", async () => {
    renderQueue();
    await openAndSend(/Message Clementine/, "About a report on your account.");
    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    expect(db.calls.find((c) => c.name === "admin_send_team_message")?.args.p_user_id).toBe("u-1");
  });

  it("DEC-583: a failed send says so and keeps the dialog open with the words", async () => {
    db.sendError = { message: "boom", code: "XX000" };
    renderQueue();
    await openAndSend(/Message Hank/, "Thanks for the report.");
    await waitFor(() => expect(toasts.error).toHaveBeenCalled());
    expect(toasts.success).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox", { name: /Message to/ }) as HTMLTextAreaElement).value).toBe("Thanks for the report.");
  });

  it("FTU-1644: the box opens with what it's about, and the opening line alone can't be sent", async () => {
    renderQueue();
    fireEvent.click(await screen.findByRole("button", { name: /Message Hank/ }));
    const box = (await screen.findByRole("textbox", { name: /Message to/ })) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("About your report: "));
    expect(screen.getByRole("button", { name: "Send Message" })).toBeDisabled();
    fireEvent.change(box, { target: { value: "About your report: we took the post down." } });
    expect(screen.getByRole("button", { name: "Send Message" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Send Message" }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    expect(db.calls.find((c) => c.name === "admin_send_team_message")?.args.p_content).toBe("About your report: we took the post down.");
  });

  it("FTU-1644: the reported member's box says a report on your account", async () => {
    renderQueue();
    fireEvent.click(await screen.findByRole("button", { name: /Message Clementine/ }));
    const box = (await screen.findByRole("textbox", { name: /Message to/ })) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("About a report on your account: "));
  });
});

const DEFS = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
const body = (fn: string) => {
  const def = DEFS.get(fn);
  expect(def, fn).toBeTruthy();
  return blankSqlComments(def!.stmt).replace(/\s+/g, " ");
};

describe("Q4-78 DEC-574: an admin action resolves every open report on the same thing", () => {
  it("DEC-574: reads the newest definitions (floor)", () => {
    expect(DEFS.size).toBeGreaterThan(500);
  });
  it.each([
    ["declutter_admin_take_down_item", "reported_type = 'declutter_item' AND reported_id = p_item_id"],
    ["declutter_admin_take_down_wanted", "reported_type = 'declutter_wanted' AND reported_id = p_wanted_id"],
    ["declutter_admin_remove_review", "reported_type = 'declutter_review' AND reported_id = p_review_id"],
  ])("DEC-574: %s resolves the other open reports on its target", (fn, target) => {
    const b = body(fn);
    expect(b).toContain(`UPDATE public.reports SET status = 'resolved' WHERE (id = p_report_id OR (${target} AND status IN ('pending', 'new', 'investigating'))) AND status IS DISTINCT FROM 'resolved';`);
    expect(b).not.toContain("UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;");
  });
  it("DEC-574: removing a question resolves the question's and answer's reports; an answer only, the answer's", () => {
    const b = body("declutter_admin_remove_question");
    expect(b).toContain("OR (reported_id = p_question_id AND status IN ('pending', 'new', 'investigating') AND reported_type IN ('declutter_answer', CASE WHEN p_part = 'question' THEN 'declutter_question' END))");
    expect(b).not.toContain("UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;");
  });
});

describe("Q4-78 DEC-171: the porch photo is by the booked day, and a retake keeps the clock", () => {
  it("DEC-171: the seller's photo after the booked day is refused with porch_day_over, before anything is written", () => {
    const b = body("declutter_porch_photo");
    const gate = b.indexOf("IF (now() AT TIME ZONE 'America/Chicago')::date > v_day THEN IF EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL) THEN RAISE EXCEPTION 'porch_photo_closed' USING ERRCODE = '55000', HINT = 'Your pickup day has passed, so the porch photo can''t be changed now.'; END IF; RAISE EXCEPTION 'porch_day_over'");
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(b.indexOf("UPDATE public.declutter_handovers"));
    expect(b.indexOf("IF v_side = 'seller' THEN SELECT COALESCE(b.pickup_day")).toBeLessThan(gate);
  });
  it("DEC-171: a retake updates the photo only, keeps set_out_at and returns before the buyer is told", () => {
    const b = body("declutter_porch_photo");
    const retake = b.match(/IF EXISTS \(SELECT 1 FROM public\.declutter_handovers h WHERE h\.order_id = o\.id AND h\.set_out_at IS NOT NULL\) THEN (UPDATE public\.declutter_handovers SET [^;]*;) RETURN jsonb_build_object\('result', 'set_out', 'distance_m', v_m, 'retake', true\); END IF;/);
    expect(retake, "the retake branch").not.toBeNull();
    expect(retake![1]).not.toContain("set_out_at");
    expect(b.indexOf(retake![0])).toBeLessThan(b.indexOf("'It''s on the porch: pick it up today'"));
  });
  it("DEC-171: porch_day_over has plain words in English and Spanish", () => {
    expect(DECLUTTER_ERROR_COPY.porch_day_over).toBe("Your pickup day has passed. Pick another day with the buyer.");
    expect(enDeclErrors["de.porch_day_over"]).toBe(DECLUTTER_ERROR_COPY.porch_day_over);
    expect(esDeclErrors["de.porch_day_over"]).toBe("Ya pasó su día de recogida. Elija otro día con el comprador.");
  });
});

describe("Q4-78 FTU-0978: Delivery done points to You › Money", () => {
  it("FTU-0978: no payout account says You › Money and opens /profile?tab=payment; paid keeps Deliver", () => {
    const b = body("helpr_task_confirm");
    expect(b).toContain(`format('"%s" is delivered. Add your bank in You › Money to get your $%s. We send it as soon as you do.',`);
    expect(b).not.toContain("Add your bank in Earnings");
    expect(b).not.toContain("Add your bank in Settings");
    expect(b).toContain("CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = t.helpr_id AND pr.stripe_account_id IS NOT NULL) THEN '/profile?tab=payment' ELSE '/declutter?tab=deliver' END, t.customer_id);");
  });

  it("FTU-0978: the title and both messages of Delivery done have Spanish", () => {
    expect(noticeInSpanish("Delivery done")).toBe("Entrega terminada");
    expect(noticeInSpanish('"Lamp" is delivered. Add your bank in You › Money to get your $12.00. We send it as soon as you do.')).toContain("Perfil › Dinero");
    expect(noticeInSpanish('"Lamp" is delivered. $12.00 is on its way to your payout account.')).toContain("se entregó");
  });
});
