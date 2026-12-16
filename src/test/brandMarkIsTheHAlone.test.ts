/**
 * One brand mark (owner 2026-11-03, Q2042 option 1): the H alone everywhere.
 * The last live "Helpr · LA" lockup was the Declutter guest join panel. Every
 * <HelprMark> the app draws passes `emblemOnly`, so the wordmark ("Helpr" +
 * "· LA") is never drawn.
 *
 * @mutate src/components/declutter/DeclutterGuest.tsx |       <HelprMark to="/" size="sm" emblemOnly /> |       <HelprMark to="/" size="sm" />
 * The PDF letterhead (src/lib/pdfDocument.ts, every shared PDF) is the H image
 * alone too (owner 2026-11-03): no "Helpr" wordmark text, no "· LA" tail.
 *
 * @mutate src/lib/pdfDocument.ts |   doc.addImage(HELPR_MARK_PNG, "PNG", MARGIN, 52, MARK_W, MARK_H);\n |   doc.addImage(HELPR_MARK_PNG, "PNG", MARGIN, 52, MARK_W, MARK_H);\n  doc.text("Helpr", MARGIN + MARK_W + 10, 78);\n
 * @mutate src/lib/pdfDocument.ts |   doc.addImage(HELPR_MARK_PNG, "PNG", MARGIN, 52, MARK_W, MARK_H);\n |   doc.text("Helpr \u00b7 LA", MARGIN, 78);\n
 * @mutate src/components/PageHeader.tsx | <HelprMark to="/home" size="md" emblemOnly lockup /> | <HelprMark to="/home" size="md" hideEmblem />
 *
 * Owner 2026-12-15 ~7:45 PM (pop-up, mockup option 3; supersedes Q2042's "H alone everywhere", closes audit V-002):
 * the HEADER mark is the H with a small letter-spaced "LOUISIANA" over "Helpr" (`emblemOnly lockup`) on the
 * signed-out bar, the desktop rail, the phone top bar and the Log in / Sign up cards. Still never "Helpr · LA".
 *
 * @mutate src/components/Navbar.tsx | <HelprMark to="/" size="md" emblemOnly lockup className="shrink-0" | <HelprMark to="/" size="md" emblemOnly className="shrink-0"
 * @mutate src/components/DesktopSidebarNav.tsx | <HelprMark to="/home" size="md" emblemOnly lockup /> | <HelprMark to="/home" size="md" emblemOnly />
 * @mutate src/components/auth/AuthCardHead.tsx | <HelprMark to="/" size="lg" emblemOnly lockup /> | <HelprMark to="/" size="lg" emblemOnly />
 * @mutate src/components/HelprMark.tsx |             Louisiana\n | \n
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { blankComments } from "./helpers/blankNonCode";

const files = execFileSync("git", ["ls-files", "src/*.tsx", "src/**/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !/\.test\.tsx$/.test(f) && fs.existsSync(f));

const uses = files.flatMap((f) => {
  const code = blankComments(fs.readFileSync(f, "utf8"));
  return [...code.matchAll(/<HelprMark\b[^>]*>/g)].map((m) => ({ f, tag: m[0] }));
});

describe("the brand mark is the H alone", () => {
  it("finds the app's HelprMark uses", () => {
    // 11 since owner 11-21: Login's and Create account's card heads draw the H through the shared AuthCardMarkRow.
    expect(uses.length).toBeGreaterThan(11);
    expect(uses.some((u) => u.f === "src/components/declutter/DeclutterGuest.tsx")).toBe(true);
  });

  it("every HelprMark is emblemOnly (no 'Helpr · LA' wordmark)", () => {
    const wordmarks = uses.filter((u) => !/\bemblemOnly\b/.test(u.tag)).map((u) => `${u.f}: ${u.tag}`);
    expect(wordmarks).toEqual([]);
  });

  it("the header marks draw the LOUISIANA / Helpr lockup (owner 2026-12-15, audit V-002)", () => {
    const HEADER_FILES = [
      "src/components/Navbar.tsx",
      "src/components/DesktopSidebarNav.tsx",
      "src/components/sections/AppTopBar.tsx",
      "src/components/PageHeader.tsx",
      "src/components/auth/AuthCardHead.tsx",
    ];
    const header = uses.filter((u) => HEADER_FILES.includes(u.f));
    expect(header.length).toBeGreaterThan(7);
    expect(header.filter((u) => !/\blockup\b/.test(u.tag)).map((u) => `${u.f}: ${u.tag}`)).toEqual([]);
    for (const f of HEADER_FILES) expect(header.some((u) => u.f === f), f).toBe(true);
    // The lockup's words: "Louisiana" (shown in capitals) over "Helpr", never the "· LA" tail.
    const mark = blankComments(fs.readFileSync("src/components/HelprMark.tsx", "utf8"));
    expect(mark).toMatch(/emblemOnly && lockup && \([\s\S]*?className="helpr-lockup-state uppercase"[\s\S]*?>\s*Louisiana\s*<\/span>[\s\S]*?>\s*Helpr\s*<\/span>/);
  });

  it("the PDF letterhead draws the H image and no wordmark text", () => {
    const pdf = blankComments(fs.readFileSync("src/lib/pdfDocument.ts", "utf8"));
    expect(pdf).toMatch(/doc\.addImage\(HELPR_MARK_PNG,/);
    const texts = [...pdf.matchAll(/\.text\(\s*("[^"]*"|'[^']*'|`[^`]*`)/g)].map((m) => m[1]);
    expect(texts.filter((t) => /Helpr|\bLA\b|\\u00b7|\u00b7/.test(t))).toEqual([]);
  });
});
