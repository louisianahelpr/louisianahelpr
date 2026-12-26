/**
 * iOS 15 fallbacks for the iPhone app (IOS-02, audit 2026-12-25). The App Store lets iOS 15.0 install the app, and
 * these arrived in 15.4. Without crypto.randomUUID a new job, a message, a listing or a checkout stops at the tap that
 * makes its id. Each is added only when the phone lacks it. Loaded by ota/otaUpdater.ts, the module that always loads
 * in the iPhone app and never on the website, so no web page downloads it.
 * The syntax half is the build target in vite.config.ts, checked on the built files by scripts/check-bundle-ios15.mjs.
 * Guard: src/test/iphoneRunsOnIos15.test.ts.
 */

/** RFC 4122 version 4 from getRandomValues (iOS 15.0 has it). */
export function uuidV4(): `${string}-${string}-${string}-${string}-${string}` {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function at<T>(this: ArrayLike<T>, index: number): T | undefined {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}

/** Adds what is missing to `scope` (the real globals; the test passes its own). */
export function installOlderIosFallbacks(scope: {
  crypto: { randomUUID?: unknown };
  Object: object;
  protos: object[];
}): void {
  const add = (target: object, name: string, value: unknown) => {
    if (!(name in target)) Object.defineProperty(target, name, { value, writable: true, configurable: true });
  };
  add(scope.crypto, "randomUUID", uuidV4);
  add(scope.Object, "hasOwn", (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k));
  for (const proto of scope.protos) add(proto, "at", at);
}

installOlderIosFallbacks({ crypto, Object, protos: [Array.prototype, String.prototype, Uint8Array.prototype] });
