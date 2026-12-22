/**
 * TOAST COPY FOLLOWS THE APP'S COPY RULES — every toast, from the inventory (Q228).
 *
 * Toasts are the largest body of user-facing copy in the app, and until
 * 2026-09-26 nobody had read them as a set. The sweep that day, over the
 * inventory scripts/toast-inventory.mjs builds from the TypeScript AST of
 * src/, found (counts measured that day, before → after the fix):
 *
 *   - RAW ERROR TEXT: 49 toasts could show an error's own `.message` —
 *     `toast.error(err instanceof Error ? err.message : "…")`, `"Export
 *     failed: " + error.message`, `(err as Error).message || "Action failed"`
 *     — so a PostgREST, WebKit or supabase-js string ("Failed to send a
 *     request to the Edge Function", "new row violates row-level security")
 *     reached a person as if it were advice. 43 now go through
 *     userFacingError(), which keeps a human sentence and drops a machine
 *     one; the 7 that carry copy the app wrote itself are RAW_ERROR_EXEMPT.
 *   - an error title with no closing punctuation next to hundreds that have
 *     one (43 → 0 outside message-ending templates), a title with a
 *     description ending in "." against the label style of the rest (4 → 0),
 *     "!" (4 → 0), an emoji "⚠️ Warning:" prefix on a toast already styled as
 *     an error (1 → 0), "You must be logged in." where the app says "sign in"
 *     everywhere else (2 → 0), a lowercase "helpr" (2 → 0), and a bare
 *     "Action failed" / "Export failed" / "Payout failed" / "Send failed" with
 *     no next step (9 → 0).
 *
 * Each check below reads the same leaves the inventory records: every value a
 * title or description can evaluate to, following same-file variables,
 * helper functions and `fail(msg)` closures (copyLeaves in the script). The
 * app's error mappers (ERROR_MAPPERS) are trusted for their error argument
 * only — their fallback is shown verbatim, so it is swept like any literal.
 *
 * COPY HELPERS (Q?toast-helper-copy, 2026-10-17): a toast whose copy is
 * `helper(…)`, with `helper` in this file or imported from a repo module
 * (src/lib/cancelRefundCopy.ts, a re-export included), is read through to what
 * that helper returns, and so is each `${phrase}` hole bound to a string in
 * the same file. Before this, moving the cancel toasts into cancelRefundCopy.ts
 * (ready/sec-a-1017-12) dropped every one of their sentences out of the
 * inventory and out of every check below. An error mapper's OWN sentences
 * (its generic fallback) are swept too; its reads of the error are what it
 * exists to vet, so those are not raw.
 *
 * Not checked here, and why: copy from another module that reaches a toast as
 * a parameter or a table lookup (the 'opaque' leaves), and strings that are
 * already guarded elsewhere — "Helper" (helprNotHelperInCopy.test.ts), an
 * interpolated message followed by ". " (serverMessageSentenceEnd.test.ts),
 * functions.invoke transport errors (edgeFunctionErrorReachesTheUser.test.ts).
 *
 * @mutate src/components/PayoutSetupForm.tsx | toast.error(userFacingError(err, wordInLang("mny.ps.dashFailed", "Couldn’t open your Stripe dashboard. Try again in a moment."))); | toast.error(err instanceof Error ? err.message : wordInLang("mny.ps.dashFailed", "Couldn’t open your Stripe dashboard. Try again in a moment."));
 * @mutate src/components/admin/AdminExport.tsx | toast.error(userFacingError(queryErr, "Couldn’t export that. Try again.")); | toast.error("Export failed: " + queryErr.message);
 * @mutate src/components/profile/SubscriptionTab.tsx | toast.error(err.message); | toast.error("Couldn’t start checkout. Try again.");
 * @mutate src/components/admin/AdminUserNotes.tsx | "Couldn’t save that note. Try again." | "Couldn't save that note — try again"
 * @mutate src/pages/profile/AutoTip.tsx | "Couldn’t save these settings. Try again." | "Couldn't save these settings — try again"
 * @mutate src/lib/i18n/enMessages.ts | "msg.strike1": "Sharing contact info or taking business off-platform isn’t allowed. | "msg.strike1": "⚠️ Warning: Sharing contact info or taking business off-platform isn't allowed.
 * @mutate src/lib/i18n/enMessages.ts | "Sign in to continue." | "You must be logged in."
 * @mutate src/components/admin/AdminUserNotes.tsx | "Couldn’t save that note. Try again." | "Please try to save that note again."
 * @mutate src/lib/fileExport.ts | download it from Louisiana Helpr on the web. | download it from helpr on the web.
 * @mutate src/components/admin/AdminMarketing.tsx | toast.error(userFacingError(e, "Couldn’t send that. Try again.")); | toast.error("Send failed");
 * @mutate scripts/toast-inventory.mjs | if (ext) return returnedExpressions(ext.fn).flatMap((e) => copyLeaves(e, ext.sf, depth + 1, seen, fragment)); | if (ext) return [];
 * @mutate scripts/toast-inventory.mjs | const helper = ts.isCallExpression(node) ? copyHelperOf(node, sf) : null; | const helper = null;
 * @mutate scripts/toast-inventory.mjs | return own ? { fn: own, sf } : importedFunction(sf, local, hops + 1); | return own ? { fn: own, sf } : null;
 * @mutate scripts/toast-inventory.mjs | if (i === node.templateSpans.length - 1 && s.literal.text === "" && phrases.length) endings = phrases.map((l) => l.text); | if (false) endings = phrases.map((l) => l.text);
 * @mutate scripts/toast-inventory.mjs | return [...fallback, ...own]; | return fallback;
 * (PHONE_IN_USE_MESSAGE reaches the member through saveMyPhone's answer, not a toast literal: its wording is pinned in
 *  src/lib/mutationResult.phoneInUse.test.ts.)
 * @mutate src/lib/cancelRefundCopy.ts | Job cancelled. Most of your payment comes back | Job cancelled! Most of your payment comes back
 * @mutate src/lib/declutter/errors.ts | const GENERIC = "That didn’t work on our end. Try again in a minute."; | const GENERIC = "Something went wrong. Try again.";
 * @mutate src/lib/shops/errors.ts | const GENERIC = "Couldn’t do that just now. Check your connection and try again."; | const GENERIC = "Something went wrong. Try again.";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { ERROR_MAPPERS, copyLeaves, inventory, toastCalls, walk } from "../../scripts/toast-inventory.mjs";
import type { CopyDescription } from "../../scripts/toast-inventory.mjs";

const ROOT = path.resolve(__dirname, "../..");

interface Leaf {
  file: string;
  line: number;
  kind: string;
  slot: string;
  hasDescription: boolean;
  type: "literal" | "template" | "raw" | "opaque";
  text: string;
  fragment: boolean;
  /** The file the leaf's text is written in: the call site, or the copy helper it calls. */
  src: string;
  /** Set when a template ends in a phrase hole (`…, then ${retry}`): how each phrase ends it. */
  endings?: string[];
}

function leaves(): Leaf[] {
  const out: Leaf[] = [];
  for (const f of walk(path.join(ROOT, "src")).sort()) {
    const { sf, rel, calls } = toastCalls(f, readFileSync(f, "utf8"));
    for (const c of calls) {
      const hasDescription = c.copy.some((x) => x.slot === "description");
      for (const piece of c.copy) {
        for (const l of copyLeaves(piece.node, sf)) {
          out.push({ file: rel, line: l.line, kind: c.kind, slot: piece.slot, hasDescription, type: l.type, text: l.text, fragment: l.fragment, src: l.src, endings: l.endings });
        }
      }
    }
  }
  return out;
}

const ALL = leaves();
const COPY = ALL.filter((l) => l.type === "literal" || l.type === "template");
const where = (l: Leaf) => (l.src === l.file ? `${l.file}:${l.line}` : `${l.src}:${l.line} (toast in ${l.file})`);
const at = (l: Leaf) => `${where(l)} ${JSON.stringify(l.text)}`;
/** Admin screens are read by staff; deploy/queue vocabulary is theirs. */
const isAdmin = (l: Leaf) => /\/admin\//.test(l.file) || /pages\/Admin/.test(l.file);
const FAILURE_KINDS = new Set(["toast.error", "toast.warning", "errorToast"]);

/**
 * Error mappers whose generic fallback is the vague "Something went wrong"
 * sentence, found when the mappers' own copy began to be swept (2026-10-17).
 * Keyed by `src: text`. Fixing the copy is Q?toast-helper-vague (these are the
 * Declutter / quotes / category-suggestion / Shops mappers, owned by the hub lanes).
 * An entry that no longer reproduces fails below.
 */
// @two-way src/test/toastCopy.test.ts:stale VAGUE_MAPPER_FALLBACK_KNOWN entry
// Q1988 (11-01): all four fallbacks now say what to do next, so the list is empty; it stays two-way.
const VAGUE_MAPPER_FALLBACK_KNOWN = new Set<string>([]);

/**
 * Error text the app WROTE, shown through `.message` on purpose. Keyed by
 * `file: expression`. An entry that no longer reproduces fails below.
 */
// @two-way src/test/toastCopy.test.ts:stale RAW_ERROR_EXEMPT entry
const RAW_ERROR_EXEMPT: Record<string, string> = {
  "src/components/JobBoostDialog.tsx: data.message":
    "JOB-222 (audit 12-03): a success toast, not an error. create-boost-payment's included-boost answer, whose message is only ever its own two sentences (\"Job boosted. It's included with …\" and the credits-left line).",
  "src/pages/post-job/useJobSubmit.ts: notesLeak.message":
    "JOB-072 (audit 12-03): notesContactLeak() (src/lib/contactLeakField.ts) returns contactLeakFieldError()'s own sentence for the access or materials note, written by the app; no error object is read.",
  "src/pages/profile/StrSettings.tsx: ${syncError}":
    "connectedToastText(saved.syncError) (strSettingsHelpers.ts), from firstSyncError(): str-ical-sync's results[0].error, which is only ever sanitizeSyncError()'s copy (supabase/functions/str-ical-sync/syncError.ts: the not-a-public-calendar-link, too-large and could-not-load sentences); the raw transport error goes to the function log only.",
  "src/components/guarantee/HelprGuaranteePanel.tsx: e.message":
    "guaranteeErrorText(): only a GuaranteeError's message, which is copy from GUARANTEE_RPC_ERROR_COPY (src/lib/guarantee/errorCopy.ts) or the module's own GENERIC line; any other error gets GENERIC, never its own text.",
  "src/pages/profile/Profile.tsx: phoneResult.message":
    "saveMyPhone's refusal (src/lib/phoneSave.ts): phoneInUseMessage, rpcErrorMessage copy or PHONE_SAVE_COPY, all written by the app; an unknown error is thrown, never returned.",
  "src/components/browseMap/useShowMyLocation.ts: geo.message":
    "useUserLocation's error state; every message is a failWith(\"…\") literal written in that hook, never a platform error.",
  "src/components/admin/marketing/MarketingQueue.tsx: issues[0].message":
    "validateDraft() issues (marketingTypes.ts): every message is copy written in that validator.",
  "src/components/profile/SubscriptionTab.tsx: err.message":
    "only inside `err instanceof IapBlockedError`, whose message is the pre-purchase gate's copy written for the member.",
  "src/components/profile/profileEditForm/usePortfolio.ts: err.message":
    "assertUploadablePortfolioImage throws only UnsupportedPortfolioImageError / PortfolioImageTooLargeError, whose messages are app copy.",
};

describe("toast copy (Q228)", () => {
  it("the inventory is real and matches what these checks read", () => {
    const inv = inventory(ROOT);
    expect(inv.summary.calls).toBeGreaterThan(500);
    expect(COPY.length).toBeGreaterThan(500);
    // Every call the inventory lists is a call these checks walked.
    const walked = new Set(ALL.map((l) => `${l.file}:${l.kind}`));
    const missing = inv.toasts.filter((t) => (t.title || t.description || t.promise) && !walked.has(`${t.file}:${t.kind}`));
    expect(missing).toEqual([]);
  });

  it("no toast shows an error's own machine text unless the app wrote it", () => {
    const raw = ALL.filter((l) => l.type === "raw");
    const keys = [...new Set(raw.map((l) => `${l.file}: ${l.text}`))];
    const unexempt = raw.filter((l) => !Object.prototype.hasOwnProperty.call(RAW_ERROR_EXEMPT, `${l.file}: ${l.text}`)).map((l) => `${where(l)} ${l.slot}: ${l.text}`);
    expect(unexempt, "route it through userFacingError(err, \"<human fallback>\") (src/lib/userFacingError.ts)").toEqual([]);
    const stale = Object.keys(RAW_ERROR_EXEMPT).filter((k) => !keys.includes(k));
    expect(stale, "stale RAW_ERROR_EXEMPT entry — the raw read is gone, remove the entry").toEqual([]);
  });

  it("no title is empty", () => {
    expect(COPY.filter((l) => l.slot === "title" && !l.fragment && !l.text.trim()).map(at)).toEqual([]);
  });

  it("a failure toast standing alone ends its sentence", () => {
    // A template that ends in an interpolated message leaves the ending to the
    // message (serverMessageSentenceEnd.test.ts owns that seam).
    const endsInMessage = (t: string) => /\$\{[^}]*(message|Message|error|Error|msg|reason|copy)[^}]*\}$/.test(t);
    const bad = COPY.filter(
      (l) => l.slot === "title" && !l.fragment && !l.hasDescription && FAILURE_KINDS.has(l.kind) && l.text.trim() && !(l.endings ?? [l.text]).every((t) => /[.?!…)]$/.test(t.trim())) && !(l.type === "template" && endsInMessage(l.text)),
    );
    expect(bad.map(at), "end it with . or ?").toEqual([]);
  });

  it("a title with a description is a label, not a sentence", () => {
    const bad = COPY.filter((l) => l.slot === "title" && !l.fragment && l.hasDescription && /[^.]\.$/.test(l.text.trim()));
    expect(bad.map(at), "drop the period; the description carries the sentence").toEqual([]);
  });

  it("no exclamation marks and no emoji", () => {
    expect(COPY.filter((l) => /!/.test(l.text)).map(at)).toEqual([]);
    expect(COPY.filter((l) => /\p{Extended_Pictographic}/u.test(l.text)).map(at)).toEqual([]);
  });

  it("one failure pattern: “Couldn’t <verb> <thing>. Try again.” (FTU-1612)", () => {
    // arrivalRule.ts holds the server's own refusal words, shared word for word with the job gates; not a toast sentence.
    const failures = COPY.filter((l) => FAILURE_KINDS.has(l.kind) && !/_shared\/arrivalRule\.ts/.test(at(l)));
    expect(failures.length).toBeGreaterThan(300);
    // ${…} holes are code, so a quote inside one is not copy.
    const words = (l: Leaf) => l.text.replace(/\$\{[^}]*\}/g, "…");
    const off = failures.filter((l) => / — |[A-Za-z]'[A-Za-z]|try again\?|\bplease\b/i.test(words(l)));
    expect(off.map(at), "two sentences, a curly apostrophe, no “please”, no question").toEqual([]);
  });

  it("no vague failure: every 'X failed' says what to do next", () => {
    const vague = /something went wrong|an? (unknown |unexpected )?error (occurred|happened)|^unknown error|^oops|^error\.?$/i;
    const bareFailed = /^[\w\s]*\bfailed\.?$/i;
    const flagged = COPY.filter((l) => !l.fragment && (vague.test(l.text.trim()) || (l.slot === "title" && !l.hasDescription && bareFailed.test(l.text.trim()))));
    const key = (l: Leaf) => `${l.src}: ${l.text.trim()}`;
    expect(flagged.filter((l) => !VAGUE_MAPPER_FALLBACK_KNOWN.has(key(l))).map(at)).toEqual([]);
    const stale = [...VAGUE_MAPPER_FALLBACK_KNOWN].filter((k) => !flagged.some((l) => key(l) === k));
    expect(stale, "stale VAGUE_MAPPER_FALLBACK_KNOWN entry — the vague fallback is gone, remove the entry").toEqual([]);
  });

  it("a copy helper's sentences are in the inventory and swept (Q?toast-helper-copy)", () => {
    const inv = inventory(ROOT);
    // Every toast copy piece that is `helper(…)` with `helper` imported from a
    // repo module, read here from each file's own imports (not through the
    // scanner's resolver), so a resolver that stops following them goes red.
    const viaImport: { at: string; name: string; piece: CopyDescription | null | undefined }[] = [];
    for (const f of walk(path.join(ROOT, "src")).sort()) {
      const { sf, rel, calls } = toastCalls(f, readFileSync(f, "utf8"));
      const imported = new Map<string, string>();
      for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || st.importClause?.isTypeOnly || !st.importClause?.namedBindings || !ts.isNamedImports(st.importClause.namedBindings)) continue;
        const spec = (st.moduleSpecifier as ts.StringLiteral).text;
        if (spec.startsWith("@/") || spec.startsWith(".")) for (const el of st.importClause.namedBindings.elements) if (!el.isTypeOnly) imported.set(el.name.text, spec);
      }
      for (const c of calls) {
        for (const p of c.copy) {
          let n: ts.Node = p.node;
          while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
          if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) continue;
          const name = n.expression.text;
          if (!imported.has(name) || Object.prototype.hasOwnProperty.call(ERROR_MAPPERS, name)) continue;
          const entry = inv.toasts.find((t) => t.file === rel && t.line === c.line);
          const piece = p.slot === "title" ? entry?.title : p.slot === "description" ? entry?.description : entry?.promise?.[p.slot.slice("promise.".length)];
          viaImport.push({ at: `${rel}:${c.line} ${name}`, name, piece });
        }
      }
    }
    expect(viaImport.length).toBeGreaterThan(10);
    expect(viaImport.filter((v) => !v.piece?.from || !v.piece.branches?.length).map((v) => v.at), "the inventory must record what the imported helper returns").toEqual([]);

    // The cancel toasts' own sentences: every string written in
    // cancelRefundCopy.ts that has a space in it (copy; a bare token such as a
    // gift status is not), bar its import, is a leaf the checks above read.
    const helper = "src/lib/cancelRefundCopy.ts";
    const hsf = ts.createSourceFile(helper, readFileSync(path.join(ROOT, helper), "utf8"), ts.ScriptTarget.Latest, true);
    const written: string[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isImportDeclaration(n)) return;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (/\s/.test(n.text)) written.push(n.text);
      } else if (ts.isTemplateExpression(n)) written.push(n.head.text + n.templateSpans.map((s) => "${" + s.expression.getText(hsf) + "}" + s.literal.text).join(""));
      ts.forEachChild(n, visit);
    };
    visit(hsf);
    expect(written.length).toBeGreaterThan(5);
    const swept = new Set(COPY.filter((l) => l.src === helper).map((l) => l.text));
    expect(written.filter((w) => !swept.has(w)), `strings in ${helper} the toast checks no longer read`).toEqual([]);
  });

  it("one vocabulary: sign in, Helpr, and no role or internal nouns outside admin", () => {
    expect(COPY.filter((l) => /\blog(ged)? ?(in|out)\b|\blogin\b/i.test(l.text)).map(at), "the app says 'sign in'").toEqual([]);
    expect(COPY.filter((l) => /(^|[^@.\w])helprs?\b/.test(l.text)).map(at), "'Helpr' is capitalised").toEqual([]);
    const roleOrInternal = /\b(as a (helpr|poster|customer|client)|posters?|customers?|clients?|taskers?|tasks?|RPC|PGRST\w*|supabase|postgres|database|migration|edge function|undefined|null|NaN|Error:)\b/i;
    expect(COPY.filter((l) => !isAdmin(l) && roleOrInternal.test(l.text)).map(at), "every account posts and works; say 'the person who posted this job', and never name an internal").toEqual([]);
  });
});
