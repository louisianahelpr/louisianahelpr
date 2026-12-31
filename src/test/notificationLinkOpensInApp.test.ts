/**
 * The notification journey opens its second and third link inside the running app (#5206). Two links on one path
 * (/profile?tab=earnings, then /profile?tab=warnings) were counted as opened even when the app ignored the second.
 *
 * @mutate e2e/journeys/notifications/openLinkInApp.ts |   for (const path of [BETWEEN_LINKS, link]) { |   for (const path of [link]) {
 * @mutate e2e/journeys/notifications/openLinkInApp.ts |       if (Date.now() >= end) throw new Error( |       if (Date.now() >= end) return void new Error(
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BETWEEN_LINKS, openLinkInApp } from "../../e2e/journeys/notifications/openLinkInApp";

/** An app whose screen's words depend on `screenOf`; `hears` says which route changes it follows. */
function app(start: string, screenOf: (path: string) => string, hears: (to: string, from: string) => boolean = () => true) {
  let at = start;
  const visited: string[] = [];
  return {
    visited,
    go: async (to: string) => { visited.push(to); if (hears(to, at)) at = to; },
    read: async () => screenOf(at),
    timeoutMs: 30, everyMs: 1,
  };
}
const pathOf = (link: string) => link.split("?")[0];

describe("a notification link opened inside the running app", () => {
  it("a second link on the same path is opened, though both screens read the same", async () => {
    const a = app("/profile?tab=earnings", pathOf);
    await openLinkInApp({ link: "/profile?tab=warnings", ...a });
    expect(a.visited).toEqual([BETWEEN_LINKS, "/profile?tab=warnings"]);
  });

  it("an app that ignores the link fails, same path or not", async () => {
    for (const link of ["/profile?tab=warnings", "/posts?job=1"]) {
      const deaf = app("/profile?tab=earnings", pathOf, () => false);
      await expect(openLinkInApp({ link, ...deaf }), link).rejects.toThrow("stayed on the last screen");
      const hearsTermsOnly = app("/profile?tab=earnings", pathOf, (to) => to === BETWEEN_LINKS);
      await expect(openLinkInApp({ link, ...hearsTermsOnly }), link).rejects.toThrow(`opening ${link}`);
    }
  });

  it("the journey opens every link after the first this way", () => {
    const spec = readFileSync("e2e/journeys/notifications/notifications.spec.ts", "utf8");
    expect(spec).toMatch(/if \(i === 0\) await page\.goto\(row\.link\);\s*else await openLinkInApp\(\{ link: row\.link/);
    expect(readFileSync("src/App.tsx", "utf8")).toContain(`<Route path="${BETWEEN_LINKS}"`);
  });
});
