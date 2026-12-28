/**
 * L005 (landing audit 11-09): the back arrow on /helprs and /search ran a bare navigate(-1), so a page opened from a
 * link or a new tab went to about:blank (/hire and the item page fall back correctly). The class, from source: every
 * navigate(-1) in shipped code (comments blanked) asks hasInAppHistory() on the same line first, or is in
 * GUARDED_OTHERWISE with how it knows an in-app entry is behind it. Exact both ways.
 *
 * @mutate src/pages/search/SearchPage.tsx | onBack={() => (hasInAppHistory() ? navigate(-1) : navigate("/", { replace: true }))} | onBack={() => navigate(-1)}
 * @mutate src/pages/helprs/FindHelprs.tsx | onBack={() => (hasInAppHistory() ? navigate(-1) : navigate("/", { replace: true }))} | onBack={() => navigate(-1)}
 */
import { describe, expect, it } from "vitest";
import { join, relative, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { readSource, walkSource } from "./helpers/walkSource";

const REPO = resolve(__dirname, "..", "..");

/** navigate(-1) sites that know an in-app entry is behind them some other way. */
const GUARDED_OTHERWISE: Record<string, string> = {
  "src/pages/messages/Messages.tsx": "closeThread pops only an entry it pushed itself (isThreadOpenEntry(location.state))",
  "src/pages/home/useGuestJobSheet.ts": "closeDetailJob pops only the ?job= entry openDetailJob pushed itself (isSheetEntry(location.state)), else drops the param in place (F260u)",
  "src/pages/home/useDetailJob.ts": "closeDetailJob pops only the ?job= entry openDetailJob pushed itself (SHEET_ENTRY in location.state, once), else drops the param in place (JFI-02)",
  "src/hooks/useFiltersSheetEntry.ts": "closing Filters pops only the entry it pushed itself this time (its own id in location.state) (JFI-02)",
  "src/pages/post-job/usePostStepHistory.ts": "pops only entries the post flow pushed on the same page (postStepFromHistory(location.state) === depth); a forward POP returns to the entry it was pushed from",
  "src/components/shops/ShopTalk.tsx": "closing the chat sheet pops only the ?talk= entry this app pushed itself (location.state.talkPushed, SHO-410); a sheet opened from a link drops the param in place",
  "src/components/job-card/useManageDeepLink.ts": "FTU-0237: the Applicants panel pops only when its history entry carries PANEL_BACK router state, which a tap sets on the step it pushes itself and a link sets only when hasInAppHistory(location.key) said an in-app entry is behind it; otherwise it drops ?panel= in place",
  "src/pages/profile/useProfileTabNav.ts": "backTo pops only when the entry right under the current one is a tab this visit pushed itself (entries ref: e[e.length - 2] === target, FTU-0591); otherwise it sets the tab; backFromTab's own navigate(-1) asks hasInAppHistory()",
};

describe("L005: back never walks out of the app", () => {
  it("every navigate(-1) asks hasInAppHistory() first, or is listed with its own guard", () => {
    const files = walkSource([join(REPO, "src")]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(500);
    const bad: string[] = [];
    const hit = new Set<string>();
    let sites = 0;
    for (const f of files) {
      const rel = relative(REPO, f).split("\\").join("/");
      const code = blankComments(readSource(f) ?? "");
      // `{ navigate: go }` calls it by another name (useFiltersSheetEntry).
      const names = ["navigate", ...[...code.matchAll(/\bnavigate:\s*(\w+)\s*[,}]/g)].map((m) => m[1])];
      const back = new RegExp(`\\b(?:${names.join("|")})\\(\\s*-1\\s*\\)`);
      code.split("\n").forEach((line, i) => {
        if (!back.test(line)) return;
        sites++;
        if (/\bhasInAppHistory\(/.test(line)) return;
        if (rel in GUARDED_OTHERWISE) { hit.add(rel); return; }
        bad.push(`${rel}:${i + 1}: navigate(-1) without hasInAppHistory()`);
      });
    }
    expect(sites).toBeGreaterThan(1);
    expect(bad, bad.join("\n")).toEqual([]);
    expect([...hit].sort(), "GUARDED_OTHERWISE has an entry nobody hits").toEqual(Object.keys(GUARDED_OTHERWISE).sort());
  });
});
