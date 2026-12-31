/**
 * Open a link inside the running app and prove the app opened it.
 *
 * A route change the app never heard leaves the last screen up, and that screen is healthy, so a health check alone
 * counts the link as opened. The words on the screen have to change. Between two links they may rightly stay the same
 * (/profile?tab=earnings then /profile?tab=warnings are one path; two links can lead to one job), so each link is opened
 * from a page that is none of them: /terms, which every account can read and which asks the backend for nothing of its
 * own. The link's screen is then drawn from the link itself, as on a full load.
 */
export const BETWEEN_LINKS = "/terms";

export async function openLinkInApp({ link, go, read, timeoutMs = 15_000, everyMs = 250 }: {
  link: string;
  /** Changes the route inside the running app. */
  go: (path: string) => Promise<void>;
  /** The words on the screen now. */
  read: () => Promise<string>;
  timeoutMs?: number;
  everyMs?: number;
}): Promise<void> {
  for (const path of [BETWEEN_LINKS, link]) {
    const before = await read();
    await go(path);
    const end = Date.now() + timeoutMs;
    while ((await read()) === before) {
      if (Date.now() >= end) throw new Error(`${link}: the app stayed on the last screen (opening ${path})`);
      await new Promise((r) => setTimeout(r, everyMs));
    }
  }
}
