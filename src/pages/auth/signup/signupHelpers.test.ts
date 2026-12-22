import { describe, it, expect } from "vitest";
import {
  formatPhone,
  suggestEmailCorrection,
  passwordStrength,
  NEW_PASSWORD_RULES,
  PASSWORD_RULES,
  PASSWORD_MIN_LENGTH,
  unmetPasswordRules,
  passwordProblem,
  fileToBase64,
} from "./signupHelpers";

describe("formatPhone", () => {
  it("returns empty string for no digits", () => {
    expect(formatPhone("")).toBe("");
    expect(formatPhone("abc")).toBe("");
  });

  it("formats partial input as user types", () => {
    expect(formatPhone("5")).toBe("(5");
    expect(formatPhone("504")).toBe("(504");
    expect(formatPhone("5045")).toBe("(504) 5");
    expect(formatPhone("504555")).toBe("(504) 555");
    expect(formatPhone("5045551")).toBe("(504) 555-1");
  });

  it("formats a complete 10-digit number", () => {
    expect(formatPhone("5045551234")).toBe("(504) 555-1234");
  });

  it("strips non-digit characters", () => {
    expect(formatPhone("(504) 555-1234")).toBe("(504) 555-1234");
    expect(formatPhone("504.555.1234")).toBe("(504) 555-1234");
    expect(formatPhone("+1 (504) 555-1234")).toBe("(504) 555-1234");
  });

  it("drops digits past the 10th", () => {
    expect(formatPhone("50455512349999")).toBe("(504) 555-1234");
  });
});


describe("suggestEmailCorrection", () => {
  it("corrects common domain typos", () => {
    expect(suggestEmailCorrection("jane@gmial.com")).toBe("jane@gmail.com");
    expect(suggestEmailCorrection("jane@yaho.com")).toBe("jane@yahoo.com");
    expect(suggestEmailCorrection("jane@hotmial.com")).toBe("jane@hotmail.com");
    expect(suggestEmailCorrection("jane@outlok.com")).toBe("jane@outlook.com");
  });

  it("leaves an exact provider match untouched", () => {
    expect(suggestEmailCorrection("jane@gmail.com")).toBeNull();
    expect(suggestEmailCorrection("jane@icloud.com")).toBeNull();
  });

  it("does not touch legitimate custom domains (too far from any provider)", () => {
    expect(suggestEmailCorrection("jane@louisianahelpr.com")).toBeNull();
    expect(suggestEmailCorrection("jane@acmecorp.io")).toBeNull();
  });

  it("returns null for malformed input", () => {
    expect(suggestEmailCorrection("jane")).toBeNull();
    expect(suggestEmailCorrection("@gmail.com")).toBeNull();
    expect(suggestEmailCorrection("jane@localhost")).toBeNull();
  });
});

describe("passwordStrength", () => {
  it("scores an empty password as 0 with no label", () => {
    expect(passwordStrength("")).toEqual({ score: 0, label: "" });
  });

  it("climbs with length and is Strong exactly when the password is long enough", () => {
    expect(["a", "abcd", "abcdefgh", "abcdefghijk", "abcdefghijkl"].map((p) => passwordStrength(p).label))
      .toEqual(["Weak", "Fair", "Almost", "Almost", "Strong"]);
    // Variety earns nothing on a short one: the server refuses it.
    expect(passwordStrength("Ab1!efghijk").label).not.toBe("Strong");
    expect(passwordStrength("Ab1!efghijk").score).toBeLessThan(4);
  });
});

/** FTU-1695 (owner 12-22): length only, 12 or more. Passwords are written out by hand, never derived from the list. */
describe("PASSWORD_RULES", () => {
  it("accepts any 12 characters: no capital, number or symbol is asked for", () => {
    for (const p of ["abcdefghijkl", "ABCDEFGHIJKL", "123456789012", "three little words", "CoworkQA2026x", "contraseñas12", "Qa#Helpr2026!x"]) {
      expect(unmetPasswordRules(p), p).toHaveLength(0);
      // null, not an empty string: the caller renders on truthiness.
      expect(passwordProblem(p), p).toBeNull();
    }
  });

  it("refuses 11 characters however varied, and says so", () => {
    expect(unmetPasswordRules("Ab1!efghijk").map((r) => r.label)).toEqual(["12+ characters"]);
    expect(passwordProblem("Ab1!")).toBe("Your password still needs 12 characters or more.");
  });

  it("is one rule, and the phone's password suggester is told the same one", () => {
    expect(PASSWORD_RULES.map((r) => r.label)).toEqual(["12+ characters"]);
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(NEW_PASSWORD_RULES).toBe("minlength: 12;");
  });
});

// @mutate src/pages/auth/signup/signupHelpers.ts | if (unmetPasswordRules(password).length === 0) score = 4; | if (password.length > 7) score = 4;
// @mutate src/pages/auth/signup/signupHelpers.ts | export const PASSWORD_MIN_LENGTH = 12; | export const PASSWORD_MIN_LENGTH = 8;

describe("fileToBase64 (CC-006)", () => {
  it("rejects, never hangs, when the read is aborted", async () => {
    const Real = globalThis.FileReader;
    // Fires only the abort terminal event, as a browser does for an aborted read.
    class AbortingReader {
      onload: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onabort: (() => void) | null = null;
      readAsDataURL() {
        setTimeout(() => this.onabort?.(), 0);
      }
    }
    globalThis.FileReader = AbortingReader as unknown as typeof FileReader;
    try {
      const outcome = await Promise.race([
        fileToBase64(new File(["abcd"], "a.png")).then(() => "resolved", () => "rejected"),
        new Promise((r) => setTimeout(() => r("hung"), 1000)),
      ]);
      expect(outcome).toBe("rejected");
    } finally {
      globalThis.FileReader = Real;
    }
  });

  it("still resolves an ordinary file", async () => {
    await expect(fileToBase64(new File(["abcd"], "a.png"))).resolves.toBe("YWJjZA==");
  });
});
