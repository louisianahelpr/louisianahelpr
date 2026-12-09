/**
 * Exec review E1 (owner 12-7 "fix what Muse found"): a visitor who typed
 * /jobs/new got "This job isn't available", because the path matched
 * /jobs/:id (vercel.json rewrite to the share card, then the SPA's JobDetail).
 * Guessed post-a-job URLs must land on the posting flow, /post-job, both on a
 * cold load (vercel.json redirect) and on in-app navigation (App.tsx route).
 *
 * Order: Vercel runs `redirects` before `rewrites`, so a redirect entry beats
 * the '/jobs/:id' rewrite. In react-router a static segment outranks ':id', so
 * the Navigate route beats '/jobs/:id' wherever it sits; matchRoutes below
 * proves that with the real route table read from App.tsx.
 *
 * @mutate vercel.json |       "source": "/jobs/new", |       "source": "/jobs/neu",
 * @mutate src/App.tsx |       <Route path="/jobs/new" element={<Navigate to="/post-job" replace />} /> |       <Route path="/jobs/neu" element={<Navigate to="/post-job" replace />} />
 * @mutate src/App.tsx |       <Route path="/post-a-job" element={<Navigate to="/post-job" replace />} /> |       <Route path="/post-a-job" element={<Navigate to="/home" replace />} />
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { matchRoutes } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = join(__dirname, "..", "..");
const GUESSED = ["/jobs/new", "/jobs/post", "/job/new", "/new-job", "/post-a-job"];

type Redirect = { source: string; destination: string; permanent?: boolean; has?: unknown };
type Rewrite = { source: string; destination: string };
const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
  redirects: Redirect[];
  rewrites: Rewrite[];
};

describe("vercel.json sends guessed post-job URLs to /post-job", () => {
  it.each(GUESSED)("%s is a non-permanent redirect to /post-job", (path) => {
    const hit = vercel.redirects.filter((r) => r.source === path);
    expect(hit).toHaveLength(1);
    expect(hit[0].destination).toBe("/post-job");
    expect(hit[0].permanent).toBe(false);
  });

  it("the redirects sit in `redirects` (evaluated before the /jobs/:id rewrite); a rewrite of the path only serves the app shell", () => {
    expect(vercel.rewrites.some((r) => r.source === "/jobs/:id")).toBe(true);
    // unknownUrlsAnswer404 gives every App.tsx route its own /index.html rewrite; the redirect still runs first, and a
    // rewrite to anything else (the job share card) would bring the old bug back.
    for (const path of GUESSED) {
      const rw = vercel.rewrites.filter((r) => r.source === path);
      expect(rw.map((r) => r.destination)).toEqual(["/index.html"]);
    }
    // No earlier unconditioned catch-all redirect swallows them first.
    for (const path of GUESSED) {
      const at = vercel.redirects.findIndex((r) => r.source === path);
      const earlierCatchAll = vercel.redirects
        .slice(0, at)
        .filter((r) => !r.has && /[:(*]/.test(r.source) && path.startsWith(r.source.split(/[:(]/)[0]));
      expect(earlierCatchAll).toEqual([]);
    }
    expect(vercel.redirects.length).toBeGreaterThan(10);
  });
});

describe("App.tsx routes guessed post-job URLs to /post-job", () => {
  const app = blankComments(readFileSync(join(ROOT, "src/App.tsx"), "utf8"));
  const routes: { path: string; navigateTo: string | null }[] = [];
  for (const m of app.matchAll(/<Route\s+path="([^"]+)"\s+element=\{([^\n]*)/g)) {
    const nav = /^<Navigate\s+to="([^"]+)"/.exec(m[2]);
    routes.push({ path: m[1], navigateTo: nav ? nav[1] : null });
  }

  it("reads the real route table", () => {
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.some((r) => r.path === "/jobs/:id")).toBe(true);
    expect(routes.some((r) => r.path === "/post-job")).toBe(true);
  });

  it.each(GUESSED)("%s matches a <Navigate to=\"/post-job\"> route, not /jobs/:id", (path) => {
    const matched = matchRoutes(routes.map((r) => ({ path: r.path })), path);
    expect(matched).not.toBeNull();
    const winner = matched![matched!.length - 1].route.path;
    expect(winner).toBe(path);
    expect(routes.find((r) => r.path === winner)?.navigateTo).toBe("/post-job");
  });

  it("a real job id still opens JobDetail", () => {
    const matched = matchRoutes(routes.map((r) => ({ path: r.path })), "/jobs/0b7c1a52-3f1e-4d2a-9c4e-1a2b3c4d5e6f");
    expect(matched![matched!.length - 1].route.path).toBe("/jobs/:id");
  });
});
