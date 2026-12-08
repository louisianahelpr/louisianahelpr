/**
 * Polish audit 11-27 #106 (rest; front-door/terms--out-390--1.png): after the landing (landingCurlyApostrophes1127),
 * the auth screens, Check your email, Unsubscribe, the banned screen, the 404 and Legal (Terms, Privacy, Community
 * Rules) still printed straight apostrophes ("Passwords don't match", "This link isn't valid") and Legal read AI-made
 * with em dashes ("marketplace — we don't perform jobs"). Their words use the curly ’ now, and an em dash between two
 * thoughts became a period, colon or comma. The page title "Not found — Helpr" keeps the site's title pattern.
 *
 * Inventory: every string literal and JSX text in those files (the TypeScript parser, comments never read).
 *
 * @mutate src/pages/auth/ResetPassword.tsx | fail(wl("fd.reset.noMatchStop", "Passwords don’t match.")); | fail(wl("fd.reset.noMatchStop", "Passwords don't match."));
 * @mutate src/pages/info/legal/TermsSection.tsx | We connect people. We don’t do the work. | We connect people — we don’t do the work.
 * @mutate src/pages/info/legal/PrivacySection.tsx | <li><strong className="text-foreground">Sentry</strong>: crash | <li><strong className="text-foreground">Sentry</strong> — crash
 * @mutate src/pages/auth/Unsubscribe.tsx | "You’re unsubscribed" | "You're unsubscribed"
 * @mutate src/pages/info/legal/TermsSection.tsx | We don’t give tax advice; | We don&apos;t give tax advice;
 * @mutate src/components/ErrorBoundary.tsx | "Reload Helpr to keep going. We’ve logged it." | "Reload Helpr to keep going. We've logged it."
 * @mutate src/components/SectionBoundary.tsx | `Couldn’t load ${this.props.label}.` | `Couldn't load ${this.props.label}.`
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const DIRS = ["src/pages/auth", "src/pages/auth/signup", "src/pages/auth/signupPending", "src/pages/auth/completeProfile", "src/pages/info/legal"];
const FILES = [
  ...DIRS.flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(d, f))),
  "src/pages/info/Legal.tsx",
  "src/pages/info/NotFound.tsx",
  // FTU-1609: every "something failed" surface speaks with the same apostrophe.
  "src/components/RouteErrorBoundary.tsx",
  "src/components/ErrorBoundary.tsx",
  "src/components/SectionBoundary.tsx",
  "src/components/ui/ErrorState.tsx",
];
/** Kept on purpose: the browser tab title pattern used site-wide. */
const KEPT_DASH = new Set(["Not found — Helpr"]);

/** Every prose string (string literal, template part, JSX text) in a file, with comments never read. */
function prose(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) return;
    // An error's message goes to the error log, not the screen.
    if (ts.isNewExpression(n) && n.expression.getText(sf) === "Error") return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      if (/ /.test(n.text)) out.push(n.text);
    } else if (n.kind === ts.SyntaxKind.JsxText) {
      const t = n.getText(sf).trim();
      if (t) out.push(t);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const COPY = FILES.flatMap((f) => prose(f).map((s) => ({ f, s })));

describe("auth, 404 and Legal words: one apostrophe, no em dash between thoughts (#106)", () => {
  it("inventory: the copy is read, and it already uses the curly apostrophe", () => {
    expect(FILES.length).toBeGreaterThan(30);
    expect(COPY.length).toBeGreaterThan(400);
    expect(COPY.filter(({ s }) => s.includes("’")).length).toBeGreaterThan(60);
  });

  it("no straight apostrophe inside a word", () => {
    expect(COPY.filter(({ s }) => /[A-Za-z](?:'|&apos;)[A-Za-z]/.test(s)).map(({ f, s }) => `${f}: ${s.slice(0, 80)}`)).toEqual([]);
  });

  it("no spaced em dash in the words (a period, colon or comma instead)", () => {
    expect(COPY.filter(({ s }) => /(^|\s)—(\s|$)/.test(s) && !KEPT_DASH.has(s.trim())).map(({ f, s }) => `${f}: ${s.slice(0, 80)}`)).toEqual([]);
  });
});
