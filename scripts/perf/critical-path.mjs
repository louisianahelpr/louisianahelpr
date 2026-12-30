#!/usr/bin/env node
/**
 * critical-path — what a cold load of each entry route must download, and in
 * how many dependent network rounds, read from the BUILT bundle (Q178).
 *
 * The browser discovers a module's static imports only after it has fetched
 * that module, so the number of dependent rounds is the depth of the static
 * import graph — unless a chunk is announced earlier by a
 * `<link rel="modulepreload">` in index.html (round 1) or by a preload list
 * that a dynamic import carries (`__vite__mapDeps`, fetched in parallel with
 * the route chunk itself).
 *
 *   node scripts/perf/critical-path.mjs            # table
 *   node scripts/perf/critical-path.mjs --json     # machine-readable
 *   node scripts/perf/critical-path.mjs --check    # CI budget (critical-path-budget.json)
 *   node scripts/perf/critical-path.mjs --boot-list  # files before the shell runs
 *
 * For each route it reports:
 *   rounds    dependent request rounds until the route's own chunk AND its
 *             static closure are all in hand (index.html = round 0)
 *   routeRound  the round in which the route's own page chunk is requested
 *   jsKB      gzip KB of every JS chunk on that path
 *   chunks    number of JS files on that path
 *
 * Fails loudly (throws; exit 2 from the CLI) if it cannot find the entry or a route chunk: a check
 * that silently reads nothing is the false green this repo keeps finding.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const DIST = process.env.CRITICAL_PATH_DIST || "dist";

/** Entry routes and the page chunk (file-name prefix) each one renders. */
export const ROUTES = [
  { path: "/", chunk: "Index" },
  { path: "/browse", chunk: "DashboardGuest" },
  { path: "/login", chunk: "Login" },
  { path: "/signup", chunk: "Signup" },
  // Signed-in representative (PD-020): useProfile + the job-list page's shared graph.
  { path: "/posts", chunk: "PostsPage" },
  // Where every signed-in visitor lands (AUD31-60/66): Home's own first screen.
  { path: "/home", chunk: "HomeDashboard" },
  // Q1158 (11-06): signed-in /jobs opens on Browse, and its first job card draws when this closure has run (lab, 375).
  { path: "/jobs", chunk: "JobsSection" },
  // The public Declutter item page (DECL-ITEM-SPEED, B67): every shared listing link lands here, cold. Lazy from App
  // after the boot graph (round 3), so its budget is the bytes its closure carries.
  { path: "/declutter/item/:id", chunk: "DeclutterItemPage" },
  // Admin's Dashboard and Money (Profile's Earnings tab, B72): the 2 s goal's admin and money screens.
  { path: "/admin", chunk: "Admin" },
  { path: "/profile", chunk: "Profile" },
  // Money itself: Profile's lazy Earnings tab, walked from its own chunk (its payout reads wait for this closure).
  { path: "/profile?tab=earnings", chunk: "EarningsTab" },
  // Admin's Dashboard KPI trend lines (lazy from KpiCard), walked from their own chunk: they were recharts.
  { path: "/admin?kpi-sparkline", chunk: "KpiSparkline" },
  // Declutter, started by the entry (declutterRoute.ts). B77: each tab's code is its own chunk, which declutterRoute.ts
  // starts beside the page (`with`: walked from the same round), so each row is the page plus the tab it opens on.
  // Browse is the default tab; Selling is DeclutterMineViews, and Buying DeclutterBuyingViews (Q178, 11-20: one module
  // put the cart and checkout on the Selling first screen).
  { path: "/declutter", chunk: "DeclutterPage", with: ["DeclutterBrowseView"], withHost: "declutterRoute" },
  // A member's tabs (DeclutterHomeView) load apart from the page (Q2705, 11-14); declutterRoute.ts starts them beside it.
  { path: "/declutter?tab=selling", chunk: "DeclutterPage", with: ["DeclutterMineViews", "DeclutterHomeView"], withHost: "declutterRoute" },
  { path: "/declutter?tab=buying", chunk: "DeclutterPage", with: ["DeclutterBuyingViews", "DeclutterHomeView"], withHost: "declutterRoute" },
  // The public pages a guest opens cold from a pin, a post or a sponsor email (speed 2026-11-20): every gift guide and the
  // 25 Days pages (/sponsor and /25days are one page chunk). pathPageRoute.ts starts each beside the app. Their budget
  // is what keeps signed-in code off them: their reads sat in signed-in-deep, whose static imports put ~95 files of
  // shops, rentals, declutter and job code on both (vite.config.ts public-page-reads).
  { path: "/gift-guides/:slug", chunk: "GiftGuides" },
  { path: "/sponsor", chunk: "SponsorPage" },
  // SPQ-02 / SPQ-03 (2026-12-28): the pages people open cold from an email, a search or a shared link. None had a row, so
  // nothing went red while each carried ~350 KB of signed-in code (bootReach.mjs directLinkSplit). /jobs/:id is a member's.
  { path: "/jobs/:id", chunk: "JobDetail", with: ["JobPage"], withHost: "pathPageRoute" },
  { path: "/help", chunk: "HelpCenter" },
  { path: "/support", chunk: "Support" },
  { path: "/reset-password", chunk: "ResetPassword" },
  { path: "/search", chunk: "SearchPage" },
  // Find a Helpr: a guest's page too, and where the hire ads and town pages send people. No row until 2026-12-29.
  { path: "/helprs", chunk: "FindHelprs" },
  { path: "/u/:handle", chunk: "PublicProfilePage" },
  { path: "/hire/:service/:town", chunk: "HireTownPage" },
  { path: "/404", chunk: "NotFound" },
];

function die(msg) {
  throw new Error(`critical-path: ${msg}`);
}

export function analyse(dist = DIST) {
  const assets = join(dist, "assets");
  if (!existsSync(join(dist, "index.html"))) die(`${dist}/index.html not found — run \`npx vite build\` first`);
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const files = readdirSync(assets).filter((f) => f.endsWith(".js"));
  const src = new Map(files.map((f) => [f, readFileSync(join(assets, f), "utf8")]));
  const gz = new Map(files.map((f) => [f, gzipSync(src.get(f)).length]));

  const entryMatch = html.match(/<script[^>]*type="module"[^>]*src="\/assets\/([^"]+\.js)"/);
  if (!entryMatch) die("no module entry <script> in index.html");
  const entry = entryMatch[1];
  const htmlPreloads = [...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]);

  const staticDeps = (f) => {
    const code = src.get(f);
    if (code == null) return [];
    const out = new Set();
    // import{a}from"./x.js" / import"./x.js" / export{a}from"./x.js" — never import("./x.js").
    for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["'`]\.\/([^"'`]+\.js)["'`]/g)) out.add(m[1]);
    return [...out];
  };
  // The preload list Vite attaches to each dynamic import in `host`:
  //   const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/a.js",...])))=>i.map(i=>d[i]);
  //   ...import(`./X.js`),__vite__mapDeps([3,1,2])...   (any quote style)
  // Returns target file -> [its preloaded deps].
  const dynamicImports = (host) => {
    const code = src.get(host) || "";
    const table = code.match(/m\.f\s*=\s*\[([^\]]*)\]/);
    const f = table ? [...table[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1].replace(/^.*\//, "")) : [];
    const out = new Map();
    for (const m of code.matchAll(/import\(\s*["'`]\.\/([^"'`]+\.js)["'`]\s*\)([^;]{0,40}?__vite__mapDeps\(\[([\d,\s]*)\]\))?/g)) {
      const deps = m[3] ? m[3].split(",").filter(Boolean).map((i) => f[Number(i)]).filter((d) => d && d.endsWith(".js")) : [];
      out.set(m[1], [...new Set([...(out.get(m[1]) || []), ...deps])]);
    }
    return out;
  };

  /** BFS the static graph from `roots` fetched at `round`; returns file -> round. */
  const walk = (roots, round, known) => {
    const at = new Map(known);
    let frontier = roots.filter((f) => !at.has(f));
    for (const f of frontier) at.set(f, round);
    while (frontier.length) {
      round++;
      const next = [];
      for (const f of frontier)
        for (const d of staticDeps(f))
          if (!at.has(d)) {
            at.set(d, round);
            next.push(d);
          }
      frontier = next;
    }
    return at;
  };

  // Round 1: the entry plus every modulepreload in index.html.
  let boot = walk([entry, ...htmlPreloads], 1, new Map());
  const entryRound = Math.max(...boot.values());
  // The app itself: src/entry.ts imports src/main.tsx dynamically. When the
  // entry has no such import (the pre-Q178 shape, main.tsx IS the entry),
  // the whole app is already in `boot`.
  const entryDyn = dynamicImports(entry);
  const mainChunk = files.find((f) => /^main-[\w-]{6,}\.js$/.test(f) && entryDyn.has(f));
  if (mainChunk) boot = walk([mainChunk, ...entryDyn.get(mainChunk)], entryRound + 1, boot);
  const bootRounds = Math.max(...boot.values());

  // A route's `with` chunks start in the same round as its page chunk (B77, /declutter's tabs), each with the preload
  // list its dynamic import in `withHost` carries.
  const chunkFile = (r, p) => {
    const f = files.find((x) => new RegExp(`^${p}-[\\w-]{6,}\\.js$`).test(x));
    if (!f) die(`no built chunk for ${r.path}'s ${p} (expected ${p}-<hash>.js)`);
    return f;
  };
  const withChunks = (r) => {
    if (!r.with) return [];
    const host = dynamicImports(chunkFile(r, r.withHost));
    return r.with.flatMap((p) => {
      const f = chunkFile(r, p);
      if (!host.has(f)) die(`${r.withHost} does not import ${p} for ${r.path}`);
      return [f, ...host.get(f)];
    });
  };
  const routes = ROUTES.map((r) => {
    const re = new RegExp(`^${r.chunk}-[\\w-]{6,}\\.js$`);
    const chunk = files.find((f) => re.test(f));
    if (!chunk) die(`no built chunk for ${r.path} (expected ${r.chunk}-<hash>.js)`);
    let at;
    let routeRound;
    if (boot.has(chunk)) {
      at = boot;
      routeRound = boot.get(chunk);
    } else if (entryDyn.has(chunk)) {
      // Started by the entry itself (src/boot/routePreload.ts), beside main.
      routeRound = entryRound + 1;
      at = walk([chunk, ...entryDyn.get(chunk), ...withChunks(r)], routeRound, boot);
    } else {
      // Otherwise the route's lazy import fires once the app graph has run.
      routeRound = bootRounds + 1;
      // DEC-606 moved some pages' preload lists out of main into the pageLists chunk (pageLists.mjs): read them there, or
      // such a page (/search) is walked one round per level, which no browser does.
      const hosts = [...boot.keys(), ...files.filter((f) => /^pageLists-[\w-]{6,}\.js$/.test(f))];
      const host = hosts.find((h) => dynamicImports(h).get(chunk)?.length) ?? hosts.find((h) => dynamicImports(h).has(chunk));
      const deps = host ? dynamicImports(host).get(chunk) : [];
      at = walk([chunk, ...deps, ...withChunks(r)], routeRound, boot);
    }
    const onPath = [...at.keys()];
    // Why each file is on the path (--check prints it for an over-budget route): the chunk whose static import first
    // reached it from the page chunk and its `with` chunks, "boot", or "preload list" (named only by a dynamic
    // import's __vite__mapDeps, not by any static import from the page).
    const via = {};
    for (const f of onPath) if (boot.has(f)) via[f] = "boot";
    const queue = [chunk, ...(r.with ? withChunks(r).filter((f) => r.with.some((p) => f.startsWith(`${p}-`))) : [])];
    for (const f of queue) via[f] ??= "page";
    for (let i = 0; i < queue.length; i++)
      for (const d of staticDeps(queue[i]))
        if (!(d in via)) {
          via[d] = queue[i];
          queue.push(d);
        }
    for (const f of onPath) via[f] ??= "preload list";
    return {
      path: r.path,
      chunk,
      routeRound,
      rounds: Math.max(...at.values()),
      chunks: onPath.length,
      jsKB: Math.round(onPath.reduce((a, f) => a + (gz.get(f) || 0), 0) / 1024),
      // Each file on the path with its gzip bytes (--json), so a moved budget names the chunk that moved it.
      files: Object.fromEntries(onPath.map((f) => [f, gz.get(f) || 0])),
      via,
    };
  });
  return {
    entry,
    entryKB: Math.round((gz.get(entry) || 0) / 102.4) / 10,
    entryStaticChunks: [...walk([entry], 1, new Map()).keys()].length,
    htmlPreloads,
    bootRounds,
    bootChunks: boot.size,
    bootKB: Math.round([...boot.keys()].reduce((a, f) => a + (gz.get(f) || 0), 0) / 1024),
    bootFiles: [...boot.entries()].sort((a, b) => a[1] - b[1]).map(([f, r]) => `${r} ${f} ${(gz.get(f) / 1024).toFixed(1)}KB`),
    routes,
  };
}

/**
 * Compare a result against the budget file. Returns a list of failures.
 *
 * TWO-WAY, as every budget in this repo must be (CLAUDE.md, "every number we
 * track stays current"): rounds are structural and must match EXACTLY — one
 * more is the waterfall coming back, one fewer means the budget is stale and
 * must be lowered in the same commit. Bytes move with every shared-code edit,
 * so they get a band instead of an exact number: more than +5% over the
 * budget fails as a regression, more than 10% under fails as a stale budget.
 */
export function checkAgainstBudget(res, budget) {
  const fails = [];
  const exact = (label, got, want) => {
    if (got !== want)
      fails.push(`${label}: measured ${got}, budget ${want} — ${got > want ? "REGRESSION (the waterfall is back)" : "better than budget: lower the budget in scripts/perf/critical-path-budget.json in this commit"}`);
  };
  const band = (label, got, want) => {
    if (got > want * 1.05) fails.push(`${label}: ${got} KB gzip, budget ${want} KB (+5% allowed) — REGRESSION`);
    else if (got < want * 0.9) fails.push(`${label}: ${got} KB gzip, budget ${want} KB — more than 10% under: lower the budget in this commit`);
  };
  exact("entry static chunks (index.html -> entry's static graph)", res.entryStaticChunks, budget.entry.staticChunks);
  band("entry chunk", res.entryKB, budget.entry.kb);
  for (const [path, want] of Object.entries(budget.routes)) {
    const got = res.routes.find((r) => r.path === path);
    if (!got) {
      fails.push(`${path}: in the budget but not measured — ROUTES and the budget disagree`);
      continue;
    }
    exact(`${path} round its page chunk is requested in`, got.routeRound, want.routeRound);
    exact(`${path} rounds until the page chunk and its closure are in hand`, got.rounds, want.rounds);
    band(`${path} JS on the critical path`, got.jsKB, want.jsKB);
  }
  for (const r of res.routes) if (!budget.routes[r.path]) fails.push(`${r.path}: measured but has no budget`);
  return fails;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let res;
  try {
    res = analyse();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  }
  if (process.argv.includes("--check")) {
    const budgetPath = new URL("./critical-path-budget.json", import.meta.url);
    const budget = JSON.parse(readFileSync(budgetPath, "utf8"));
    const fails = checkAgainstBudget(res, budget);
    for (const r of res.routes)
      console.log(`${r.path.padEnd(8)} page chunk in round ${r.routeRound}; ready after ${r.rounds} rounds; ${r.jsKB} KB gz`);
    if (fails.length) {
      console.error(`\n✗ critical-path budget (Q178): ${fails.length} failure(s)`);
      for (const f of fails) console.error(`  - ${f}`);
      // Name the chunks on each over-budget route's path (largest first), so the CI log alone says what moved it:
      // a lander cannot build locally on the 8 GB Mac, and the budget line gives only the total.
      for (const r of res.routes) {
        if (!fails.some((f) => f.startsWith(`${r.path} `))) continue;
        console.error(`\n  ${r.path} path (${r.chunks} files):`);
        for (const [f, b] of Object.entries(r.files).sort((a, b) => b[1] - a[1])) {
          console.error(`    ${(b / 1024).toFixed(2).padStart(8)} KB  ${f}  <- ${r.via[f]}`);
          // The modules inside it, from its hidden sourcemap (vite.config.ts build.sourcemap), largest first.
          const map = join(DIST, "assets", `${f}.map`);
          if (b < 1024 || !existsSync(map)) continue;
          const { sources = [], sourcesContent = [] } = JSON.parse(readFileSync(map, "utf8"));
          sources
            .map((s, i) => [s.replace(/^(\.\.\/)+/, ""), (sourcesContent[i] || "").length])
            .sort((x, y) => y[1] - x[1])
            .slice(0, 12)
            .forEach(([s, n]) => console.error(`              ${(n / 1024).toFixed(1).padStart(6)} KB raw  ${s}`));
        }
      }
      process.exit(1);
    }
    console.log("\n✓ critical path within budget (scripts/perf/critical-path-budget.json)");
  } else if (process.argv.includes("--boot-list")) {
    // Every JS file a cold load fetches before the app shell can run: the
    // entry's static graph plus main.tsx's (bundle-size.yml weighs these).
    for (const l of res.bootFiles) console.log(`assets/${l.split(" ")[1]}`);
  } else if (process.argv.includes("--json")) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    console.log(`entry ${res.entry} (${res.entryKB} KB gz, ${res.entryStaticChunks} static chunks); ${res.htmlPreloads.length} html modulepreloads; boot graph ${res.bootChunks} chunks, ${res.bootKB} KB gz, ${res.bootRounds} rounds`);
    if (process.argv.includes("--files")) for (const l of res.bootFiles) console.log("  " + l);
    for (const r of res.routes)
      console.log(`${r.path.padEnd(8)} ${r.chunk.padEnd(32)} route chunk in round ${r.routeRound}; ready after ${r.rounds} rounds; ${r.chunks} chunks, ${r.jsKB} KB gz`);
  }
}
