/**
 * Fix queue 12-03, packet Q4-11, DEC-207's second half (Declutter small call S9: "Delivery Helprs can be reviewed after
 * 'I got it'"). The buyer rates the delivery Helpr: helpr_task_reviews + helpr_task_review_open +
 * helpr_task_leave_review (20261210130000), the Helpr's one star rating (get_public_profile_stats), and the card on the
 * buyer's done delivery that opens by itself right after "I got it" (markHelprReviewPrompt).
 * DB proof: src/test/pglite/helprTaskReviews.pglite.mjs (applied 3x green; NEW_MIGRATION=skip and MUTANT=customer,
 * window, blind, blocked each fail).
 *
 * @mutate supabase/migrations/20261210130000_helpr_task_reviews.sql |        AND t.customer_id = v_uid\n |        AND v_uid IN (t.customer_id, t.pickup_contact_id)\n
 * @mutate supabase/migrations/20261210130000_helpr_task_reviews.sql |       AND ht.confirmed_at <= now() - interval '14 days'\n |
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       markHelprReviewPrompt(taskId);\n |
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |   const [expanded, setExpanded] = useState(() => helprReviewPromptWaiting(taskId)); |   const [expanded, setExpanded] = useState(false);
 * @mutate src/components/declutter/HelprDeliveryReview.tsx |   if (reviewOpen.data !== true) return null; |   if (reviewOpen.isLoading) return null;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({ open: true as boolean, sent: [] as unknown[][] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/helprTasks/api", () => ({
  fetchHelprReviewOpen: async () => state.open,
  leaveHelprReview: async (...a: unknown[]) => { state.sent.push(a); },
}));

import { HelprDeliveryReview } from "@/components/declutter/HelprDeliveryReview";
import { clearHelprReviewPrompt, markHelprReviewPrompt } from "@/lib/declutter/reviewPrompt";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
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

  it("DEC-207: right after \"I got it\" the stars are open; the rating is sent with the words", async () => {
    markHelprReviewPrompt("t1");
    show(<HelprDeliveryReview taskId="t1" helprFirstName="Yusef" />);
    expect(await screen.findByText("How was Yusef's delivery?")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Careful with the dresser. " } });
    fireEvent.click(screen.getByRole("button", { name: "Send rating" }));
    await waitFor(() => expect(state.sent).toEqual([["t1", 4, "Careful with the dresser."]]));
    expect(await screen.findByText("Thanks for rating Yusef. It shows on their profile in 14 days.")).toBeInTheDocument();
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

  it("DEC-207: \"I got it\" on a Helpr delivery marks the Helpr's rating, and the done card shows it beside the tip", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterDeliveryViews.tsx"), "utf8"));
    const gotIt = src.slice(src.indexOf("mutationFn: () => confirmReceived(taskId)"), src.indexOf("onError:", src.indexOf("mutationFn: () => confirmReceived(taskId)")));
    expect(gotIt).toMatch(/markReviewPrompt\(orderId\);\s+markHelprReviewPrompt\(taskId\);/);
    expect(src).toMatch(/return <><HelprDeliveryReview taskId=\{taskId\} helprFirstName=\{v\.helpr_first_name\} \/><DeliveryTipPanel/);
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
});
