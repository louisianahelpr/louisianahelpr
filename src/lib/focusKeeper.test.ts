/**
 * SPQ-04, SPQ-07, SPQ-20 (audit 2026-12-28): a screen change never leaves a keyboard or screen reader user on <body>.
 * Live, in Chromium and WebKit: opening an item, Help > Fees, Back, the next step of Post a job, a second arrow key on
 * Browse / Posted / Working, and closing "More options" all left focus on the page body with nothing read out.
 *
 * @mutate src/lib/focusKeeper.ts |     return pageHeading(); |     return null;
 * @mutate src/lib/focusKeeper.ts |     if (found) return found; |
 * @mutate src/lib/focusKeeper.ts |   if (search?.tabs) return; |   if (false) return;
 * @mutate src/lib/focusKeeper.ts |     if (at.closest(POPUP)) return afterPopup(); |     if (at.closest(POPUP)) return;
 * @mutate src/lib/focusKeeper.ts |       if (!ours && (landed \|\| !patient)) me.stop(); |
 * @mutate src/components/ScrollToTop.tsx |   useEffect(() => watchFocus(() => currentKeyRef.current), []); |
 * @mutate src/components/ScrollToTop.tsx |     if (!hash) focusNewPage(key, navigationType === "POP"); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { focusNewPage, watchFocus } from "./focusKeeper";

let entry = "a";
let stop: () => void;
const show = (html: string) => { document.body.innerHTML = html; };
const wait = (ms = 250) => vi.advanceTimersByTime(ms);
const on = () => (document.activeElement === document.body ? "BODY" : (document.activeElement?.textContent ?? "").trim());
const press = (el: Element) => { (el as HTMLElement).focus(); (el as HTMLElement).click(); };
const key = (k: string) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const get = (s: string) => document.querySelector(s) as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  entry = "a";
  stop = watchFocus(() => entry);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("a new page", () => {
  it("puts focus on its heading, off the Tab order", () => {
    show("<main><h1>Fees</h1><a href='/x'>x</a></main>");
    focusNewPage("b", false);
    wait();
    expect(on()).toBe("Fees");
    expect(get("h1").tabIndex).toBe(-1);
  });

  it("waits for a page that is still loading, then reads its real name", () => {
    show("<main><h1>Job</h1><div aria-busy='true'></div></main>");
    focusNewPage("b", false);
    wait(1000);
    expect(on()).toBe("BODY");
    show("<main><h1>Mow a lawn</h1></main>");
    wait();
    expect(on()).toBe("Mow a lawn");
  });

  it("follows a page that draws itself again", () => {
    show("<h1>Post a job</h1>");
    focusNewPage("b", false);
    wait();
    show("<h1>Post a job</h1><p>ready</p>");
    expect(on()).toBe("BODY");
    wait();
    expect(on()).toBe("Post a job");
  });

  it("leaves a page alone that put focus somewhere itself, or a tab that kept it", () => {
    show("<h1>Search</h1><input aria-label='q'>");
    get("input").focus();
    focusNewPage("b", false);
    wait(1000);
    expect(document.activeElement).toBe(get("input"));
    get("input").blur();
    wait(1000);
    expect(on()).toBe("BODY");
  });

  it("stops as soon as the member presses a key", () => {
    show("<div aria-busy='true'></div>");
    focusNewPage("b", false);
    wait();
    key("Tab");
    show("<h1>Late</h1>");
    wait(1000);
    expect(on()).toBe("BODY");
  });
});

describe("Back", () => {
  it("goes to the row that was opened, though the list was drawn again", () => {
    show("<h1>Browse</h1><a href='/i/1'>Lamp</a><a href='/i/2'>Chair 2 min ago</a>");
    press(get("a[href='/i/2']"));
    entry = "b";
    show("<h1>Chair</h1>");
    focusNewPage("b", false);
    wait();
    expect(on()).toBe("Chair");
    entry = "a";
    show("<h1>Browse</h1>");
    focusNewPage("a", true);
    wait(500);
    show("<h1>Browse</h1><a href='/i/1'>Lamp</a><a href='/i/2'>Chair 3 min ago</a>");
    wait();
    expect(on()).toBe("Chair 3 min ago");
  });

  it("goes to the heading when the row is gone", () => {
    show("<h1>Browse</h1><a href='/i/9'>Sold lamp</a>");
    press(get("a"));
    entry = "b";
    show("<h1>Browse</h1>");
    focusNewPage("a", true);
    wait(4000);
    expect(on()).toBe("Browse");
  });
});

describe("arrow keys on tabs that swap the screen", () => {
  const tabs = (sel: number) => `<h1>Jobs</h1><div role="tablist" aria-label="Jobs">${["Browse", "Posted", "Working"].map((t, i) => `<button role="tab" aria-selected="${i === sel}">${t}</button>`).join("")}</div>`;
  it("focus lands on the chosen tab, so a second arrow works, and the new page's heading does not take it", () => {
    show(tabs(0));
    get("[aria-selected=true]").focus();
    key("ArrowRight");
    show(tabs(1));
    focusNewPage("b", false);
    wait();
    expect(on()).toBe("Posted");
    key("ArrowRight");
    show(tabs(2));
    focusNewPage("c", false);
    wait();
    expect(on()).toBe("Working");
  });
});

describe("the same page", () => {
  const row = (menu = "") => `<h2>Posted</h2><button>More options</button><button>More options</button>${menu}`;
  it("closing a pop-up goes back to the very button that opened it, though the row was drawn again", () => {
    show(row());
    press(document.querySelectorAll("button")[1]);
    show(row("<div role='dialog'><button>Cancel</button></div>"));
    get("[role=dialog] button").focus();
    key("Escape");
    show(row());
    wait();
    expect(document.activeElement).toBe(document.querySelectorAll("button")[1]);
  });

  it("the same when it is closed by a button inside it", () => {
    show(row("<div role='dialog'><button>Cancel</button></div>"));
    press(document.querySelectorAll("button")[0]);
    press(get("[role=dialog] button"));
    show(row());
    wait();
    expect(document.activeElement).toBe(document.querySelectorAll("button")[0]);
  });

  it("a form's next step reads its own heading", () => {
    show("<h1>Post a job</h1><h2>What do you need?</h2><button>Cleaning</button>");
    press(get("button"));
    wait(4000); // the step's code on a slow phone
    show("<h1>Post a job</h1><h2>Tell us about it</h2><input>");
    wait();
    expect(on()).toBe("Tell us about it");
  });

  it("a row that only disappears moves nothing", () => {
    show("<h1>Saved</h1><h2>Lamp</h2><button>Remove</button>");
    press(get("button"));
    show("<h1>Saved</h1>");
    wait(3000);
    expect(on()).toBe("BODY");
  });
});

it("every page has it: ScrollToTop mounts both halves", () => {
  const src = blankComments(readFileSync(resolve(__dirname, "../components/ScrollToTop.tsx"), "utf8"));
  expect(src).toContain('if (!hash) focusNewPage(key, navigationType === "POP");');
  expect(src).toContain("useEffect(() => watchFocus(() => currentKeyRef.current), []);");
});
