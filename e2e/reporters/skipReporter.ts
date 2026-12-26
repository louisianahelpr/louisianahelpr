/**
 * A skipped test is not a passed test. This reporter makes every skip VISIBLE
 * and makes an unjustified one FAIL THE RUN (docs/OPEN.md Q52, owner
 * 2026-09-23: "nothing is a false positive or going green if it's not truly
 * green"). On 2026-09-23 the nightly prod-audit skipped 17 tests for missing
 * prod fixtures and reported green.
 *
 * It also prints each FAILURE's reason as it happens. The other reporter keeps them all for the end, so a leg killed by its step
 * limit (prod-audit legs 1-3, #2245) left only a row of crosses and no reason in the log.
 *
 * Additive: it prints nothing for a passing test, so run it NEXT TO the normal reporter:
 *   npx playwright test … --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts
 * The log and the run summary are public, so what a spec or an error says goes
 * through publicError (SEC-01).
 * A `--reporter` flag REPLACES the config's reporters, so every CI invocation
 * must name this one too; src/test/e2eSkipsAreJustified.test.ts checks that.
 *
 * How a skip is judged: Playwright stamps each skip/fixme annotation with the
 * file:line of the call that made it. That line is looked up among the skip
 * sites found from source (e2e/skipSites.ts) and its verdict read from
 * e2e/skipAllowlist.ts. Only `justified` passes. A skip with no location, at an
 * unknown site, or at a `failure` site fails the run. A test skipped with NO
 * skip annotation (serial-mode tests after an earlier failure, or a run cut
 * short by maxFailures) is also a failure: it did not run.
 */
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sitesInSource, toRepoPath, type SkipSite } from "../skipSites";
import { entriesFor } from "../skipAllowlist";
import { publicError } from "./publicReporter";

interface Judged {
  test: string;
  where: string;
  reason: string;
  verdict: "justified" | "failure";
  why: string;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function judgeSkip(
  annotations: { type: string; description?: string; location?: { file: string; line: number } }[],
  sitesOf: (file: string) => SkipSite[],
  anyFailure: boolean,
): Omit<Judged, "test"> {
  const ann = annotations.find((a) => a.type === "skip" || a.type === "fixme");
  if (!ann) {
    return {
      where: "(no skip annotation)",
      reason: "",
      verdict: "failure",
      why: anyFailure
        ? "not run: an earlier test in its serial group failed (that failure already reds the run)"
        : "skipped with no skip call — the test never ran (maxFailures, interruption, or a harness bug)",
    };
  }
  const reason = publicError(ann.description, ann.location?.file);
  if (!ann.location) {
    return { where: "(no location)", reason, verdict: "failure", why: "skip carries no source location, so it cannot be matched to a justified site" };
  }
  const file = toRepoPath(REPO_ROOT, ann.location.file);
  const site = sitesOf(file).find((s) => s.line === ann.location!.line);
  const where = `${file}:${ann.location.line}`;
  if (!site) return { where, reason, verdict: "failure", why: "not a known skip site (e2e/skipSites.ts found no skip call on this line)" };
  const entries = entriesFor(file, site.text);
  if (entries.length !== 1) {
    return { where, reason, verdict: "failure", why: entries.length ? "ambiguous: several allowlist entries match this site" : "no entry in e2e/skipAllowlist.ts" };
  }
  return { where, reason, verdict: entries[0].verdict, why: entries[0].why };
}

/** Why one attempt failed, short enough to read in a CI log; null for a pass, a skip or an expected failure. */
export function failureNote(
  test: { expectedStatus: string; titlePath: () => string[]; location?: { file: string } },
  result: { status: string; retry: number; errors: { message?: string; value?: string; stack?: string }[] },
): string | null {
  if (result.status === "skipped" || result.status === test.expectedStatus) return null;
  const why = result.errors
    .map((e) => publicError(e.message ?? e.value, test.location?.file, e.stack))
    .filter(Boolean)
    .map((m) => (m.length > 700 ? `${m.slice(0, 700)}...` : m))
    .join("\n");
  const title = test.titlePath().filter(Boolean).join(" > ");
  return `[failed now] ${title}${result.retry ? ` (retry ${result.retry})` : ""}\n${(why || `no error text; status ${result.status}`).replace(/^/gm, "    ")}`;
}

export default class SkipReporter implements Reporter {
  private root?: Suite;
  private cache = new Map<string, SkipSite[]>();

  onBegin(_config: FullConfig, suite: Suite) {
    this.root = suite;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const note = failureNote(test, result);
    if (note) console.log(note);
  }

  private sitesOf = (file: string): SkipSite[] => {
    let s = this.cache.get(file);
    if (!s) {
      try {
        s = sitesInSource(file, readFileSync(resolve(REPO_ROOT, file), "utf8"));
      } catch {
        // Unreadable file: no sites, so every skip in it is judged "not a
        // known skip site" and FAILS the run — the safe direction.
        s = [];
      }
      this.cache.set(file, s);
    }
    return s;
  };

  async onEnd(result: FullResult): Promise<{ status?: FullResult["status"] } | undefined> {
    const tests: TestCase[] = this.root?.allTests() ?? [];
    const anyFailure = tests.some((t) => t.outcome() === "unexpected");
    const judged: Judged[] = tests
      .filter((t) => t.outcome() === "skipped")
      .map((t) => {
        const last = t.results[t.results.length - 1];
        const anns = [...t.annotations, ...(last?.annotations ?? [])];
        return { test: `${toRepoPath(REPO_ROOT, t.location.file)} › ${t.titlePath().slice(3).join(" › ")}`, ...judgeSkip(anns, this.sitesOf, anyFailure) };
      });
    const bad = judged.filter((j) => j.verdict === "failure");
    const ok = judged.length - bad.length;

    const lines = [
      `SKIPPED: ${judged.length} (${ok} justified, ${bad.length} UNJUSTIFIED — each counts as a failure)`,
      ...judged.map((j) => `  ${j.verdict === "failure" ? "✗ UNJUSTIFIED" : "· justified  "} ${j.test}\n      at ${j.where}${j.reason ? ` — "${j.reason}"` : ""}\n      ${j.why}`),
    ];
    console.log("\n" + lines.join("\n"));

    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) {
      const md = [
        `### Playwright skips: ${judged.length} (${ok} justified, **${bad.length} unjustified = failure**)`,
        "",
        ...(judged.length ? ["| verdict | test | site | reason |", "|---|---|---|---|"] : []),
        ...judged.map((j) => `| ${j.verdict === "failure" ? "**FAIL**" : "justified"} | ${j.test.replace(/\\/g, "\\\\").replace(/\|/g, "\\|")} | ${j.where} | ${(j.reason || j.why).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ")} |`),
        "",
      ].join("\n");
      try {
        appendFileSync(summary, md + "\n");
      } catch {
        /* the console block above still lands in the log */
      }
    }

    if (bad.length && result.status === "passed") {
      console.log(`FAIL: ${bad.length} test(s) skipped without a justified reason (e2e/skipAllowlist.ts). A skip is not a pass.`);
      return { status: "failed" };
    }
    return undefined;
  }

  printsToStdio() {
    return false;
  }
}
