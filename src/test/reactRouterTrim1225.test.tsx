/**
 * DEC-606 (2026-12-25): the build takes the framework-only and server-component code out of react-router
 * (scripts/perf/trimReactRouter.mjs, vite.config.ts "react-router-without-framework"): ~8 KB minified that every
 * page's boot carried and a <BrowserRouter> app cannot reach. This holds what makes that safe:
 *  1. every edit matches the INSTALLED package exactly once (an upgrade that moves one fails here and in the build);
 *  2. the app is a <BrowserRouter> and uses none of what is removed;
 *  3. links and routes still work on the trimmed file itself.
 */
// @mutate scripts/perf/trimReactRouter.mjs | find: "function PrefetchPageLinks({ page, ...linkProps }) {", | find: "function PrefetchPageLinks(props) {",
// @mutate scripts/perf/trimReactRouter.mjs |     if (at === -1 \|\| code.indexOf(find, at + 1) !== -1) |     if (code.indexOf(find, at + 1) !== -1)
// @mutate vite.config.ts |     routerWithoutFramework(),\n | \n
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import MagicString from "magic-string";
import { afterAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { isReactRouterCore, trimReactRouter } from "../../scripts/perf/trimReactRouter.mjs";
import { blankComments } from "./helpers/blankNonCode";
import { readdirSync, trackedFiles } from "./helpers/trackedFiles";

const ROOT = join(__dirname, "../..");
const DIR = join(ROOT, "node_modules/react-router/dist/production");
const cores = readdirSync(DIR).map((f) => join(DIR, f)).filter((p) => p.endsWith(".mjs") && isReactRouterCore(p, readFileSync(p, "utf8")));
const core = readFileSync(cores[0], "utf8");
const trimmed = trimReactRouter(core, MagicString).code;

// Inside the checkout (gitignored), so its bare imports resolve; node_modules is shared by every worktree here.
mkdirSync(join(ROOT, ".vitest-cache"), { recursive: true });
const out = mkdtempSync(join(ROOT, ".vitest-cache/lh-trim-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("react-router without its framework code", () => {
  it("is one file of the installed package, and every edit applies to it", () => {
    expect(cores).toHaveLength(1);
    expect(trimmed).toContain("function PrefetchPageLinks() { return null; }");
    expect(trimmed).toContain("function RSCErrorHandler({ children }) { return children; }");
    expect(trimmed).not.toMatch(/^(?:NavLink|Form)\.displayName/m);
  });

  it("refuses a package whose code moved, by name", () => {
    expect(() => trimReactRouter(core.replace("function PrefetchPageLinks({ page, ...linkProps }) {", "function PrefetchPageLinks(p) {"), MagicString)).toThrow(/PrefetchPageLinks is not in react-router exactly once/);
    expect(() => trimReactRouter(`${core}\nForm.displayName = "Form";`, MagicString)).toThrow(/Form\.displayName is not in react-router exactly once/);
  });

  it("vite.config.ts applies it, and the app uses none of what is removed", () => {
    expect(blankComments(readFileSync(join(ROOT, "vite.config.ts"), "utf8"))).toMatch(/^\s*routerWithoutFramework\(\),$/m);
    expect(blankComments(readFileSync(join(ROOT, "src/App.tsx"), "utf8"))).toMatch(/<BrowserRouter\b/);
    const files = trackedFiles().filter((p) => /^src\/.*\.tsx?$/.test(p) && !/\.test\.|^src\/test\//.test(p));
    let imports = 0;
    const bad: string[] = [];
    for (const f of files) {
      const code = blankComments(readFileSync(join(ROOT, f), "utf8"));
      for (const m of code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']react-router(?:-dom)?["']/g)) {
        imports++;
        if (/\b(?:NavLink|Form|PrefetchPageLinks|HydratedRouter|RouterProvider|createBrowserRouter|useFetcher|useSubmit)\b/.test(m[1])) bad.push(f);
      }
      if (/<Link\b[^>]*\bprefetch=/.test(code)) bad.push(`${f} (Link prefetch)`);
    }
    expect(imports).toBeGreaterThan(200);
    expect(bad).toEqual([]);
  });

  it("links, params, redirects and the no-match route work on the trimmed file", async () => {
    const file = join(out, "core.mjs");
    writeFileSync(file, trimmed.replace(/from "\.\/([^"]+)"/g, (_m, f: string) => `from ${JSON.stringify(join(DIR, f))}`));
    const exported = trimmed.slice(trimmed.lastIndexOf("export {"));
    const rr = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Record<string, never>;
    const pick = (name: string) => rr[exported.match(new RegExp(`\\b${name} as (\\w+)`))?.[1] ?? name] as unknown as React.ComponentType<Record<string, unknown>>;
    const [BrowserRouter, Routes, Route, Link, Navigate] = ["BrowserRouter", "Routes", "Route", "Link", "Navigate"].map(pick);
    const useParams = pick("useParams") as unknown as () => { id?: string };
    const Item = () => <p>item {useParams().id}</p>;
    window.history.replaceState(null, "", "/");
    render(
      <BrowserRouter>
        <Link to="/item/7">open</Link>
        <Link to="/old">old</Link>
        <Link to="/nowhere">lost</Link>
        <Routes>
          <Route path="/" element={<p>start</p>} />
          <Route path="/item/:id" element={<Item />} />
          <Route path="/old" element={<Navigate to="/item/9" replace />} />
          <Route path="*" element={<p>not found</p>} />
        </Routes>
      </BrowserRouter>,
    );
    expect(screen.getByText("start")).toBeTruthy();
    fireEvent.mouseEnter(screen.getByText("open"));
    fireEvent.click(screen.getByText("open"));
    expect(screen.getByText("item 7")).toBeTruthy();
    expect(window.location.pathname).toBe("/item/7");
    fireEvent.click(screen.getByText("old"));
    expect(screen.getByText("item 9")).toBeTruthy();
    fireEvent.click(screen.getByText("lost"));
    expect(screen.getByText("not found")).toBeTruthy();
    expect(document.querySelector('link[rel="prefetch"], link[rel="modulepreload"]')).toBeNull();
  });
});
