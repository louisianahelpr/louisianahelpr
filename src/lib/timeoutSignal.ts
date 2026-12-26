/**
 * AbortSignal.timeout for phones that lack it (iOS 16.0 added it, the app installs on 15.0). There it was a TypeError
 * inside the address lookup's try, so every lookup read as "failed" (IOS-02). Guard: src/test/iphoneRunsOnIos15.test.ts.
 */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}
