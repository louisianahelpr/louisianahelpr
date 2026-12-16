import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ViolationDialog, violationTitle } from "./ViolationDialog";
import { scanMessage } from "@/lib/messageScanner";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

/**
 * THE FAILURE THESE PREVENT
 *
 * This dialog previously received the violation label as a prop and rendered
 * neither it nor anything else: a title, a button, and blank space. A sender
 * whose legitimate message ("call me when you're outside") was blocked had no
 * statement of which words were the problem, so the only way forward was to
 * guess and retry — and a retry that still matched blocked them again.
 *
 * So every assertion below is on RENDERED TEXT, and specifically on the
 * offending substring, which is the one thing a label alone can never carry.
 * A test that only asserted the dialog opens would have passed against the
 * empty version.
 */

/** Drive the dialog from the real scanner, so the test cannot pass against a
 *  hand-written violation shape the app never actually produces. */
const scanned = (text: string) => scanMessage(text);

describe("ViolationDialog", () => {
  // Audit 12-1 Low #120: from the Apply sheet the person is writing an application, not a chat message.
  // @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx | violations={pendingViolations} where="application" | violations={pendingViolations}
  it("in an application the contact line says 'in your application', in chat it still says chat", async () => {
    const violations = scanned("Give me a ring on 504-555-0100 when you're close");
    expect(violations).toHaveLength(1);
    const { unmount } = render(<ViolationDialog where="application" violations={violations} onOpenChange={vi.fn()} />);
    expect(screen.getByText(/Phone numbers can't go in your application\./)).toBeInTheDocument();
    expect(screen.queryByText(/through Louisiana Helpr chat/)).toBeNull();
    unmount();
    render(<ViolationDialog violations={violations} onOpenChange={vi.fn()} />);
    expect(screen.getByText(/Phone numbers can't be sent in Helpr chat\./)).toBeInTheDocument();
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx", "utf8")).toContain('violations={pendingViolations} where="application"');
  });

  // Walk2 review of #120: every line of the Apply-sheet variant, not just the first clause of one sentence.
  // @mutate src/components/richMessageInput/ViolationDialog.tsx |   const app = where === "application"; |   const app = false;
  it("in an application with a phone number AND an email, no line says chat, thread or message (English and Spanish)", async () => {
    const both = scanned("Call 504-555-0100 or write ann@example.com");
    expect(new Set(both.map((v) => v.type))).toEqual(new Set(["phone_number", "email"]));
    const one = scanned("write me at ann@example.com");
    expect(one.map((v) => v.type)).toEqual(["email"]);
    const dialogText = () => document.body.textContent ?? "";
    for (const v of [both, one]) {
      const { unmount } = render(<ViolationDialog where="application" violations={v} onOpenChange={vi.fn()} />);
      const text = dialogText();
      expect(text).toMatch(/Your application wasn't sent/);
      expect(text).toMatch(/Edit application/);
      expect(text).not.toMatch(/\bchat\b|\bthread\b|\bmessage\b/i);
      unmount();
    }
    // The chat dialog keeps its own words.
    const { unmount } = render(<ViolationDialog violations={both} onOpenChange={vi.fn()} />);
    expect(dialogText()).toMatch(/can't be sent through Louisiana Helpr chat/);
    expect(dialogText()).toMatch(/Edit message/);
    unmount();
    // Every application line has a Spanish twin, and the Spanish says solicitud, never chat/hilo/mensaje.
    const appKeys = Object.keys(enMessages).filter((k) => k.startsWith("msg.vd.app."));
    expect(appKeys.length).toBeGreaterThan(6);
    for (const k of appKeys) expect((esMessages as Record<string, string>)[k], k).toBeTruthy();
    try {
      setLang("es");
      await ensureLangLoaded();
      for (const v of [both, one]) {
        const r = render(<ViolationDialog where="application" violations={v} onOpenChange={vi.fn()} />);
        const text = dialogText();
        expect(text).toMatch(/Su solicitud no se envió/);
        expect(text).toMatch(/Editar la solicitud/);
        expect(text).not.toMatch(/\bchat\b|\bhilo\b|\bmensaje\b|\bmessage\b/i);
        r.unmount();
      }
    } finally {
      __resetLangForTests();
    }
  });

  it("names the exact text that tripped the rule, not just that something did", () => {
    const violations = scanned("Give me a ring on 504-555-0100 when you're close");
    // Guard the guard: if the scanner stops matching this, the assertions
    // below would pass vacuously against an unopened dialog.
    expect(violations).toHaveLength(1);
    expect(violations[0].match).toContain("504-555-0100");

    render(<ViolationDialog violations={violations} onOpenChange={vi.fn()} />);

    // The substring from the user's own message must be on screen.
    expect(screen.getByText(/504-555-0100/)).toBeInTheDocument();
    // …and the rule that fired, as its own statement.
    expect(screen.getByText(/Phone number detected/i)).toBeInTheDocument();
    // …and what to do about it.
    expect(screen.getByText(/Remove or reword the quoted text/i)).toBeInTheDocument();
    // Board 85: a calm title, never "This Violates Platform Rules". JOB-536: and never "Kept private for now",
    // which promised the number would be shared later.
    expect(screen.getByRole("heading", { name: "Let's keep it on Helpr" })).toBeInTheDocument();
  });

  it("board 85 titles (JOB-536): contact -> keep it on Helpr; a payment app alone -> keep payment on Helpr; other off-app talk -> keep it on Helpr", () => {
    expect(violationTitle(["phone_number"])).toBe("Let's keep it on Helpr");
    expect(violationTitle(["email", "payment_app"])).toBe("Let's keep it on Helpr");
    expect(violationTitle(["payment_app", "direct_pay"])).toBe("Let's keep payment on Helpr");
    expect(violationTitle(["direct_pay"])).toBe("Let's keep it on Helpr");
  });

  it("explains the rule for the case that reads as a false positive", () => {
    // "call me when you're outside" was the message the report was written
    // about; since Messages audit M3 (2026-10-30) it passes the filter with no
    // contact detail beside it. "dm me when you're outside" is the same shape
    // and passes too since FTU-0461 (12-03). Real off-app talk ("skip the fee")
    // still trips the off-platform rule, so the dialog must explain it.
    expect(scanned("call me when you're outside")).toHaveLength(0);
    expect(scanned("dm me when you're outside")).toHaveLength(0);
    const violations = scanned("skip the fee when you're outside");
    expect(violations).toHaveLength(1);
    expect(violations[0].type).toBe("direct_pay");

    render(<ViolationDialog violations={violations} onOpenChange={vi.fn()} />);

    expect(screen.getByText(/skip the fee/i)).toBeInTheDocument();
    expect(screen.getByText(/moving the job off Louisiana Helpr/i)).toBeInTheDocument();
  });

  it("lists every distinct rule when a message trips more than one", () => {
    const violations = scanned("email me at joe@example.com or venmo me instead");
    const types = new Set(violations.map((v) => v.type));
    expect(types.has("email")).toBe(true);
    expect(types.has("payment_app")).toBe(true);

    render(<ViolationDialog violations={violations} onOpenChange={vi.fn()} />);

    expect(screen.getByText(/joe@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/venmo/i)).toBeInTheDocument();
    // AUD31-41: with two catches no explanation follows each bullet, so none may end in a dangling dash.
    // @mutate src/components/richMessageInput/ViolationDialog.tsx | {unique.length === 1 ? <>{" — "}{why(v.type)}</> : null} | {" — "}{unique.length === 1 ? why(v.type) : null}
    const items = screen.getAllByRole("listitem");
    expect(items.length).toBeGreaterThan(1);
    for (const li of items) expect(li.textContent ?? "").not.toMatch(/—\s*$/);
  });

  it("collapses a repeated match into one row to fix", () => {
    // The scanner reports one violation per match, so a number typed twice
    // arrives twice. Two identical bullets read as two separate problems.
    const violations = scanned("504-555-0100 — again, that's 504-555-0100");
    expect(violations.length).toBeGreaterThan(1);

    render(<ViolationDialog violations={violations} onOpenChange={vi.fn()} />);

    expect(screen.getAllByText(/504-555-0100/)).toHaveLength(1);
  });

  it("renders nothing when there is no violation", () => {
    render(<ViolationDialog violations={[]} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

// The dialog's entire reason to exist is printing the offending SUBSTRING —
// the one thing a label alone can never carry. Replace it with the rule key
// and the sender is back to guess-and-retry.
// @mutate src/components/richMessageInput/ViolationDialog.tsx | {excerpt(v.match)} | {v.type}
// @mutate src/components/richMessageInput/ViolationDialog.tsx |           title={violationTitle(unique.map((v) => v.type))} |           title={unique.length === 1 ? unique[0].label : "This Violates Platform Rules"}
// @mutate src/components/richMessageInput/ViolationDialog.tsx |   if (types.includes("payment_app")) return wordInLang("msg.vd.titlePay", "Let's keep payment on Helpr"); |   if (types.includes("payment_app")) return "Let's keep it on Helpr";
