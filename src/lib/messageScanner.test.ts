/**
 * Characterization tests for src/lib/messageScanner.ts (F-TRUST-01).
 *
 * This scanner is ADVISORY UX only — it provides instant client-side warnings.
 * The authoritative gate is the Postgres trigger function
 * scan_message_content(). Its CURRENT definition lives in
 * supabase/migrations/20260904042645_word_boundary_direct_pay_and_paypal_scanner.sql
 * — NOT the 2026-06-18 migration this comment used to name, which is three
 * revisions stale (this file's own header drifting out of date, while
 * describing itself as the thing that catches drift, is exactly the kind of
 * gap that let the server and client patterns diverge in the first place —
 * see "known residual" below). Both must be kept in sync; these tests pin
 * the client's current behaviour so future drift is caught immediately.
 *
 * Known intentional client-vs-server divergence (as of 2026-09-04):
 *
 *   CLIENT-ONLY (soft UX warning, no server fraud_flag):
 *     "my number" / "my email" — dropped from server (too ambiguous; 2 flags in
 *     24 h trigger a 7-day account auto-suspend, so false-positive risk outweighs
 *     the security value at the server level). Intentional and unchanged.
 *
 *   "cash only" / "in cash" used to be server-only — the server struck the
 *   sender for either phrase with no client-side warning at all, so the
 *   message read as delivered in the sender's own thread while the
 *   recipient's copy was silently hidden. Closed 2026-09-04: the client now
 *   warns on both phrases too. The server remains the sole enforcer (this
 *   scanner has never done anything but warn); the fix is purely that the
 *   sender now gets the same heads-up before send that the server will act
 *   on after send.
 *
 *   PHONE regex: NO difference any more (2026-09-14). Client and server use
 *     the one string PHONE_PATTERN in src/lib/contactLeakRules.ts (10 digits,
 *     or 11 starting with 1, 0-4 separators between groups, never inside a
 *     longer digit run); contactFilterParity.test.ts pins the migration to it.
 *
 *   PAYMENT APP word-boundary handling:
 *     Client:  \b word boundaries prevent "ethics" matching "eth" or "depth"
 *              matching "eth".
 *     Server:  bare substring ~* match — "ethics" or "method" could false-positive
 *              on "eth" / "etho" unless the server gains word-boundary guards.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { scanMessage, hasViolation } from "./messageScanner";

// messageScanner is the gatekeeper that prevents off-platform activity
// in chat. A miss here silently routes scammers to phone/email/Venmo
// outside Helpr's auditable rails. Tests focus on:
//   - patterns that MUST be flagged (regression guard against accidental
//     regex relaxation)
//   - common business-legitimate phrases that must NOT be flagged
//     (false positives drive support volume + erode user trust)

describe("scanMessage", () => {
  describe("phone numbers", () => {
    it("flags 10-digit US numbers in standard formats", () => {
      const cases = [
        "Call me at 504-555-1234",
        "Call me at (504) 555-1234",
        "Call me at 504.555.1234",
        "Call me at 5045551234",
        "Call me at 504 555 1234",
      ];
      for (const msg of cases) {
        const v = scanMessage(msg);
        expect(v.some((x) => x.type === "phone_number"), `should flag: ${msg}`).toBe(true);
      }
    });

    it("flags +1-prefixed numbers", () => {
      const v = scanMessage("My cell is +1 504-555-1234");
      expect(v.some((x) => x.type === "phone_number")).toBe(true);
    });

    it("does NOT flag 9-digit strings (too short)", () => {
      const v = scanMessage("Order number 12345-6789");
      expect(v.some((x) => x.type === "phone_number")).toBe(false);
    });

    it("flags slash/underscore/asterisk-separated numbers — server catches these, client used to miss them (closed 2026-09-04)", () => {
      // Widened from `[\s.-]*` to `[^0-9a-zA-Z]{0,4}` to match
      // scan_message_content()'s separator scope exactly. Before this, a
      // message like "reach 504/555/1212" composed clean client-side and
      // was silently hidden + could strike the sender server-side — the
      // same phantom-delivery shape the cash-only/in-cash fix closed, one
      // separator character wider.
      const cases = ["reach 504/555/1212", "call 504_555_1212", "try 504*555*1212"];
      for (const msg of cases) {
        const v = scanMessage(msg);
        expect(v.some((x) => x.type === "phone_number"), `should flag: ${msg}`).toBe(true);
      }
    });

    it("flags a leading-separator phone number — server has no leading-boundary requirement at all (V-016, lh-verifier 2026-09-04)", () => {
      // The prior fix above widened the MIDDLE two separators but left the
      // leading segment as `\s*[-.]?\s*\(?` — narrower than the server,
      // which has no special leading-boundary handling: its regex is just
      // three digit groups joined by `[^0-9a-zA-Z]{0,4}`, with no anchor and
      // no required prefix character at all. "504_555_0100" (underscore
      // before the area code, not just between groups) matched server-side
      // and was missed here until the leading segment was widened to match.
      const v = scanMessage("reach me at 504_555_0100");
      expect(v.some((x) => x.type === "phone_number")).toBe(true);
    });

    // docs/OPEN.md queue #1 (2026-09-14): "SEED offered-proof 20260914215014"
    // was read as a phone number (server AND client) and struck two accounts.
    // A phone is 10 digits, or 11 starting with 1, never a window inside a
    // longer digit run.
    it("does NOT flag a 14-digit timestamp (the prod false positive)", () => {
      expect(scanMessage("SEED offered-proof 20260914215014").some((x) => x.type === "phone_number")).toBe(false);
      expect(hasViolation("20260914215014")).toBe(false);
    });

    it("does NOT flag 12+ digit runs or an 11-digit run that does not start with 1", () => {
      for (const msg of ["ref 123456789012", "order 123456789012345", "order 22255550199", "epoch 1726350614000"]) {
        expect(scanMessage(msg).some((x) => x.type === "phone_number"), `should not flag: ${msg}`).toBe(false);
      }
    });

    it("still flags the real phone shapes named in the fix", () => {
      for (const msg of ["225-555-0199", "(225) 555 0199", "+1 225 555 0199", "2255550199", "12255550199"]) {
        expect(scanMessage(msg).some((x) => x.type === "phone_number"), `should flag: ${msg}`).toBe(true);
      }
    });

    it("reports each of two back-to-back numbers, not just the first", () => {
      const matches = scanMessage("2255550199,5045550100").filter((x) => x.type === "phone_number").map((x) => x.match);
      expect(matches).toEqual(["2255550199", "5045550100"]);
    });
  });

  describe("emails", () => {
    it("flags standard email addresses", () => {
      const v = scanMessage("Reach me at user@example.com");
      expect(v.some((x) => x.type === "email")).toBe(true);
    });

    it("flags emails embedded in longer messages", () => {
      const v = scanMessage("Sounds good, my work email is jane.doe+work@company.co.uk if needed");
      const email = v.find((x) => x.type === "email");
      expect(email).toBeDefined();
      expect(email?.match).toContain("jane.doe+work@company.co.uk");
    });

    it("does NOT flag bare @-mentions or social handles", () => {
      const v = scanMessage("@user just checking in");
      expect(v.some((x) => x.type === "email")).toBe(false);
    });
  });

  describe("payment apps", () => {
    it("flags Venmo/CashApp/Zelle/PayPal mentions", () => {
      for (const word of ["Venmo", "CashApp", "Cash App", "Zelle", "PayPal"]) {
        const v = scanMessage(`Can we do ${word} instead?`);
        expect(v.some((x) => x.type === "payment_app"), word).toBe(true);
      }
    });

    it("flags Apple Pay / Google Pay (with space)", () => {
      expect(scanMessage("apple pay works for me").some((x) => x.type === "payment_app")).toBe(true);
      expect(scanMessage("Google Pay is fine").some((x) => x.type === "payment_app")).toBe(true);
    });

    it("flags crypto mentions", () => {
      for (const word of ["bitcoin", "BTC", "ETH", "crypto"]) {
        const v = scanMessage(`I'll send via ${word}`);
        expect(v.some((x) => x.type === "payment_app"), word).toBe(true);
      }
    });

    it("matches case-insensitively", () => {
      expect(scanMessage("VENMO works").some((x) => x.type === "payment_app")).toBe(true);
      expect(scanMessage("venmo works").some((x) => x.type === "payment_app")).toBe(true);
    });
  });

  describe("direct-pay phrases", () => {
    it("flags 'pay me direct' style phrases", () => {
      const cases = [
        "let's pay me direct",
        "we can do this off the app",
        "easier to handle outside the app",
        "DM me on whatsapp",
        "reach me at the number above",
        "skip the fee that way",
        "just to avoid the fee",
      ];
      for (const msg of cases) {
        const v = scanMessage(msg);
        expect(v.some((x) => x.type === "direct_pay"), `should flag: ${msg}`).toBe(true);
      }
    });

    it("does NOT flag normal scheduling language", () => {
      const cases = [
        "What time should I come by?",
        "I'll be there at 3pm",
        "The address is 123 Main Street",
        "Sounds good, see you tomorrow",
      ];
      for (const msg of cases) {
        const v = scanMessage(msg);
        expect(v.length, `should not flag: ${msg}`).toBe(0);
      }
    });
  });

  it("returns multiple violations when several patterns match", () => {
    const v = scanMessage("Just venmo me at 504-555-1234 — easier than the app");
    const types = v.map((x) => x.type);
    expect(types).toContain("phone_number");
    expect(types).toContain("payment_app");
    // "off the app" / "outside the app" — this one is "than the app" which doesn't match,
    // so just assert the two we know about.
  });

  it("returns an empty array for clean messages", () => {
    expect(scanMessage("On my way, see you in 10 minutes!")).toEqual([]);
  });

  it("each violation includes the matched substring + a human-readable label", () => {
    const v = scanMessage("Email me at test@example.com");
    expect(v).toHaveLength(1);
    expect(v[0].match).toBe("test@example.com");
    expect(v[0].label).toMatch(/email/i);
  });
});

/**
 * THE APP'S OWN LOCATION SHARE IS EXEMPT — and nothing else is.
 *
 * `scanMessage` opens with `if (LOCATION_SHARE_REGEX.test(content)) return []`,
 * the client mirror of the exemption `contact_leak_reason()` applies before it
 * reaches PHONE_PATTERN. Nothing in this file used to touch that branch:
 * deleting the early return outright left all 75 tests green (probed
 * 2026-09-21), so the one line that decides whether a shared pin is treated as
 * a contact leak was unguarded on both directions.
 *
 * It is not decorative. A coordinate with three-digit integer parts lines up
 * with the 3-3-4 phone shape once its own fractional digits are counted
 * ("…700,-191.1234"), so without the exemption the app's OWN pin composes as a
 * phone number and the sender gets a leak warning for tapping "share my
 * location". The match below was verified against PHONE_PATTERN directly.
 */
describe("the app's own location share is exempt (and the exemption is narrow)", () => {
  it("a shared pin whose digits line up with the phone shape is not a violation", () => {
    // Trips PHONE_PATTERN on its own: /[0-9]{3}[^0-9a-zA-Z]{0,4}…/ matches
    // "700,-191.1234" inside it. The exemption is the only thing stopping it.
    expect(scanMessage("📍 Location: 118.243700,-191.123456")).toEqual([]);
    expect(hasViolation("📍 Location: 118.243700,-191.123456")).toBe(false);
  });

  it("the exemption covers ONLY the app's exact shape, never a message that quotes it", () => {
    // Same pin with anything around it is a person typing, not the app
    // sharing — the pattern is anchored, and a leak may not ride along inside.
    expect(
      scanMessage("📍 Location: 118.243700,-191.123456 call me at 504-555-1234")
        .some((x) => x.type === "phone_number"),
      "an anchored-only exemption — text after the pin must not buy an exemption",
    ).toBe(true);
    expect(
      scanMessage("here it is 📍 Location: 30.224100,-92.019800 venmo me")
        .some((x) => x.type === "payment_app"),
    ).toBe(true);
  });
});

describe("hasViolation", () => {
  it("returns true for any flagged content", () => {
    expect(hasViolation("Call me at 504-555-1234")).toBe(true);
    expect(hasViolation("send via venmo")).toBe(true);
  });

  it("returns false for clean content", () => {
    expect(hasViolation("Sounds good!")).toBe(false);
    expect(hasViolation("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// F-TRUST-01 drift characterization: client-only / server-only / boundary cases
// These tests document the CURRENT client behaviour.  Any change that makes
// them fail should be deliberately reviewed against scan_message_content().
// ---------------------------------------------------------------------------

describe("F-TRUST-01 — client-only phrases (no server fraud_flag)", () => {
  // FTU-0461 (audit 12-03): on their own these are ordinary talk ("I didn't get
  // my email confirmation"), so they warn only beside a phone number or email,
  // as contact info, never as "Asking to pay outside Helpr".
  it("'my number' warns beside a phone number, as contact info [CLIENT ONLY]", () => {
    expect(scanMessage("Here is my number for updates")).toEqual([]);
    const v = scanMessage("Here is my number 504-555-0100");
    expect(v.some((x) => x.match === "my number" && x.type === "phone_number" && x.label === "Looks like contact info")).toBe(true);
    expect(v.some((x) => x.type === "direct_pay")).toBe(false);
  });

  it("'my email' warns beside an email, as contact info [CLIENT ONLY]", () => {
    expect(scanMessage("I didn't get my email confirmation")).toEqual([]);
    const v = scanMessage("Send it to my email jane@example.com");
    expect(v.some((x) => x.match === "my email" && x.type === "email")).toBe(true);
  });
});

describe("F-TRUST-01 — 'cash only'/'in cash' now warn client-side too (closed 2026-09-04)", () => {
  // These were server-only: the server strikes the sender for either phrase,
  // but the client showed no warning before send, so the message read as
  // delivered in the sender's own thread while the recipient's copy was
  // silently hidden — a phantom-delivery bug. The client now warns on the
  // same phrases the server acts on; the server remains the sole enforcer
  // (this scanner is advisory-only, per the file header).
  it("flags 'cash only' — client now warns before the server strikes", () => {
    const v = scanMessage("I only take cash only payments");
    expect(v.some((x) => x.type === "direct_pay")).toBe(true);
  });

  it("flags 'in cash' — client now warns before the server strikes", () => {
    const v = scanMessage("Please pay me in cash");
    expect(v.some((x) => x.type === "direct_pay")).toBe(true);
  });
});

describe("F-TRUST-01 — btc/eth word-boundary false-positive guards (client uses \\b, server uses substring)", () => {
  it("does NOT flag 'ethics' (contains 'eth')", () => {
    expect(scanMessage("That raises ethics concerns").some((x) => x.type === "payment_app")).toBe(false);
  });

  it("does NOT flag 'method' (contains 'eth')", () => {
    expect(scanMessage("What payment method is preferred?").some((x) => x.type === "payment_app")).toBe(false);
  });

  it("does NOT flag 'depth' (contains 'eth')", () => {
    expect(scanMessage("I'll clean to a good depth")).not.toSatisfy((v: ReturnType<typeof scanMessage>) =>
      v.some((x) => x.type === "payment_app")
    );
  });

  it("DOES flag bare 'ETH' as a payment app token", () => {
    expect(scanMessage("Send to my ETH wallet 0xABC").some((x) => x.type === "payment_app")).toBe(true);
  });

  it("DOES flag bare 'BTC' as a payment app token", () => {
    expect(scanMessage("My BTC address is 1BoatSLRHtKNngkdXEeobR76b53LETtpyT").some((x) => x.type === "payment_app")).toBe(true);
  });
});

describe("F-TRUST-01 — phone regex: client matches formats server may miss", () => {
  it("detects phone with multiple spaces between groups (client-friendly formatting)", () => {
    // Client regex allows multiple spaces via [\s.-]*; server only allows one non-digit
    expect(scanMessage("My number is 985  555  1234").some((x) => x.type === "phone_number")).toBe(true);
  });

  it("detects phone with +1 country code prefix", () => {
    expect(scanMessage("Reach me at +1 985 555 1234").some((x) => x.type === "phone_number")).toBe(true);
  });

  it("does NOT flag a 9-digit string (order number pattern)", () => {
    expect(scanMessage("Order #12345-6789").some((x) => x.type === "phone_number")).toBe(false);
  });

  it("does NOT flag a dollar amount", () => {
    expect(scanMessage("The job pays $75 for 2 hours").some((x) => x.type === "phone_number")).toBe(false);
  });
});

describe("F-TRUST-02 — evasion heuristics (fullwidth digits + spelled-out numbers)", () => {
  it("flags fullwidth-digit phone numbers (normalized to ASCII before regex)", () => {
    // "５０４-５５５-１２３４" — fullwidth digits that the plain \d regex would miss.
    const v = scanMessage("call me at ５０４-５５５-１２３４");
    expect(v.some((x) => x.type === "phone_number")).toBe(true);
  });

  it("flags a spelled-out phone number (7+ consecutive number-words)", () => {
    const v = scanMessage("my cell is five zero four five five five one two");
    expect(v.some((x) => x.type === "phone_number")).toBe(true);
  });

  it("flags spelled-out numbers with 'oh' for zero", () => {
    const v = scanMessage("ring me five oh four five five five one two three four");
    expect(v.some((x) => x.type === "phone_number")).toBe(true);
  });

  it("does NOT flag casual short number-word usage", () => {
    const v = scanMessage("I have two cats and three dogs at home");
    expect(v.some((x) => x.type === "phone_number")).toBe(false);
  });
});

describe("F-TRUST-01 — clean legitimate job messages produce zero violations", () => {
  const cleanMessages = [
    "Hi, interested in the lawn mowing job. Are you available Saturday?",
    "I can complete the task for $50 and be done in about 2 hours.",
    "Great work today! I'll leave a 5-star review.",
    "The job is at 123 Main Street, Baton Rouge LA 70801.",
    "Please confirm receipt so I can release the payment through the app.",
    "All done! Thanks for using Louisiana Helpr.",
    "Do you accept payment through the platform only?",
    "I'm available Thursday at 10am or Friday afternoon.",
  ];

  for (const msg of cleanMessages) {
    it(`clean: "${msg.slice(0, 60)}..."`, () => {
      expect(scanMessage(msg)).toHaveLength(0);
    });
  }
});

/**
 * Structural guard on the SERVER side, added 2026-09-04 after a lane found
 * that `scan_message_content()`'s off-platform branches had NO word
 * boundaries anywhere except `\mbtc\M`/`\meth\M` — so "text me" struck a
 * sender for writing "a text message", "crypto" struck one for
 * "cryptocurrency", "paypal" struck one for "paypalette".
 *
 * vitest cannot execute Postgres's regex engine (`\m`/`\M` aren't valid
 * JavaScript regex syntax), so this cannot re-run the actual match the way
 * the phone-number tests above do for the client. What it CAN do — and
 * what the file's own header used to warn was missing — is read the LATEST
 * migration that redefines the function and assert every off-platform
 * phrase is still wrapped in `\m...\M`. This fails loudly if someone
 * "simplifies" the regex back to bare substrings, which is exactly how
 * this class of bug shipped the first time: quietly, with a green suite,
 * because nothing here was reading the SQL at all.
 */
describe("scan_message_content() word-boundary guard (server-side, structural)", () => {
  const MIGRATIONS_DIR = resolve(__dirname, "../../supabase/migrations");
  // The patterns moved on 2026-09-06. scan_message_content() now DELEGATES to
  // contact_leak_reason(), because the same rule had to guard `applications`
  // too (a review found phone numbers and emails crossing between strangers
  // through the application note and the offer message, which no trigger
  // scanned). So the word-boundary guard this suite protects lives in the
  // extracted function now.
  //
  // Both markers are searched, newest migration first, so this keeps working
  // whichever function currently owns the patterns — the guard is about the
  // REGEXES, not about which function houses them.
  const FUNCTION_MARKERS = [
    "CREATE OR REPLACE FUNCTION public.contact_leak_reason(",
    "CREATE OR REPLACE FUNCTION public.scan_message_content()",
  ];

  function latestScanMessageContentBody(): string {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort(); // filenames are timestamp-prefixed — lexical sort is chronological
    for (let i = files.length - 1; i >= 0; i--) {
      const sql = readFileSync(resolve(MIGRATIONS_DIR, files[i]), "utf8");
      for (const marker of FUNCTION_MARKERS) {
        const start = sql.indexOf(marker);
        if (start === -1) continue;
        const end = sql.indexOf("$function$;", sql.indexOf("$function$", start) + 1);
        const body = sql.slice(start, end === -1 ? undefined : end);
        // A delegating body carries no patterns — keep looking for the one that
        // actually holds them, or this passes vacuously on a two-line wrapper.
        if (body.includes("venmo")) return body;
      }
    }
    throw new Error(
      `No migration defines a body containing the scanner patterns (looked for ${FUNCTION_MARKERS.join(" or ")}) — the guard itself has drifted`,
    );
  }

  const body = latestScanMessageContentBody();

  // Every phrase/word this migration deliberately word-boundary-guarded.
  // If one of these regresses to a bare substring, this list is the record
  // of what the fix covered — update it deliberately, don't just delete
  // the failing assertion.
  const GUARDED_TERMS = [
    "venmo", "cashapp", "cash app", "zelle", "paypal", "crypto", "bitcoin",
    "btc", "eth",
    "pay me direct", "off the app", "outside the app", "skip the fee",
    "avoid the fee", "cash only", "in cash",
    // FTU-0461 (12-03): "dm me" / "hit me up" left the server rule on purpose (ordinary talk on their own).
    "whatsapp", "telegram", "contact me at",
    "reach me at", "send money to", "pay outside",
  ];

  it("found a definition to check", () => {
    expect(body.length, "latestScanMessageContentBody() returned nothing").toBeGreaterThan(0);
  });

  for (const term of GUARDED_TERMS) {
    it(`"${term}" is wrapped in \\m...\\M, not a bare substring`, () => {
      // Postgres regex literals escape backslashes in the SQL source as
      // written (single backslash inside a plain string), so the literal
      // text to look for is exactly `\mTERM\M`.
      expect(
        body,
        `Expected \\m${term}\\M in scan_message_content() — found the bare word/phrase without a boundary guard, which is the exact bug this test exists to catch.`,
      ).toContain(`\\m${term}\\M`);
    });
  }

});
// The evasion half of the contact-leak filter: fullwidth digits (U+FF10-19)
// are normalised to ASCII before the phone regex runs, mirroring the server's
// translate(). Without it "５０４-５５５-１２３４" composes clean.
// @mutate src/lib/messageScanner.ts | normalizeDigits(content).matchAll(PHONE_REGEX) | content.matchAll(PHONE_REGEX)

// ...and the off-platform-payment phrase list, the rule the server strikes for.
// @mutate src/lib/messageScanner.ts | pay\s*me\s*direct | payXmeXdirect
// ...and the app's own location-share exemption, which is the only reason a
// shared pin is not read as a phone number.
// @mutate src/lib/messageScanner.ts | if (LOCATION_SHARE_REGEX.test(content)) return []; |

// Messages audit M3 (2026-10-30): "call me" / "text me" / "llámame" warn only beside a contact detail, the
// server stopped refusing them alone the same day (20261030150556), and Spanish spelled numbers are caught.
// @mutate src/lib/messageScanner.ts | const callMe = hasContact ? content.match(CALL_ME_PHRASES) : null; | const callMe = content.match(CALL_ME_PHRASES);
// @mutate src/lib/messageScanner.ts | \|cero\|uno\|dos\|tres\|cuatro\|cinco\|seis\|siete\|ocho\|nueve"; | ";
describe("M3: call me only beside a contact detail; Spanish", () => {
  const clean = ["Call me when you get here", "Text me when you're outside", "Llámame cuando llegues", "tengo dos perros y tres gatos"];
  for (const msg of clean) {
    it(`clean: "${msg}"`, () => {
      expect(scanMessage(msg)).toHaveLength(0);
    });
  }
  it("warns on call me next to a phone number, and names the phrase", () => {
    const v = scanMessage("call me at 504-555-0100");
    expect(v.some((x) => x.type === "phone_number")).toBe(true);
    expect(v.some((x) => x.type === "direct_pay" && /call me/i.test(x.match))).toBe(true);
  });
  it("warns on llámame next to an email", () => {
    const v = scanMessage("llámame o escribe a jane.doe@gmail.com");
    expect(v.some((x) => x.type === "direct_pay" && /llámame/i.test(x.match))).toBe(true);
  });
  it("catches a phone number spelled in Spanish, or mixed with English", () => {
    expect(scanMessage("cinco cero cuatro cinco cinco cinco cero uno cero cero").some((x) => x.type === "phone_number")).toBe(true);
    expect(scanMessage("five oh four cinco cinco cinco cero one cero cero").some((x) => x.type === "phone_number")).toBe(true);
  });
  it("warns on mi número / mi correo like my number / my email (FTU-0461: only beside the number or email)", () => {
    expect(scanMessage("te paso mi número")).toEqual([]);
    expect(scanMessage("te paso mi número 504-555-0100").some((x) => x.match === "mi número" && x.label === "Looks like contact info")).toBe(true);
    expect(scanMessage("este es mi correo ana@example.com").some((x) => x.match === "mi correo" && x.type === "email")).toBe(true);
  });
});
