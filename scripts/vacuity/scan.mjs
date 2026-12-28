/**
 * STATIC VACUITY SCAN — the part that needs no registration and therefore
 * works on all 132 guards from day one.
 *
 * It answers one question per class, and only questions a parser can answer
 * honestly. Where a parser cannot decide (class (e), literal-scan vs
 * semantic), it says so and defers to the mutation runner rather than
 * inventing a heuristic verdict.
 *
 *   (a) EMPTY-INVENTORY.  A guard that reads the world, iterates what it
 *       found, and asserts per member is GREEN when it found nothing.
 *       `expect(offenders).toEqual([])` is one executed assertion and zero
 *       proof. Detector: corpus read + iteration/offender-list, and nowhere
 *       in the file an assertion that the corpus is non-empty.
 *       Fix: one line — expect(FILES.length).toBeGreaterThan(<floor>).
 *
 *   (b) MOUNT-WIRING.  A component test that renders the component itself
 *       proves the component works, never that anything mounts it. Detector:
 *       import graph over src/** — for each component under test, is any
 *       ancestor up to MOUNT_DEPTH (3) levels up rendered by any test anywhere?
 *
 *   (d) SELF-REFERENTIAL INVENTORY.  A hand-written list in the test file
 *       that is both the input and the oracle. Detector: iteration over a
 *       literal declared in the test, whose assertions reference nothing but
 *       that literal.
 */
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { REPO, read, guardFiles, edgeGuardFiles } from "./lib.mjs";

const parseFresh = (rel, src) =>
  ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, /\.tsx$/.test(rel) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
// The last file parsed is kept: a scan asks one file three or four questions in a row (its imports, the components it
// renders, the hooks it calls), and each parsed it again. One file only, compared by its text, so nothing is held or stale.
let lastParsed = { rel: "", src: "", sf: null };
const parse = (rel, given) => {
  const src = given ?? read(rel);
  if (!lastParsed.sf || lastParsed.rel !== rel || lastParsed.src !== src) lastParsed = { rel, src, sf: parseFresh(rel, src) };
  return lastParsed.sf;
};

/** Calls that reach outside the test file for their inventory. */
const WORLD = new Set([
  "readdirSync", "readdir", "globSync", "glob", "walk", "walkSync",
  "execFileSync", "execSync", "readFileSync", "statSync", "existsSync",
]);

/** Matchers that constitute a FLOOR — proof the inventory was not empty. */
const FLOOR = new Set([
  "toBeGreaterThan", "toBeGreaterThanOrEqual",
]);
const LEN_MATCH = new Set(["toHaveLength", "toBe", "toEqual", "toBeCloseTo"]);

const name = (n) =>
  ts.isIdentifier(n) ? n.text : ts.isPropertyAccessExpression(n) ? n.name.text : "";

function walk(node, fn) {
  fn(node);
  node.forEachChild((c) => walk(c, fn));
}

/** Unwrap `expect(X).not.toFoo(a)` / `expect(X).resolves.toFoo(a)` into {arg, matcher, args, negated}. */
function asExpectCall(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const matcher = node.expression.name.text;
  let recv = node.expression.expression;
  let negated = false;
  while (ts.isPropertyAccessExpression(recv) && ["not", "resolves", "rejects"].includes(recv.name.text)) {
    if (recv.name.text === "not") negated = !negated;
    recv = recv.expression;
  }
  if (!ts.isCallExpression(recv) || name(recv.expression) !== "expect") return null;
  return { subject: recv.arguments[0], matcher, args: node.arguments, negated };
}

function num(n) {
  if (!n) return null;
  if (ts.isNumericLiteral(n)) return Number(n.text);
  if (ts.isPrefixUnaryExpression(n) && ts.isNumericLiteral(n.operand)) return -Number(n.operand.text);
  return null;
}

/** Is this expression a size/length read? */
const isSizeRead = (n) =>
  n && ts.isPropertyAccessExpression(n) && (n.name.text === "length" || n.name.text === "size");

/** Does this module specifier name app code (not a package, not another test file)? */
function isAppModule(spec, rel) {
  let p = spec;
  if (p.startsWith("@/")) p = "src/" + p.slice(2);
  else if (p.startsWith(".")) p = path.posix.normalize(path.posix.join(path.posix.dirname(rel), p));
  else return false;
  return !p.startsWith("src/test/") && !/\.(test|spec)$/.test(p.replace(/\.[cm]?[jt]sx?$/, ""));
}

/**
 * Names in a test file whose value comes from the app: imported from app code, read from disk, or worked out from
 * one of those. Follows declarations until nothing new is found.
 */
function appValueNames(sf, rel) {
  const names = new Set();
  const decls = []; // [bound names, the node their value comes from]
  const bound = (b, out = []) => {
    if (ts.isIdentifier(b)) out.push(b.text);
    else for (const e of b.elements) if (!ts.isOmittedExpression(e)) bound(e.name, out);
    return out;
  };
  walk(sf, (n) => {
    if (ts.isImportDeclaration(n) && n.importClause && !n.importClause.isTypeOnly && isAppModule(n.moduleSpecifier.text, rel)) {
      const { name: def, namedBindings: nb } = n.importClause;
      if (def) names.add(def.text);
      if (nb && ts.isNamespaceImport(nb)) names.add(nb.name.text);
      if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) if (!e.isTypeOnly) names.add(e.name.text);
    }
    if (ts.isVariableDeclaration(n) && n.initializer) decls.push([bound(n.name), n.initializer]);
    if (ts.isFunctionDeclaration(n) && n.name && n.body) decls.push([[n.name.text], n.body]);
  });
  for (let grew = true; grew; ) {
    grew = false;
    for (const [ids, from] of decls) {
      if (ids.every((i) => names.has(i)) || !readsApp(from, names, rel)) continue;
      for (const i of ids) names.add(i);
      grew = true;
    }
  }
  return names;
}

/** Does this expression use an app value, read a file, or import app code? Property names and object keys do not count. */
function readsApp(node, names, rel) {
  let hit = false;
  const visit = (n) => {
    if (hit) return;
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isLabel = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n);
      if (!isLabel && names.has(n.text)) hit = true;
    } else if (ts.isCallExpression(n)) {
      if (WORLD.has(name(n.expression))) hit = true;
      const a = n.arguments[0];
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword && a && ts.isStringLiteralLike(a) && isAppModule(a.text, rel)) hit = true;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return hit;
}

/**
 * `[enSellForm["sf.photosSub"], CARD_HOLD_COPY.held(2500)]` is not a hand-written registry: every member is the app's
 * own value, so an assertion about the list alone fails when the app changes. ONE typed-in member and it is a registry.
 */
function listsAppValuesOnly(arr, names, rel) {
  return arr.elements.length > 0 && arr.elements.every((e) => readsApp(e, names, rel));
}

/** `src` overrides the on-disk text — used by the gate's own self-test. */
export function scanGuard(rel, src) {
  const sf = parse(rel, src);
  const res = {
    file: rel,
    worldReads: 0,
    iterations: 0,
    offenderAsserts: 0,
    floors: [],
    selfReferential: [],
    literalBindings: new Map(), // name -> declared-in-test array/object literal
  };

  const appNames = appValueNames(sf, rel);
  walk(sf, (n) => {
    if (ts.isCallExpression(n) && WORLD.has(name(n.expression))) res.worldReads++;

    // iteration shapes
    if (ts.isForOfStatement(n) && !ts.isArrayLiteralExpression(n.expression)) res.iterations++;
    if (ts.isCallExpression(n) && ["forEach", "flatMap"].includes(name(n.expression))) res.iterations++;
    if (ts.isCallExpression(n) && ts.isCallExpression(n.expression) && name(n.expression.expression).endsWith("each"))
      res.iterations++;

    // literal registries declared in the test itself
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const init = n.initializer;
      if ((ts.isArrayLiteralExpression(init) && !listsAppValuesOnly(init, appNames, rel)) || ts.isObjectLiteralExpression(init))
        res.literalBindings.set(n.name.text, init.getStart(sf));
    }

    const e = asExpectCall(n);
    if (!e) return;

    // FLOOR: expect(X.length).toBeGreaterThan(n) / toBe(n>0) / expect(X).toHaveLength(n>0)
    //        expect(X).not.toHaveLength(0) / expect(X).not.toEqual([])
    const v = num(e.args[0]);
    if (isSizeRead(e.subject)) {
      if (FLOOR.has(e.matcher) && !e.negated) res.floors.push(`${e.subject.getText(sf)} ${e.matcher}`);
      else if (LEN_MATCH.has(e.matcher) && !e.negated && v !== null && v > 0)
        res.floors.push(`${e.subject.getText(sf)} ${e.matcher}(${v})`);
    } else if (e.matcher === "toHaveLength") {
      if (!e.negated && v !== null && v > 0) res.floors.push(`${e.subject.getText(sf)} toHaveLength(${v})`);
      if (e.negated && v === 0) res.floors.push(`${e.subject.getText(sf)} not.toHaveLength(0)`);
    }

    // OFFENDER-LIST shape — the one that most needs a corpus floor
    if (!e.negated && ["toEqual", "toStrictEqual"].includes(e.matcher)) {
      const a = e.args[0];
      if (a && ts.isArrayLiteralExpression(a) && a.elements.length === 0) res.offenderAsserts++;
      if (a && ts.isObjectLiteralExpression(a) && a.properties.length === 0) res.offenderAsserts++;
    }
  });

  // (d) self-referential: iterate a literal declared here, assert only about it
  walk(sf, (n) => {
    let src = null, body = null, elem = null;
    if (ts.isForOfStatement(n) && ts.isIdentifier(n.expression)) {
      src = n.expression.text; body = n.statement;
      if (ts.isVariableDeclarationList(n.initializer) && ts.isIdentifier(n.initializer.declarations[0].name))
        elem = n.initializer.declarations[0].name.text;
    } else if (
      ts.isCallExpression(n) && name(n.expression) === "forEach" &&
      ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression)
    ) {
      src = n.expression.expression.text; body = n.arguments[0];
      const p = n.arguments[0]?.parameters?.[0];
      if (p && ts.isIdentifier(p.name)) elem = p.name.text;
    }
    if (!src || !body || !res.literalBindings.has(src)) return;

    const idsInAsserts = new Set();
    let sawAssert = false;
    walk(body, (m) => {
      const e = asExpectCall(m);
      if (!e) return;
      sawAssert = true;
      for (const a of [e.subject, ...e.args]) {
        if (!a) continue;
        walk(a, (x) => { if (ts.isIdentifier(x)) idsInAsserts.add(x.text); });
      }
    });
    if (!sawAssert) return;
    const foreign = [...idsInAsserts].filter(
      (i) => i !== src && i !== elem && !/^(expect|Object|Array|String|Number|Set|Map|JSON|Math|toBe|length)$/.test(i),
    );
    if (foreign.length === 0)
      res.selfReferential.push(`${src} (literal declared in this file) is both input and oracle`);
  });

  res.inventoryDriven = res.worldReads > 0 && (res.iterations > 0 || res.offenderAsserts > 0);
  res.classA = res.inventoryDriven && res.floors.length === 0;
  res.classD = res.selfReferential.length > 0;
  return res;
}

// ── (b) mount-wiring: import graph over src/** ───────────────────────────────
function srcFiles() {
  const out = [];
  const stack = [path.join(REPO, "src")];
  while (stack.length) {
    const d = stack.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      // vacuityGate.test.ts plants and deletes src/test/fixtures/vacuitySelfTest-<pid>-<id>/ while the suite runs;
      // reading it here races that delete (ENOENT in vacuityMountDepth, land 11-03). It is never app code.
      if (e.isDirectory()) { if (!e.name.startsWith("vacuitySelfTest-")) stack.push(p); }
      else if (/\.tsx?$/.test(e.name)) out.push(path.relative(REPO, p).split(path.sep).join("/"));
    }
  }
  return out;
}

const isTest = (f) => /\.(test|spec)\.tsx?$/.test(f);

/** Components a file RENDERS as JSX (not merely imports). */
function renderedComponents(rel) {
  const sf = parse(rel);
  const out = new Set();
  walk(sf, (n) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const t = n.tagName.getText(sf);
      if (/^[A-Z]/.test(t)) out.add(t.split(".")[0]);
    }
  });
  return out;
}

function importedLocal(rel) {
  const sf = parse(rel);
  const map = new Map(); // localName -> resolved repo-relative file (best effort)
  const resolve = (raw) => {
    let spec = raw;
    if (spec.startsWith("@/")) spec = "src/" + spec.slice(2);
    else if (spec.startsWith(".")) spec = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    else return null;
    return ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]
      .map((ext) => spec + ext)
      .find((p) => fs.existsSync(path.join(REPO, p)) && fs.statSync(path.join(REPO, p)).isFile()) ?? null;
  };
  walk(sf, (n) => {
    // A lazily loaded component mounts exactly like a static one:
    //   const X = lazy(() => import("./X"))  /  optionalLazy(() => import("./X"), "X")
    // Without this edge the module looked parentless and everything under it read as an isolated mount.
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isCallExpression(n.initializer)) {
      let spec = null;
      walk(n.initializer, (m) => {
        if (!spec && ts.isCallExpression(m) && m.expression.kind === ts.SyntaxKind.ImportKeyword && m.arguments[0] && ts.isStringLiteral(m.arguments[0]))
          spec = m.arguments[0].text;
      });
      const resolved = spec && /^[A-Z]/.test(n.name.text) ? resolve(spec) : null;
      if (resolved) map.set(n.name.text, resolved);
      return;
    }
    if (!ts.isImportDeclaration(n) || !ts.isStringLiteral(n.moduleSpecifier)) return;
    const resolved = resolve(n.moduleSpecifier.text);
    if (!resolved) return;
    const c = n.importClause;
    if (!c) return;
    if (c.name) map.set(c.name.text, resolved);
    if (c.namedBindings && ts.isNamedImports(c.namedBindings))
      for (const s of c.namedBindings.elements) map.set(s.name.text, resolved);
  });
  return map;
}

/** Names of hooks (`useX(...)`) a file calls directly. */
function calledHooks(rel) {
  const sf = parse(rel);
  const out = new Set();
  walk(sf, (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)) out.add(n.expression.text);
  });
  return out;
}

/** Local modules a file loads with a dynamic `import("...")` (resolved like importedLocal). */
function dynamicLocalImports(rel) {
  const sf = parse(rel);
  const out = new Set();
  walk(sf, (n) => {
    if (!ts.isCallExpression(n) || n.expression.kind !== ts.SyntaxKind.ImportKeyword) return;
    const a = n.arguments[0];
    if (!a || !ts.isStringLiteral(a)) return;
    let spec = a.text;
    if (spec.startsWith("@/")) spec = "src/" + spec.slice(2);
    else if (spec.startsWith(".")) spec = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    else return;
    const hit = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]
      .map((ext) => spec + ext)
      .find((p) => fs.existsSync(path.join(REPO, p)) && fs.statSync(path.join(REPO, p)).isFile());
    if (hit) out.add(hit);
  });
  return out;
}

/** `rendered` stands in for "every module a test renders": the guard passes one to prove the scan of the real tree still finds a gap. */
export function scanMountWiring({ rendered, graph = mountGraph() } = {}) {
  return findMountGaps(graph.mountedBy, rendered ?? graph.renderedByTests);
}

/** Who mounts whom, and what the tests render, read from the tree. Pass it back in as `graph` to ask twice of one read. */
export function mountGraph() {
  const all = srcFiles();
  const tests = all.filter(isTest);
  const prod = all.filter((f) => !isTest(f));

  // who mounts whom, in PRODUCTION code
  const mountedBy = new Map(); // module -> Set(parent modules)
  const rendersJsx = new Map(); // module -> does it render any component (memo)
  const drawsJsx = (m) => {
    if (!rendersJsx.has(m)) rendersJsx.set(m, renderedComponents(m).size > 0);
    return rendersJsx.get(m);
  };
  const edge = (target, parent) => {
    if (!mountedBy.has(target)) mountedBy.set(target, new Set());
    mountedBy.get(target).add(parent);
  };
  for (const f of prod) {
    const imports = importedLocal(f);
    for (const tag of renderedComponents(f)) {
      const target = imports.get(tag);
      if (!target || target === f) continue;
      edge(target, f);
    }
    // A hook that returns JSX (useContinueDayActions draws ContinueDaySheet) is mounted wherever it is CALLED:
    // nothing renders a hook as a tag, so without this edge everything it draws read as an isolated mount.
    for (const hook of calledHooks(f)) {
      const target = imports.get(hook);
      if (target && target !== f && /\.tsx$/.test(target) && drawsJsx(target)) edge(target, f);
    }
  }

  // which modules any test renders
  const renderedByTests = new Map(); // module -> Set(test files)
  for (const t of tests) {
    const imports = importedLocal(t);
    const tags = renderedComponents(t);
    for (const tag of tags) {
      const target = imports.get(tag);
      if (!target) continue;
      if (!renderedByTests.has(target)) renderedByTests.set(target, new Set());
      renderedByTests.get(target).add(t);
    }
    // A test that re-imports its subject per case (`const mod = await import("./X")`, under vi.resetModules, as
    // MarketingRedirect.test does for its platform mocks) renders it through a local alias the import map cannot
    // see. A rendering test's dynamic import of a local COMPONENT module (.tsx) counts as rendering it.
    if (tags.size) {
      for (const target of dynamicLocalImports(t)) {
        if (!/\.tsx$/.test(target)) continue;
        if (!renderedByTests.has(target)) renderedByTests.set(target, new Set());
        renderedByTests.get(target).add(t);
      }
    }
  }

  return { mountedBy, renderedByTests };
}

/**
 * How many production levels above a component a test may render and still
 * count as proving the mount: parent, grandparent, great-grandparent. A test
 * that renders an ancestor renders the whole chain below it (unless a level
 * is mocked, which the import graph cannot see), so a page test that reaches
 * a card three components down proves the card is mounted. Two levels missed
 * real chains (SellItForMe: DeclutterSellPage -> DeclutterSellView ->
 * SellOneScreen -> SellItForMe, lead 10-31).
 */
export const MOUNT_DEPTH = 3;

/**
 * The app's root component (lead 10-31). Only the main.tsx entry mounts it, and
 * no test can render it whole (it is every provider, router and gate at once),
 * so a component it mounts DIRECTLY is mounted on every app start: the root
 * itself is the proof. Only a direct child counts; a grandchild sits behind a
 * parent that may mount it conditionally, so it still needs a rendered
 * ancestor. (SignedInChrome, AppLockGate, ErrorBoundary, ForceUpdateGate,
 * RouteErrorBoundary.)
 */
export const APP_ROOTS = new Set(["src/App.tsx"]);

/**
 * Pure part of (b): `mountedBy` is module -> Set(production parents),
 * `renderedByTests` is module -> Set(test files that render it). A module a
 * test renders is a gap when nothing within MOUNT_DEPTH levels above it is
 * rendered by any test, unless an app root (APP_ROOTS) mounts it directly. An
 * app root that a test renders is never a gap itself: only the main.tsx entry
 * mounts it, on every app start. Nor does a rendered app root count as a
 * tested ancestor: a test that renders <App /> mocks most of the tree, so it
 * says nothing about the modules below it.
 */
export function findMountGaps(mountedBy, renderedByTests, depth = MOUNT_DEPTH, roots = APP_ROOTS) {
  const findings = [];
  for (const [mod, testSet] of renderedByTests) {
    if (roots.has(mod)) continue; // the app root itself: only main.tsx mounts it, on every start (same proof as APP_ROOTS)
    const parents = mountedBy.get(mod);
    if (!parents || parents.size === 0) continue; // a root/route: nothing mounts it
    if ([...parents].some((p) => roots.has(p))) continue; // the app root mounts it directly
    let level = new Set(parents);
    const seen = new Set([mod]);
    let covered = false;
    for (let d = 1; d <= depth && level.size && !covered; d++) {
      const next = new Set();
      for (const p of level) {
        if (seen.has(p)) continue;
        seen.add(p);
        // A rendered app root covers nothing below it: a test that renders <App />
        // with its children mocked reaches none of them.
        if (renderedByTests.has(p) && !roots.has(p)) { covered = true; break; }
        for (const g of mountedBy.get(p) ?? []) next.add(g);
      }
      level = next;
    }
    if (!covered)
      findings.push({ module: mod, tests: [...testSet], parents: [...parents] });
  }
  return findings.sort((a, b) => a.module.localeCompare(b.module));
}

export function scanAll() {
  const guards = guardFiles();
  const edge = edgeGuardFiles();
  return {
    // NOT `.map(scanGuard)`: Array.map passes (el, index, array), so the
    // index would arrive as the `src` override and every parse would blow up.
    guards: guards.map((g) => scanGuard(g)),
    edge: edge.map((g) => scanGuard(g)),
    mount: scanMountWiring(),
  };
}
