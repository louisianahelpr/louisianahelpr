/**
 * Fix queue 12-03, packet Q4-11, DEC-207's second half (Declutter small call S9: "Delivery Helprs can be reviewed after
 * 'I got it'"). The buyer rates the delivery Helpr: helpr_task_reviews + helpr_task_review_open +
 * helpr_task_leave_review (20261210130000), the Helpr's one star rating (get_public_profile_stats), and the card on the
 * buyer's done delivery that opens by itself right after "I got it" (markHelprReviewPrompt).
 * DB proof: src/test/pglite/helprTaskReviews.pglite.mjs (applied 3x green; NEW_MIGRATION=skip and MUTANT=customer,
 * window, blind, blocked each fail).
 *
 * @mutate supabase/migrations/20261211020000_helpr_task_reviews.sql |        AND t.customer_id = v_uid\n |        AND v_uid IN (t.customer_id, t.pickup_contact_id)\n
 * @mutate supabase/migrations/20261217014000_profile_star_histogram.sql |       AND ht.confirmed_at <= now() - interval '14 days'\n |
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       markHelprReviewPrompt(taskId);\n |
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |   const [expanded, setExpanded] = useState(() => helprReviewPromptWaiting(taskId)); |   const [expanded, setExpanded] = useState(false);
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |   if (reviewOpen.data !== true) return null; |   if (reviewOpen.isLoading) return null;
 * @mutate supabase/migrations/20261212132303_export_my_data_referral_credit_removals.sql | ELSE to_jsonb(t) - 'reviewer_id' END\n          ORDER BY t.created_at, t.id), '[]'::jsonb) FROM public.helpr_task_reviews t | ELSE to_jsonb(t) END\n          ORDER BY t.created_at, t.id), '[]'::jsonb) FROM public.helpr_task_reviews t
 *
 * Export (Q4-11 review): 20261211020100 puts helpr_task_reviews in Download My Data. DB proof:
 * src/test/pglite/exportHelprTaskReviews.pglite.mjs (applied 3x green; NEW_MIGRATION=skip 5 FAIL).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({ open: true as boolean, sent: [] as unknown[][], rpcError: null as string | null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
// The refusal case runs the REAL leaveHelprReview (api.ts: unwrap + the helpr_* rpcErrorMessage) over a refused rpc.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: async () => ({ data: null, error: { message: state.rpcError ?? "", code: "P0001", details: null, hint: null } }) },
}));
vi.mock("@/lib/helprTasks/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
  return {
    fetchHelprReviewOpen: async () => state.open,
    leaveHelprReview: async (...a: [string, number]) => (state.rpcError ? real.leaveHelprReview(...a) : void state.sent.push(a)),
  };
});

import { HelprDeliveryReview } from "@/components/declutter/HelprDeliveryReview";
import { clearHelprReviewPrompt, markHelprReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { toast } from "sonner";
import { rpcErrorMessage } from "@/lib/helprTasks/errorCopy";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";

const ROOT = resolve(__dirname, "../../..");
const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
const show = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  state.open = true;
  state.sent = [];
  state.rpcError = null;
  vi.mocked(toast.error).mockClear();
  clearHelprReviewPrompt("t1");
});

describe("Q4-11: DEC-207 the buyer rates the delivery Helpr after \"I got it\"", () => {
  it("DEC-207: only the buyer of a confirmed delivery may rate its Helpr, within 14 days, once, never across a block", () => {
    const open = body("helpr_task_review_open");
    expect(open, "helpr_task_review_open exists").toContain("helpr_task_reviews");
    // The null-argument rule (Q140): the first statement answers false for a NULL task.
    expect(open).toMatch(/BEGIN\s+IF p_task_id IS NULL THEN\s+RETURN false;/);
    for (const rule of [
      /AND t\.customer_id = v_uid\n/,
      /AND t\.status = 'confirmed'/,
      /AND t\.helpr_id <> v_uid/,
      /AND t\.confirmed_at > now\(\) - interval '14 days'/,
      /COALESCE\(NOT public\.are_users_blocked\(v_uid, t\.helpr_id\), false\)/,
      /NOT EXISTS \(SELECT 1 FROM public\.helpr_task_reviews r WHERE r\.task_id = t\.id\)/,
    ]) expect(open).toMatch(rule);
    const leave = body("helpr_task_leave_review");
    expect(leave).toMatch(/t\.customer_id IS DISTINCT FROM v_uid/);
    expect(leave).toMatch(/RAISE EXCEPTION 'review_window_closed'/);
    expect(leave).toMatch(/ON CONFLICT \(task_id\) DO NOTHING/);
    expect(leave).toMatch(/public\.contact_leak_reason\(p_comment\)/);
    const nullArg = blankSqlComments(readFileSync(resolve(ROOT, "scripts/ci/null-arg-validators.sql"), "utf8"));
    expect(nullArg).toMatch(/\('helpr_task_review_open',\s+'allow',/);
    expect(nullArg).toMatch(/\('helpr_task_review_open',\s+'00000000-0000-4000-8140-00000000000b', ARRAY\['''00000000-0000-4000-8140-000000000601''::uuid'\], ARRAY\[1\]\)/);
  });

  it("DEC-207: the rating joins the Helpr's one star rating only once public (14 days after the delivery)", () => {
    const stats = body("get_public_profile_stats");
    const arm = stats.slice(stats.indexOf("JOIN public.helpr_task_reviews hr"));
    expect(arm.length, "get_public_profile_stats reads helpr_task_reviews").toBeGreaterThan(40);
    expect(arm).toMatch(/^JOIN public\.helpr_task_reviews hr ON hr\.reviewee_id = t\.user_id\s+JOIN public\.helpr_tasks ht ON ht\.id = hr\.task_id\s+WHERE ht\.status = 'confirmed'\s+AND ht\.confirmed_at <= now\(\) - interval '14 days'\s+AND hr\.removed_at IS NULL/);
  });

  it("DEC-207: right after \"I got it\" the stars are open; the rating is sent (stars only: no screen reads a note yet)", async () => {
    markHelprReviewPrompt("t1");
    show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
    expect(await screen.findByText("How was Yusef's delivery?")).toBeInTheDocument();
    // Q4-11 review: no note box, so the buyer never writes words nobody reads.
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.click(screen.getByRole("button", { name: "Send rating" }));
    await waitFor(() => expect(state.sent).toEqual([["t1", 4]]));
    // Q4-11 review: the stars count 14 days after the DELIVERY (get_public_profile_stats reads confirmed_at), not the rating.
    expect(await screen.findByText("Thanks for rating Yusef. It counts in their stars 14 days after the delivery.")).toBeInTheDocument();
  });

  it("DEC-207: on a later visit it is one quiet button; nothing when the server says it is not this buyer's to rate", async () => {
    const { unmount } = show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
    const btn = await screen.findByRole("button", { name: "Rate Yusef's delivery" });
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(btn);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    unmount();
    state.open = false;
    const { container } = show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(container.textContent).toBe("");
  });

  it("DEC-207: Download My Data carries the buyer's own Helpr reviews, and the Helpr's once public without the writer", () => {
    const exp = body("export_my_data");
    const sec = exp.slice(exp.indexOf("jsonb_build_object('helpr_task_reviews'"));
    expect(sec.length, "export_my_data has a helpr_task_reviews section").toBeGreaterThan(40);
    expect(sec.slice(0, sec.indexOf("));") + 3).replace(/\s+/g, " ")).toContain(
      "CASE WHEN t.reviewer_id = v_uid THEN to_jsonb(t) ELSE to_jsonb(t) - 'reviewer_id' END ORDER BY t.created_at, t.id), '[]'::jsonb) FROM public.helpr_task_reviews t WHERE t.reviewer_id = v_uid OR (t.reviewee_id = v_uid AND EXISTS (SELECT 1 FROM public.helpr_tasks ht WHERE ht.id = t.task_id AND ht.status = 'confirmed' AND ht.confirmed_at <= now() - interval '14 days'))",
    );
  });

  it("DEC-207: \"I got it\" on a Helpr delivery marks the Helpr's rating, and the done card shows it beside the tip", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterDeliveryViews.tsx"), "utf8"));
    const gotIt = src.slice(src.indexOf("mutationFn: () => confirmReceived(taskId)"), src.indexOf("onError:", src.indexOf("mutationFn: () => confirmReceived(taskId)")));
    expect(gotIt).toMatch(/markReviewPrompt\(orderId\);\s+markHelprReviewPrompt\(taskId\);/);
    // FTUD-347: beside the tip, in the one after-delivery card.
    expect(src).toContain("return <HelprThanksCard taskId={taskId} helprFirstName={v.helpr_first_name} confirmedAt={v.confirmed_at} />;");
  });

  it("DEC-207: a Spanish buyer reads the rating card in Spanish", async () => {
    expect(Object.keys(esDeclDeliver)).toEqual(expect.arrayContaining(Object.keys(enDeclDeliver).filter((k) => k.startsWith("ddw.hr."))));
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
      expect(await screen.findByRole("button", { name: "Califique la entrega de Yusef" })).toBeInTheDocument();
    } finally {
      __resetLangForTests();
    }
  });

  it("DEC-207: a Spanish buyer reads helpr_task_leave_review's refusals in Spanish (the real rpcErrorMessage path)", async () => {
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      state.rpcError = "review_contact_info";
      markHelprReviewPrompt("t1");
      show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
      fireEvent.click((await screen.findAllByRole("radio"))[4]);
      fireEvent.click(screen.getByRole("button", { name: "Enviar calificación" }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Las reseñas no pueden incluir números de teléfono, correos ni enlaces."));
      // Every DC line the RPC can raise, in Spanish through the same table.
      const codes = ["account_restricted", "comment_too_long", "feature_disabled", "invalid_stars", "not_authenticated", "review_contact_info", "task_not_found"] as const;
      for (const code of codes) {
        expect(rpcErrorMessage("helpr_task_leave_review", { message: code }), code).toBe(esDeclErrors[`de.${code}`]);
      }
    } finally {
      __resetLangForTests();
    }
  });
});
