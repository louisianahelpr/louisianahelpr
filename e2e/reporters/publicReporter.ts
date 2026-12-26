/**
 * The reporter for every run on the live site (SEC-01). This repo is PUBLIC and
 * so are its job logs, and the admin screens leave the test accounts out, so a
 * name an assertion quotes there is a real member's. `list`, `line`, `dot`,
 * `github` and `html` print or keep the assertion as it is.
 *
 * What it prints: each test's result, file:line and title, and publicError() of
 * a failure. Everything `list` would have printed (whole errors, code frames,
 * what the specs and the web server wrote) goes to a file under
 * playwright-report/, written as the run goes, and the job uploads that folder
 * encrypted (.github/actions/safe-evidence). A spec's ::warning::, ::error:: or
 * ::notice:: line is still an annotation, with its message made public.
 *
 *   npx playwright test … --reporter=./e2e/reporters/publicReporter.ts,./e2e/reporters/skipReporter.ts
 *
 * Guard: src/test/liveRunLogsStayPublicSafe.test.ts.
 */
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult } from "@playwright/test/reporter";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publicText } from "../../scripts/lib/publicText.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Words Playwright, Node and fetch use in an error, whatever the spec. */
const TOOL_WORDS = new Set(
  (
    "error typeerror timeouterror assertionerror syntaxerror referenceerror aggregateerror test tests timeout timed out of ms s exceeded while running " +
    "beforeall beforeeach aftereach afterall hook waiting wait for until to be the a an and or in on at by is are was were not no with from than but got " +
    "expect locator page context browser frame request response received expected failed fail failure call log diff encrypted string substring pattern value values length array " +
    "object number element elements visible hidden enabled disabled stable attached detached editable checked focused intercepts pointer events subtree outside " +
    "viewport covered attempting click fill press hover tap check action scrolling into view if needed done retrying resolved unexpected strict mode violation " +
    "more greater less equal deep equality same match matching matched navigating navigation load loaded networkidle domcontentloaded goto has have been closed " +
    "target crashed worker process exited code signal screenshot snapshot retries retry attempt fetch get post patch put delete head options http https net " +
    "aborted refused reset connection network socket hang up status undefined null true false nan function cannot read properties reading json parse token " +
    "getbyrole getbytext getbylabel getbytestid getbyplaceholder first last nth filter evaluate tobe toequal tohavecount tobevisible tobehidden " +
    "tocontaintext tohavetext tohaveurl tobetruthy tobefalsy tobenull tobegreaterthan tobelessthan tobelessthanorequal tobegreaterthanorequal"
  ).split(/\s+/),
);

const TOKEN = /\p{L}[\p{L}\p{M}'’]*|\d{4}-\d\d-\d\d|\d{5,}(?!\d*ms\b)/gu;
const wordsOf = new Map<string, Set<string>>();

/** The words a source file is written in, its whole-line comments left out. */
function sourceWords(file: string): Set<string> {
  let words = wordsOf.get(file);
  if (!words) {
    let src: string;
    try {
      src = readFileSync(file, "utf8");
    } catch {
      // Unreadable: it vouches for no word, so more is hidden, never less.
      src = "";
    }
    words = new Set(src.replace(/^\s*(?:\/\/|\/\*|\*).*$/gm, "").replace(/\\[nrt]/g, " ").match(TOKEN) ?? []);
    wordsOf.set(file, words);
  }
  return words;
}

/** The files whose words may be printed: the spec, what it imports itself, and the files the error came through. */
function filesBehind(spec: string | undefined, stack = ""): string[] {
  const out = new Set<string>();
  if (spec) {
    out.add(spec);
    if (existsSync(spec)) {
      for (const [, rel] of readFileSync(spec, "utf8").matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)) {
        const at = resolve(dirname(spec), rel);
        const file = [at, `${at}.ts`, `${at}.tsx`].find((f) => /\.\w+$/.test(f) && existsSync(f));
        if (file) out.add(file);
      }
    }
  }
  for (const [file] of stack.matchAll(/\/[^\s():]+\.(?:ts|tsx|mjs)(?=:\d)/g)) {
    if (file.startsWith(REPO_ROOT) && !file.includes("/node_modules/")) out.add(file);
  }
  // Seed data holds people's names; it vouches for nothing.
  return [...out].filter((f) => !/seed/i.test(f));
}

/**
 * An error as a public log may show it. publicText() takes out what is quoted
 * or marked up, but specs also put screen text into a message bare
 * (`${found.excerpt}`), so on top of that a word is kept only when the spec's
 * own source or the test tool wrote it. A name read off a screen is in neither.
 */
export function publicError(text: string | undefined, spec?: string, stack?: string): string {
  const plain = String(text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*m/g, "")
    // The diff's lines are the page's text, unquoted when it spans lines.
    .replace(/^- Expected\b[^]*?(?=^Call log:|$(?![^]))/gm, "(diff in the encrypted log)\n");
  const known = filesBehind(spec, stack).map(sourceWords);
  return publicText(plain)
    .replace(TOKEN, (w: string) => (TOOL_WORDS.has(w.toLowerCase()) || known.some((k) => k.has(w)) ? w : "…"))
    .replace(/…(?:[\s,.'’-]*…)+/g, "…")
    .trim();
}

const MARK: Record<string, string> = { passed: "ok", skipped: "skipped", failed: "FAILED", timedOut: "TIMED OUT", interrupted: "INTERRUPTED" };

export default class PublicReporter implements Reporter {
  private root?: Suite;
  private readonly file: string;
  private readonly started = Date.now();

  constructor(options: { dir?: string } = {}) {
    const dir = options.dir ?? join(REPO_ROOT, "playwright-report", "full-output");
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, `${this.started}-${process.pid}.log`);
  }

  private keep(text: string) {
    appendFileSync(this.file, text.endsWith("\n") ? text : `${text}\n`, { mode: 0o600 });
  }

  private name(test: TestCase) {
    const [, project, , ...titles] = test.titlePath();
    return `[${project}] › ${relative(REPO_ROOT, test.location.file)}:${test.location.line} › ${titles.join(" › ")}`;
  }

  private reason(e: TestError, test?: TestCase) {
    const said = publicError(e.message ?? e.value, test?.location.file, e.stack);
    const short = said.length > 1500 ? `${said.slice(0, 1500)}…` : said;
    const at = e.location ? `\n    at ${relative(REPO_ROOT, e.location.file)}:${e.location.line}` : "";
    return `${(short || "no error text").replace(/^/gm, "    ")}${at}`;
  }

  private output(chunk: string | Buffer, test?: TestCase) {
    const text = String(chunk);
    this.keep(text);
    for (const line of text.split("\n")) {
      const m = /^::(error|warning|notice)(?: title=([^:]*))?[^:]*::(.*)$/.exec(line.trim());
      if (!m) continue;
      const title = m[2] ? ` title=${publicError(m[2], test?.location.file)}` : "";
      console.log(`::${m[1]}${title}::${publicError(m[3], test?.location.file)}`);
    }
  }

  onBegin(_config: FullConfig, suite: Suite) {
    this.root = suite;
    console.log(`Running ${suite.allTests().length} tests. The full output is in the job's encrypted evidence.`);
  }

  onStdOut(chunk: string | Buffer, test?: TestCase | void) {
    this.output(chunk, test ?? undefined);
  }

  onStdErr(chunk: string | Buffer, test?: TestCase | void) {
    this.output(chunk, test ?? undefined);
  }

  onError(error: TestError) {
    this.keep(`${error.stack ?? error.message ?? error.value ?? ""}\n${error.snippet ?? ""}`);
    console.log(`Error outside a test:\n${this.reason(error)}`);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const line = `${MARK[result.status] ?? result.status} ${this.name(test)}${result.retry ? ` (retry ${result.retry})` : ""} (${(result.duration / 1000).toFixed(1)}s)`;
    this.keep([line, ...result.errors.map((e) => `${e.stack ?? e.message ?? e.value ?? ""}\n${e.snippet ?? ""}`)].join("\n"));
    console.log(line);
  }

  onEnd(result: FullResult) {
    const by: Record<string, TestCase[]> = { unexpected: [], flaky: [], skipped: [], expected: [] };
    for (const t of this.root?.allTests() ?? []) by[t.outcome()].push(t);
    // The numbered headers and the "N passed" lines are what
    // scripts/vacuity/run.mjs reads (failureTail, ranSomething).
    [...by.unexpected, ...by.flaky].forEach((t, i) => {
      console.log(`\n  ${i + 1}) ${this.name(t)}`);
      for (const r of t.results) for (const e of r.errors) console.log(this.reason(e, t));
    });
    for (const [label, tests] of [["failed", by.unexpected], ["flaky", by.flaky], ["skipped", by.skipped], ["passed", by.expected]] as const) {
      if (tests.length) console.log(`  ${tests.length} ${label}`);
    }
    console.log(`  run ${result.status} in ${Math.round((Date.now() - this.started) / 1000)}s`);
  }

  /** True, so Playwright does not add its own `line` or `dot` beside this one. */
  printsToStdio() {
    return true;
  }
}
