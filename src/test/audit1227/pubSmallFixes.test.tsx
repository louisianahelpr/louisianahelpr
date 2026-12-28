/**
 * Audit 12-27, the small public page fixes: PUB-10 (25 Days hero), PUB-14 (side menu line), PUB-16 (planner name box),
 * PUB-17 (dark lines), PUB-18 (text alerts example), PUB-19 (sponsor boxes), PUB-21 (guessed addresses).
 *
 * @mutate src/components/sponsor/EntrantAbout.tsx |           <HeadlineMain text={C.hero.headline} /> |
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | [data-theme="dark"] .gg{--gg-line:hsl(var(--border) / .6)} |
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-side-sub{display:block;margin:-4px 10px 6px 10px; | .gg-side-sub{display:block;margin:-12px 10px 6px 10px;
 * @mutate src/pages/info/giftGuides/fun/FunPage.tsx | .gg-plan-add>input{flex:1 1 100%} | .gg-plan-add>input{flex:1}
 * @mutate src/pages/info/SmsOptInBody.tsx | <span className="mb-2 inline-block | <span className="absolute top-3 left-3
 * @mutate vercel.json |       "source": "/you", |       "source": "/youx",
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { EntrantThanks } from "@/components/sponsor/EntrantAbout";
import { SmsOptInBody } from "@/pages/info/SmsOptInBody";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

const read = (p: string) => readFileSync(p, "utf8");

describe("audit 12-27: small public page fixes", () => {
  it("PUB-10: the page after the giveaway names it in the big title, under the thank-you", () => {
    const h1 = render(<MemoryRouter><EntrantThanks /></MemoryRouter>).container.querySelector("h1")!;
    expect(h1.textContent).toMatch(/^Thank you, Louisiana!.*25 Days of Louisiana Giveaways$/);
    expect(h1.querySelector(".lh25-h1-main")).not.toBeNull();
    expect(h1.querySelector(".lh25-h1-rule")).not.toBeNull();
  });

  it("PUB-14 / PUB-17: the side menu's small line stays below its row, and dark mode has its own faint line", () => {
    const pull = Number(/\.gg-side-sub\{display:block;margin:(-?\d+)px/.exec(GIFT_GUIDES_CSS)![1]);
    // The row's own padding under its words is 4px, so anything deeper is drawn over a second line of words.
    expect(pull).toBeGreaterThanOrEqual(-4);
    expect(GIFT_GUIDES_CSS).toContain('[data-theme="dark"] .gg{--gg-line:hsl(var(--border) / .6)}');
  });

  it("PUB-16: on a phone the planner's name box has a line of its own", () => {
    expect(read("src/pages/info/giftGuides/fun/FunPage.tsx")).toContain("@media (max-width:479px){.gg-plan-add{flex-wrap:wrap}.gg-plan-add>input{flex:1 1 100%}");
  });

  it("PUB-18: each Example tag sits above its picture, never on it", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    const tags = [...container.querySelectorAll<HTMLElement>("[data-sms-example-tag]")];
    expect(tags).toHaveLength(2);
    for (const t of tags) {
      expect(t.className).not.toMatch(/\babsolute\b/);
      expect(t.nextElementSibling?.tagName).toBe("IMG");
    }
  });

  it("PUB-19: two boxes are two centred columns", () => {
    expect(read("src/pages/sponsor/sponsor.css")).toMatch(/\.lh25-grid3:not\(:has\(> :nth-child\(3\)\)\) \{ grid-template-columns: repeat\(2, [^;]+; justify-content: center; \}/);
  });

  it("PUB-21: /post, /you and a town address cut short land on a real page", () => {
    const { redirects } = JSON.parse(read("vercel.json")) as { redirects: { source: string; destination: string; permanent: boolean }[] };
    const to = (s: string) => redirects.find((r) => r.source === s);
    expect(to("/post")).toMatchObject({ destination: "/post-job", permanent: false });
    expect(to("/you")).toMatchObject({ destination: "/profile", permanent: false });
    expect(to("/hire")).toMatchObject({ destination: "/helprs", permanent: false });
    expect(to("/hire/:service")).toMatchObject({ destination: "/helprs", permanent: false });
  });
});
