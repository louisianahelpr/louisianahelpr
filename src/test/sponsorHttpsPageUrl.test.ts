/**
 * The 25 Days lineup's business links pass through httpsPageUrl (src/lib/sponsor/placeholders.ts), the page's own
 * import-free copy of safeDocumentUrl's https rule (12-7: keeps storagePath.ts, signed-in code, off /sponsor).
 * It must refuse everything safeDocumentUrl refuses, and never pass a data: value either.
 *
 * @mutate src/lib/sponsor/placeholders.ts | if (!/^https:\/\/[^\s]+$/i.test(v)) return null; | if (!v) return null;
 */
import { describe, it, expect } from "vitest";
import { httpsPageUrl } from "@/lib/sponsor/placeholders";
import { safeDocumentUrl } from "@/lib/storagePath";

describe("httpsPageUrl (the lineup's business links)", () => {
  it("passes a real https link, trimmed", () => {
    expect(httpsPageUrl("https://www.facebook.com/somebrand")).toBe("https://www.facebook.com/somebrand");
    expect(httpsPageUrl("  https://example.com/a  ")).toBe("https://example.com/a");
  });

  it("refuses every other shape", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "http://example.com",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "vbscript:x",
      "data:image/png;base64,iVBORw0KGgo=",
      "data:text/html,<script>1</script>",
      "//example.com",
      "blob:https://example.com/x",
      "https://exa mple.com",
      "https://example.com/a b", // parses as a URL, so only the shape check refuses it
      "https://",
      "[Facebook link]",
    ]) {
      expect(httpsPageUrl(bad as string | null), String(bad)).toBeNull();
    }
  });

  it("is never looser than safeDocumentUrl", () => {
    for (const v of ["https://a.com", "http://a.com", "javascript:x", "data:image/png;base64,AA==", "https://", " https://b.org/x "]) {
      const ours = httpsPageUrl(v);
      if (ours !== null) expect(safeDocumentUrl(v)).toBe(ours);
    }
  });
});
