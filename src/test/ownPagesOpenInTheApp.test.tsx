/**
 * IPH-04 (audit 2026-12-27): in the iPhone app, Terms, Rules and Privacy on Create account did nothing. Capacitor hands
 * every new-window link to iOS, and for one of our own pages that address is capacitor://localhost/terms, which no app
 * answers. One listener (src/lib/ownPageLinks.ts, started by initNative) opens them in the in-app browser instead.
 *
 *  1. The real sign-up consent links, whose own handler stops the click from bubbling, open the website's page.
 *  2. A link of ours anywhere does; another site's, and an ordinary in-app link, are left alone.
 *  3. initNative starts it before it waits on anything.
 *  4. No code of ours opens one of our own pages with window.open in the app (the listener cannot see that).
 *
 * @mutate src/lib/ownPageLinks.ts |     e.preventDefault();\n |
 * @mutate src/lib/ownPageLinks.ts |   if (url.protocol !== here.protocol \|\| url.host !== here.host) return null; |
 * @mutate src/lib/ownPageLinks.ts |   }, true); |   });
 * @mutate src/lib/nativeInit.ts |     .then((m) => m?.openOwnPagesInApp()) |     .then(() => undefined)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { join, relative, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { readSource, walkSource } from "./helpers/walkSource";

const opened = vi.hoisted(() => ({ urls: [] as string[], fail: false }));
vi.mock("@/lib/openExternalUrl", () => ({
  openExternalUrl: async (url: string) => {
    if (opened.fail) throw new Error("Unable to display URL");
    opened.urls.push(url);
  },
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { openOwnPagesInApp } from "@/lib/ownPageLinks";

openOwnPagesInApp();
beforeEach(() => {
  cleanup();
  opened.urls = [];
  opened.fail = false;
  toastError.mockClear();
});

/** False when something stopped the browser from following the link. */
const tap = (name: string) => fireEvent.click(screen.getByRole("link", { name }));

describe("a new-window link to our own page, in the app", () => {
  it("opens from the website over the form, though the link stops its own click (the sign-up consent row)", () => {
    render(
      <label>
        <a href="/terms" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Terms</a>
        <a href="/help?q=not-allowed#list" target="_blank" rel="noreferrer"><b>What you can sell</b></a>
      </label>,
    );
    expect(tap("Terms"), "iOS was still handed the dead address").toBe(false);
    fireEvent.click(screen.getByText("What you can sell"));
    expect(opened.urls).toEqual(["https://www.louisianahelpr.com/terms", "https://www.louisianahelpr.com/help?q=not-allowed#list"]);
  });

  it("another site's link and an ordinary link are left alone", () => {
    render(<><a href="https://www.irs.gov/x" target="_blank" rel="noreferrer">IRS</a><a href="/terms" onClick={(e) => e.preventDefault()}>Same tab</a></>);
    tap("IRS");
    tap("Same tab");
    expect(opened.urls).toEqual([]);
  });

  it("a page that cannot open says so", async () => {
    opened.fail = true;
    render(<a href="/privacy" target="_blank" rel="noreferrer">Privacy</a>);
    tap("Privacy");
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't open that page. Try again."));
  });
});

describe("where it runs", () => {
  const REPO = resolve(__dirname, "../..");
  const code = (f: string) => blankComments(readSource(join(REPO, f)) ?? "");

  it("the app starts it before it waits on the phone for anything", () => {
    const init = code("src/lib/nativeInit.ts");
    const at = init.indexOf("openOwnPagesInApp()");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(init.indexOf("await clearNativeWebCaches();"));
  });

  it("the sign-up screens still draw these links the way the listener reads", () => {
    for (const f of ["src/pages/auth/signup/SignupStep1.tsx", "src/pages/auth/CompleteProfile.tsx"]) {
      expect([...code(f).matchAll(/<a href="\/(terms|rules|privacy)" target="_blank"/g)].map((m) => m[1]), f).toEqual(["terms", "rules", "privacy"]);
    }
  });

  it("nothing outside the admin previews opens an address with window.open that could be our own page", () => {
    const files = walkSource([join(REPO, "src")]).map((abs) => relative(REPO, abs)).filter((f) => !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/"));
    expect(files.length).toBeGreaterThan(500);
    const uses = files.filter((f) => /\bwindow\.open\(/.test(code(f)));
    // Facebook's share page; a blank tab a document is written into (website only); the admin's phone previews.
    expect(uses.sort()).toEqual([
      "src/components/declutter/DeclutterShareCard.tsx",
      "src/components/documents/DocumentViewer.tsx",
      "src/pages/admin/preview/DeclutterPreviewPage.tsx",
      "src/pages/admin/preview/JobPreviewPage.tsx",
    ]);
  });
});
