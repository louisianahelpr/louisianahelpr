import { endMintedSessions } from "../scripts/lib/mintedSessions.mjs";
import { releaseBrowserLock } from "./browserLock";

export default async function globalTeardown() {
  try {
    // A local run signs its test sessions out here (SEC-02). In CI one job runs
    // Playwright several times and then sweeps with the same sessions, so the
    // job's own last step does it (.github/actions/sign-out-test-sessions).
    if (!process.env.CI) {
      const { failed } = await endMintedSessions();
      for (const f of failed) console.warn(`[globalTeardown] test session still signed in: ${f}`);
    }
  } finally {
    releaseBrowserLock();
  }
}
