/**
 * Fix queue 1203, packet Q1-05, DEC-569 review: "Refund the buyer" (declutter_admin_flagged_sale_to_problem) opens a
 * reporter_side 'system' problem, and both sides of the order read it. Their order card said "Nobody has confirmed
 * this handover for 60 days." on a freshly paid order (every system problem was the 60-day one), and the sides box
 * quoted the note: the private check reason (declutter_item_private.ai_flag_reason), "an admin chose to refund the
 * buyer" and an instruction meant for admins. The note is now one plain sentence with no flag, the order card has its
 * own line for it (dpr.systemCheck), and the 60-day problem keeps dpr.system.
 *
 * The note fed to the screens below is the literal the newest definition of the function inserts, so the SQL and the
 * screens are proven together. The SQL runs verbatim in src/test/pglite/declutterAdminSalesWaitingOnACheck.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx | isCheckProblem(problem) ? t("dpr.systemCheck") : t("dpr.system") | t("dpr.system")
 * @mutate src/lib/declutter/handover.ts | .select("id, order_id, reporter_side, reason, buyer_wants, decide_by, note") | .select("id, order_id, reporter_side, reason, buyer_wants, decide_by")
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       {isCheckProblem(row) && <p | {false && <p
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | return isCheckProblem({ reporter_side: "system", note }) ? | return note.startsWith("Our automatic check flagged") ?
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { OpenProblem, OrderProblem } from "@/lib/declutter/handover";

const state = vi.hoisted(() => ({ problem: null as unknown }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchOrderProblem: async () => state.problem,
  handoverPhotoUrl: async () => null,
}));

import { isCheckProblem, CHECK_PROBLEM_NOTE_START } from "@/lib/declutter/checkProblem";
import { ProblemOpenNote } from "@/components/declutter/DeclutterProblemOpen";
import { DeclutterProblemSides } from "@/components/declutter/DeclutterProblemSides";

const FLAG = "A weapon in the photo";
const TITLE = "Oak dresser";

/** The note declutter_admin_flagged_sale_to_problem inserts (its newest definition), with a title and flag filled in. */
function checkNote(): string {
  const def = blankSqlComments(effectiveDefs("supabase/migrations").get("declutter_admin_flagged_sale_to_problem")?.stmt ?? "");
  const m = /VALUES \(o\.id, NULL, 'system', 'other',\s*([\s\S]*?),\s*'\{\}'/.exec(def);
  expect(m, "the INSERT's note").not.toBeNull();
  const expr = m![1];
  // A plain literal, or format('...', title, flag): fill each %s in order so a flag in the note would show.
  const lit = /'((?:[^']|'')*)'/.exec(expr)![1].replace(/''/g, "'");
  const args = [TITLE, FLAG];
  // DBU-15: the money sentence is added for a paid sale only (a free item or a trade holds no money).
  const paidTail = /CASE WHEN o\.paid_with = 'free' THEN '' ELSE '((?:[^']|'')*)' END/.exec(expr)?.[1].replace(/''/g, "'") ?? "";
  return lit.replace(/%s/g, () => args.shift() ?? "") + paidTail;
}

function sides(side: "buyer" | "seller", note: string) {
  state.problem = { id: "p1", reporter_side: "system", reason: "other", note, photo_paths: [], status: "open", created_at: "2026-12-07T14:00:00Z" } satisfies Partial<OrderProblem>;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterProblemSides orderId="o1" side={side} /></QueryClientProvider>);
}

const openNote = (p: Partial<OpenProblem>, side: "buyer" | "seller") =>
  render(<ProblemOpenNote problem={{ id: "p1", order_id: "o1", reporter_side: "system", reason: "other", ...p } as OpenProblem} side={side} />);

afterEach(() => { cleanup(); __resetLangForTests(); });

describe("DEC-569: the buyer and seller view of a sale sent to Problems after its check", () => {
  it("the note the function writes carries no flag, no admin's choice and no instruction for admins", () => {
    const note = checkNote();
    expect(note).toBe("Louisiana Helpr is taking a second look at this item before the sale goes ahead. The money stays held until we decide.");
    expect(note.startsWith(CHECK_PROBLEM_NOTE_START)).toBe(true);
    expect(note).not.toContain(FLAG);
    expect(note).not.toMatch(/admin|refund|whose fault|60 days/i);
  });

  for (const side of ["buyer", "seller"] as const) {
    it(`the ${side}'s order card never says 60 days and never shows the flag`, async () => {
      const note = checkNote();
      const card = openNote({ note }, side);
      expect(card.container.textContent).toContain("Our team is taking a second look at this item before the sale goes ahead.");
      expect(card.container.textContent).not.toMatch(/60 days/);
      cleanup();
      const box = sides(side, note);
      expect((await screen.findByText(/Louisiana Helpr's report:/)).closest("p")?.textContent).toBe(`Louisiana Helpr's report: "${note}"`);
      expect(box.container.textContent).not.toContain(FLAG);
      expect(box.container.textContent).not.toMatch(/60 days|an admin chose|whose fault/);
    });
  }

  it("the 60-day problem still says 60 days, in English and Spanish, and the check one has its own Spanish line", async () => {
    const sixty = "Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.";
    expect(isCheckProblem({ reporter_side: "system", note: sixty })).toBe(false);
    expect(openNote({ note: sixty }, "buyer").container.textContent).toContain("Nobody has confirmed this handover for 60 days.");
    cleanup();
    // An older app build read no note: a system problem with none stays the 60-day words.
    expect(openNote({}, "seller").container.textContent).toContain("Nobody has confirmed this handover for 60 days.");
    cleanup();
    expect(isCheckProblem({ reporter_side: "buyer", note: checkNote() })).toBe(false);
    setLang("es");
    await ensureLangLoaded();
    const es = openNote({ note: checkNote() }, "buyer").container.textContent ?? "";
    expect(es).toContain("Nuestro equipo está revisando este artículo otra vez antes de que siga la venta.");
    expect(es).not.toMatch(/60 días/);
  });

  it("the order card's read asks for the note, both ways (without it every system problem is the 60-day one)", () => {
    const lib = blankComments(readFileSync("src/lib/declutter/handover.ts", "utf8"));
    expect(lib).toContain('.select("id, order_id, reporter_side, reason, buyer_wants, decide_by, note")');
    expect(lib).toContain('.select("id, order_id, reporter_side, reason, decide_by, note")');
  });

  it("the admin Problems card heading reads the same opening words", () => {
    const problems = blankComments(readFileSync("src/components/admin/settings/DeclutterProblemsCard.tsx", "utf8"));
    expect(problems.length).toBeGreaterThan(20000);
    expect(problems).toContain('return isCheckProblem({ reporter_side: "system", note }) ?');
    expect(problems).not.toContain("Our automatic check flagged");
    // Deciding a check problem never lifts the check's payout hold by itself: the card says where the flag is, that
    // the hold freezes all the seller's pay, and that the admin is asked about lifting it (FTUD DeclutterCheckHoldPrompt).
    expect(problems).toMatch(/\{isCheckProblem\(row\) && <p [^>]*data-check-hold-note="">The check's flag is on Sales waiting on a check, below\. The seller's payout hold holds all their pay, Helpr jobs too\. Once you decide, we'll ask if you want to lift it\./);
  });
});
