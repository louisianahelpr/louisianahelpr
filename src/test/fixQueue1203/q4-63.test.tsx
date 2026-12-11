/**
 * Fix queue 1203, Q4-63 (Declutter: problems, refunds and returns, DeclutterRefundRequest part 1). One test per
 * finding, named by its id. Findings: Deep audits 1203/Declutter/findings.json (DEC-) and First-time user audit 1203/
 * full-audit-findings-from-journal.json (FTU-). The server half of DEC-250 is proven on the real chain in
 * src/test/pglite/declutterRefundAskAdmin.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |           {v.can_report && <DeclutterRefundAskUs requestId={r.id} who={who} onDone={refresh} />} |           {null}
 * @mutate src/components/declutter/DeclutterRefundAskUs.tsx |     mutationFn: () => askAdminAfterNo(requestId, note), |     mutationFn: () => askAdminAfterNo(requestId, ""),
 * @mutate src/components/declutter/DeclutterRefundAskUs.tsx |         onConfirm={() => ask.mutate(undefined, { onSettled: () => setConfirming(false) })} |         onConfirm={() => setConfirming(false)}
 * @mutate supabase/migrations/20261210231500_q4_63_dec250_refund_note_tag_stays_whole.sql |   IF r.status <> 'declined' OR r.problem_id IS NOT NULL THEN |   IF r.problem_id IS NOT NULL THEN
 * DEC-250 review: the one tap's why is said in the reader's language, with no doubled stop, and a ']' in the note can't
 * break the tag (the server half: case 5 of src/test/pglite/declutterRefundAskAdmin.pglite.mjs).
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |   if (declined) return declined[1] ? t("dpr.why.declinedAdds", { note: declined[1].trim() }) : t("dpr.why.declined"); |   if (declined) return why;
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |   return t("dpr.refundWhy", { why: refundWhyWords(why, t) }).replace(/([.!?…])\.$/, "$1"); |   return t("dpr.refundWhy", { why: refundWhyWords(why, t) });
 * @mutate supabase/migrations/20261210231500_q4_63_dec250_refund_note_tag_stays_whole.sql | '. The buyer adds: ' \|\| replace(v_note, ']', ')') | '. The buyer adds: ' \|\| v_note
 * @mutate src/lib/i18n/enDeclPanels.ts |   "drr.buyerSent": "{amount} was refunded.", |   "drr.buyerSent": "{amount} was refunded to your card.",
 * @mutate src/lib/i18n/enDeclRefund.ts |   "drf.takeBody": "{amount} comes back to you the way you paid, and you keep the item. This ends your refund request.", |   "drf.takeBody": "{amount} comes back to your card, and you keep the item. This ends your refund request.",
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { trackedFiles } from "@/test/helpers/trackedFiles";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import ts from "typescript";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ view: null as unknown, askedUs: [] as unknown[][], problem: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/problemPhotos", () => ({ PROBLEM_PHOTO_MAX: 3, PROBLEM_FORM_PHOTOS_READY: false, REFUND_FORM_PHOTOS_READY: false }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "auto", picked_up_at: null, seller_confirmed_at: null }),
  fetchOrderProblem: async () => state.problem,
  handoverPhotoUrl: async () => null,
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => state.view,
  askAdminAfterNo: async (...a: unknown[]) => { state.askedUs.push(a); return { result: "to_admin" }; },
}));

import { DeclutterRefundPanel, settledRefundWords } from "@/components/declutter/DeclutterRefundRequest";
import { DeclutterProblemSides } from "@/components/declutter/DeclutterProblemSides";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

const BASE: RefundRequestView = {
  order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: false, can_report: true, items_cents: 4000, full_refund_cents: 4120, delivery_kept_cents: 0, request: null,
};
const DECLINED = {
  id: "r1", status: "declined" as const, reason: "not_received" as const, note: "Nothing on the porch.", answer_by: "2026-10-24T18:00:00Z",
  offer_cents: null, offer_answer_by: null, declined_at: "2026-10-23T19:00:00Z", return_by: null, returned_at: null,
  report_until: "2026-10-24T19:00:00Z", refund_cents: null, refund_status: null, created_at: "2026-10-23T18:00:00Z",
};

function show(view: RefundRequestView) {
  state.view = view;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterRefundPanel orderId="o1" who="Nikki" /></QueryClientProvider>);
}
afterEach(() => { cleanup(); state.askedUs = []; });

describe("Q4-63", () => {
  it("DEC-250: after the seller's no, one tap (with an optional note) asks us to decide; no report form to retype", async () => {
    show({ ...BASE, request: DECLINED });
    expect(await screen.findByText(/Think something's still wrong\? Ask us to decide by .+\./)).toBeTruthy();
    // The old path: the generic report form with its own reasons (no "I didn't get it") and a required note.
    expect(screen.queryByText("Ask Louisiana Helpr to look")).toBeNull();
    expect(screen.queryByText("I felt unsafe")).toBeNull();
    fireEvent.change(screen.getByLabelText("Anything to add? (optional)"), { target: { value: "I checked twice." } });
    fireEvent.click(screen.getByRole("button", { name: "Ask us to decide" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("We read what you and Nikki sent and decide. The money stays held until then.")).toBeTruthy();
    expect(state.askedUs).toEqual([]);
    fireEvent.click(within(sheet).getByRole("button", { name: "Ask us" }));
    await waitFor(() => expect(state.askedUs).toEqual([["r1", "I checked twice."]]));
  });

  it("DEC-250: no button once the server says the window closed, or when Louisiana Helpr already decided", async () => {
    const { unmount } = show({ ...BASE, can_report: false, request: { ...DECLINED, report_until: null } });
    expect(await screen.findByText(/Nikki said no to a refund\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask us to decide" })).toBeNull();
    unmount();
    show({ ...BASE, request: { ...DECLINED, admin_decided: true } });
    await screen.findByText(/Louisiana Helpr decided/);
    expect(screen.queryByRole("button", { name: "Ask us to decide" })).toBeNull();
  });

  it("DEC-250: the server sends only a declined, undecided request of the caller's own, inside the problem window", () => {
    // Q5-16: read the live definition (a later migration restates declutter_refund_request_to_admin in the same family), and
    // the REVOKE from the migrations as a whole, so no one file is pinned.
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const sql = blankSqlComments(defs.get("declutter_refund_ask_admin")?.stmt ?? "")
      + blankSqlComments(readdirSync(resolve(ROOT, "supabase/migrations")).filter((n) => n.endsWith(".sql")).map((n) => read(`supabase/migrations/${n}`)).join("\n"));
    expect(sql).toMatch(/IS DISTINCT FROM 'buyer' THEN\s+RAISE EXCEPTION 'refund_not_found'/);
    expect(sql).toMatch(/IF r\.status <> 'declined' OR r\.problem_id IS NOT NULL THEN/);
    expect(sql).toMatch(/IF NOT public\.declutter_problem_window_open\(o\.id\) THEN/);
    expect(sql).toMatch(/PERFORM public\.declutter_refund_request_to_admin\(r\.id,/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_refund_ask_admin\(uuid, text\) FROM PUBLIC, anon;/);
    // Spanish twins for every new word.
    for (const k of ["drf.askUs", "drf.askUsAdd", "drf.askUsTitle", "drf.askUsBody", "drf.askUsSend", "drf.askUsSent", "drf.askUsNotYet"] as const) {
      expect(enDeclRefund[k]).toBeTruthy();
      expect(esDeclRefund[k]).toBeTruthy();
    }
  });

  it("DEC-232 FTU-0816: no refund line tells a gift-card buyer it all went back to their card", () => {
    const lines = [
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "succeeded" }),
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "pending" }),
      settledRefundWords("buyer", { refund_cents: 1200, refund_status: "settled_by_hand" }),
      enDeclRefund["drf.takeBody"], enDeclRefund["drf.fullIs"], enDeclPanels["drr.buyerSent"], enDeclPanels["drr.buyerOnWay"],
    ];
    for (const l of lines) expect(l).not.toMatch(/your card/);
    expect(settledRefundWords("buyer", { refund_cents: 1200, refund_status: "pending" })).toBe("$12 is on its way back to you.");
    // A failed or held refund never says it is coming back.
    for (const s of ["failed", "held_for_review"]) expect(settledRefundWords("buyer", { refund_cents: 1200, refund_status: s })).not.toMatch(/on its way|coming back/);
    expect(read("src/components/declutter/CancelledOrderNote.tsx")).not.toMatch(/refunded to your card/);
  });
});

/**
 * DEC-607 (ratchet): Declutter screens that print English words straight from JSX, outside t(), stay English when a
 * member picks Español. 43 files on 12-03; 12 on 12-10 (the refund, problem and cancelled-order files of this packet
 * are clean); 0 on 12-11 (ShipOrderPanel and ShipToMe moved their words to enDeclShip/esDeclShip); 2 measured 12-10 on fx/Q4-97-1205 (FTU-1311 took the Wanted cards and I have this sheet off; the other eight were already clean on train/ftux-1203). The list below is exact: a file that moves its words into the enDecl and esDecl dictionaries comes off it,
 * and a new file with English-only JSX text fails.
 */
// @mutate src/components/declutter/CancelledOrderNote.tsx | return ( | return (<><span>This is plain English text</span></>) \|\| (
const ENGLISH_JSX_FILES: string[] = [];

/** JSX text nodes of three or more words (parsed, so comments and strings inside {} do not count). */
export function englishJsxText(source: string): string[] {
  const sf = ts.createSourceFile("f.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    if (n.kind === ts.SyntaxKind.JsxText) {
      const text = n.getText(sf).replace(/\s+/g, " ").trim();
      if ((text.match(/[A-Za-z']+/g) ?? []).length >= 3) hits.push(text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe("Q4-63 DEC-607", () => {
  it("DEC-607: the scan sees English JSX text and ignores t() calls and comments", () => {
    expect(englishJsxText("const A = () => <p>Prices hold for 30 minutes.</p>;")).toEqual(["Prices hold for 30 minutes."]);
    expect(englishJsxText('const A = () => <p>{t("drf.ask")} {/* a comment of many words */}</p>;')).toEqual([]);
  });

  it("DEC-607: only the known Declutter files still print English-only JSX text; refunds, problems and cancelled orders are clean", () => {
    const files = trackedFiles("src/components/declutter").filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f) && !f.slice("src/components/declutter/".length).includes("/"));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((f) => englishJsxText(read(f)).length > 0);
    expect(offenders).toEqual(ENGLISH_JSX_FILES);
    for (const f of ["DeclutterRefundRequest", "CancelledOrderNote", "DeclutterProblemForm"]) {
      expect(englishJsxText(read(`src/components/declutter/${f}.tsx`))).toEqual([]);
    }
  });
});

// DEC-250 review: declutter_refund_ask_admin sends "the seller said no and the buyer asked Louisiana Helpr to decide" (and
// ". The buyer adds: <note>") into the problem note's "[Refund request: ...]" tag. Both sides' open-problem box said it
// as raw English, in Spanish too, and ended "twice.." when the note had its own stop.
describe("Q4-63 DEC-250 review: the one tap's why on the open problem", () => {
  const TAGGED = (why: string) => ({
    id: "p1", reporter_side: "buyer", reason: "not_received", status: "open", photo_paths: [], created_at: "2026-12-09T18:00:00Z",
    note: `Nothing was on the porch.\n\n[Refund request: ${why}]`,
  });
  const ASKED = "the seller said no and the buyer asked Louisiana Helpr to decide";
  function sides(why: string, side: "buyer" | "seller" = "seller") {
    state.problem = TAGGED(why);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o1" side={side} /></QueryClientProvider>);
  }
  const whyLine = async () => { await screen.findByText(/Nothing was on the porch\./); return document.querySelector("[data-problem-refund-why]")?.textContent; };
  afterEach(() => { __resetLangForTests(); });

  it("DEC-250: English, with and without the buyer's note; one stop at the end, the buyer's words as written", async () => {
    sides(`${ASKED}. The buyer adds: I checked twice.`);
    expect(await whyLine()).toBe("Sent to us as a refund request: the seller said no and the buyer asked us to decide. The buyer adds: I checked twice.");
    cleanup();
    sides(ASKED, "buyer");
    expect(await whyLine()).toBe("Sent to us as a refund request: the seller said no and the buyer asked us to decide.");
    cleanup();
    sides(`${ASKED}. The buyer adds: Did you look?`);
    expect(await whyLine()).toBe("Sent to us as a refund request: the seller said no and the buyer asked us to decide. The buyer adds: Did you look?");
    expect(document.body.textContent).not.toContain("Louisiana Helpr to decide");
    expect(document.body.textContent).not.toContain("[Refund request");
  });

  it("DEC-250: Spanish says it in Spanish, and keeps the buyer's own note", async () => {
    setLang("es");
    await ensureLangLoaded();
    sides(`${ASKED}. The buyer adds: Lo revisé dos veces.`);
    expect(await whyLine()).toBe("Nos llegó como solicitud de reembolso: el vendedor dijo que no y el comprador nos pidió decidir. El comprador agrega: Lo revisé dos veces.");
    cleanup();
    sides(ASKED);
    expect(await whyLine()).toBe("Nos llegó como solicitud de reembolso: el vendedor dijo que no y el comprador nos pidió decidir.");
    expect(document.body.textContent).not.toMatch(/seller said no|buyer adds/);
  });

  it("DEC-250: the newest declutter_refund_ask_admin sends a ']' in the note as ')', so the tag can't end early", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const ask = defs.get("declutter_refund_ask_admin");
    expect(ask?.file).toContain("20261210231500_q4_63_dec250_refund_note_tag_stays_whole.sql");
    expect(blankSqlComments(ask?.stmt ?? "")).toContain("'. The buyer adds: ' || replace(v_note, ']', ')')");
    // The request's own words give way to the tag, so left(..., 1000) can't cut its closing bracket.
    expect(blankSqlComments(defs.get("declutter_refund_request_to_admin")?.stmt ?? "")).toContain("btrim(left(btrim(r.note), 1000 - char_length(v_tag))) || v_tag");
  });
});

// DEC-607 (12-11): the last two English-only Declutter files, the shipped order's card and the "Ship it to me" picker.
describe("Q4-63 DEC-607: shipping words follow the language", () => {
  afterEach(() => { cleanup(); __resetLangForTests(); });

  it("DEC-607: the seller's next-step line and the picker's labels read in Spanish, and every ship.* key has a Spanish twin", async () => {
    const { enDeclShip } = await import("@/lib/i18n/enDeclShip");
    const { esDeclShip } = await import("@/lib/i18n/esDeclShip");
    expect(Object.keys(esDeclShip).sort()).toEqual(Object.keys(enDeclShip).sort());
    expect(Object.keys(enDeclShip).length).toBeGreaterThan(30);
    const { sellerShipNext } = await import("@/components/declutter/ShipOrderPanel");
    const { ShipToMe } = await import("@/components/declutter/ShipToMe");
    const label = { label_url: "https://x.test/l.pdf", label_state: "bought", service: "usps_ground_advantage", ship_by: null, packed_at: null, accepted_at: null, delivered_at: null, tracking_status: null } as never;
    setLang("es");
    await ensureLangLoaded();
    expect(sellerShipNext(label)).toMatchObject({ text: "Imprima la etiqueta y empáquelo" });
    expect(sellerShipNext({ ...(label as object), packed_at: "x" } as never)).toMatchObject({ text: "Déjelo en USPS" });
    render(<QueryClientProvider client={new QueryClient()}><ShipToMe sellerId="s1" picked={null} onPick={() => {}} /></QueryClientProvider>);
    expect(screen.getByText("Dirección")).toBeTruthy();
    expect(screen.getByText("Ciudad")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ver precios" })).toBeTruthy();
    expect(screen.queryByText("Street address")).toBeNull();
  });
});
