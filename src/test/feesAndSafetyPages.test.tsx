/**
 * F255 (audit 11-10, owner 2026-11-11 morning pop-up): there was no Fees or Safety page (both 404), so a first-timer
 * could not find what Louisiana Helpr charges or how members are kept safe. Now /fees says, in words only (owner rule
 * #20: no rate, no number), "Posting a job is free. Any service fee is shown before you pay. Helprs see their pay
 * before they apply." (wording made exact by the owner 2026-11-11 afternoon, OWNER-DECISIONS.md; the setup-fee sentence
 * went 2026-12-15 with the fee, audit V-006) and /safety says members are ID checked (only while the identity_check switch is on),
 * money is held until you approve the work, and a problem can be reported from any job. Both are lazy routes, served
 * by vercel.json (else the catch-all serves Not found) and linked from the footer.
 *
 * Red first (2026-11-11) against origin/main 7a86319c6e: no route, no page, no footer link.
 *
 * @mutate src/pages/info/shortInfoCard.ts | export const INFO_COLUMN = "mx-auto max-w-2xl"; | export const INFO_COLUMN = "page-measure mx-auto";
 * @mutate src/App.tsx |       <Route path="/fees" element= |       <Route path="/fees-old" element=
 * @mutate src/components/Footer.tsx |               <Link to="/safety" className={FOOTER_LINK}> |               <Link to="/help" className={FOOTER_LINK}>
 * @mutate src/lib/i18n/enPublic.ts |   "fees.helprsSeePay": "Helprs see their pay before they apply.", |   "fees.helprsSeePay": "Helprs see their pay (10% + 70¢ off) before they apply.",
 * @mutate src/pages/info/Safety.tsx |         {idCheckOn && <li className={INFO_CARD_ROW}>{t("safety.idChecked")} | {true && <li className={INFO_CARD_ROW}>{t("safety.idChecked")}
 *
 * Owner 12-7 (exec review "Muse", OWNER-DECISIONS.md): H1, /fees keeps the job-fee sentences exactly and adds ONE line
 * after them, "Full details in our Terms.", with "Terms" linked to /terms in the site's link style (no fee numbers);
 * H2, /safety says "We don't run background checks or insure jobs. In an emergency, call 911 first." right after the
 * money-held line. English and Spanish.
 * @mutate src/pages/info/Fees.tsx | <Link to="/terms" className="link-standard">{t("fees.termsLink")}</Link>. | {t("fees.termsLink")}.
 * @mutate src/lib/i18n/enPublic.ts |   "fees.termsLead": "Full details in our", |   "fees.termsLead": "See the",
 * @mutate src/pages/info/Safety.tsx |         <li className={INFO_CARD_ROW} data-safety-not-covered="">{t("safety.notCovered")}</li> |
 * @mutate src/lib/i18n/esPublic.ts |   "safety.notCovered": "No hacemos verificaciones de antecedentes ni aseguramos los trabajos. En una emergencia, llame primero al 911.", |   "safety.notCovered": "We don't run background checks or insure jobs. In an emergency, call 911 first.",
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const idOn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => idOn.value }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import Fees from "@/pages/info/Fees";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import Safety from "@/pages/info/Safety";

const ROOT = resolve(__dirname, "../..");
const read = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

describe("F255: /fees and /safety (owner 2026-11-11)", () => {
  it("/fees: the owner's exact sentences, words only (no number, no rate)", () => {
    const { container } = render(<MemoryRouter><Fees /></MemoryRouter>);
    // The Jobs sentences only: Declutter's own line (design audit areas 11-18 #9) names its fee, owner 11-07, and is
    // pinned by area01LandingGuest1118.test.tsx.
    const bodyEl = container.querySelector("[data-fees-body]")!.cloneNode(true) as HTMLElement;
    bodyEl.querySelector("[data-fees-declutter]")?.remove();
    bodyEl.querySelector("[data-fees-terms]")?.remove();
    bodyEl.querySelectorAll("[data-fees-extra]").forEach((n) => n.remove());
    const body = bodyEl.textContent!;
    // Owner 2026-12-15 (audit V-006, "It's gone, fix the words"): the setup-fee sentence is gone with the fee.
    expect(body).toBe("Posting a job is free.Any service fee is shown before you pay.Helprs see their pay before they apply.");
    expect(body).not.toMatch(/\d|%|¢|\$/);
    // Design audit 11-17 #15: the lines are rows of Help's white rounded list card, in a 672px column.
    const list = container.querySelector("[data-fees-body]")!;
    expect(list.tagName).toBe("UL");
    expect(list.className).toMatch(/\bmax-w-2xl\b/);
    expect(list.className).toMatch(/\brounded-\[20px\] border border-border bg-card\b/);
    // Three Jobs rows and the Terms line (owner 12-7; the setup-fee row went 12-15), then sales tax and boost (FTU-0682); Declutter's fee row is its own group.
    expect(list.querySelectorAll("li").length).toBe(6);
    expect(list.querySelectorAll("li:not([data-fees-declutter]):not([data-fees-terms]):not([data-fees-extra])").length).toBe(3);
  });

  // FTUD-236: Jobs and Declutter are split under their own headings; from Declutter (?for=declutter) Declutter is first.
  // @mutate src/pages/info/Fees.tsx | const declutterFirst = params.get("for") === "declutter"; | const declutterFirst = false;
  // @mutate src/components/Footer.tsx | to={fromDeclutter ? "/fees?for=declutter" : "/fees"} | to="/fees"
  it("FTUD-236: /fees has a Jobs group and a Declutter group; ?for=declutter opens on Declutter", () => {
    const heads = (url: string) => {
      const { container, unmount } = render(<MemoryRouter initialEntries={[url]}><Fees /></MemoryRouter>);
      const groups = [...container.querySelectorAll<HTMLElement>("[data-fees-group]")].map((g) => [g.dataset.feesGroup, g.querySelector("h2")?.textContent]);
      const decl = container.querySelector("[data-fees-group=declutter] [data-fees-declutter]")?.textContent ?? "";
      unmount();
      return { groups, decl };
    };
    expect(heads("/fees").groups).toEqual([["jobs", "Jobs"], ["declutter", "Declutter"]]);
    const fromDecl = heads("/fees?for=declutter");
    expect(fromDecl.groups).toEqual([["declutter", "Declutter"], ["jobs", "Jobs"]]);
    // OWN-10 (#5254): the fee is figured on the item price and any shipping or seller delivery charge.
    expect(fromDecl.decl).toContain("5% of the item price and of any shipping or seller delivery charge, plus 70 cents");
    expect(fromDecl.decl).toContain("The seller receives the whole item price.");
    expect(esPublic["fees.jobsHead"]).toBe("Trabajos");
    expect(read("src/components/Footer.tsx")).toContain('to={fromDeclutter ? "/fees?for=declutter" : "/fees"}');
  });

  it("/fees (owner 12-7, H1): \"Full details in our Terms.\" right after the job-fee sentences, Terms linked, EN and ES", () => {
    const { container } = render(<MemoryRouter><Fees /></MemoryRouter>);
    const rows = [...container.querySelectorAll<HTMLElement>("[data-fees-body] li")];
    expect(rows.length).toBeGreaterThan(3);
    const terms = container.querySelector<HTMLElement>("[data-fees-terms]")!;
    expect(terms.textContent).toBe("Full details in our Terms.");
    // Right after the last job-fee sentence, before Declutter's line.
    expect(rows.indexOf(terms)).toBe(rows.findIndex((r) => r.textContent === enPublic["fees.helprsSeePay"]) + 1);
    const links = [...terms.querySelectorAll("a")];
    expect(links.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([["/terms", "Terms"]]);
    expect(links[0].className).toMatch(/\blink-standard\b/);
    expect(terms.textContent).not.toMatch(/\d|%|¢|\$/);
    expect(`${esPublic["fees.termsLead"]} ${esPublic["fees.termsLink"]}.`).toBe("Todos los detalles están en nuestros Términos.");
    for (const v of [enPublic["fees.termsLead"], esPublic["fees.termsLead"]]) expect(v).not.toMatch(/[\u2014\u2013]/);
  });

  // FTU-0682 (owner 12-22): one short line each for sales tax and boost, words only, in both languages.
  // @mutate src/pages/info/Fees.tsx |         <li className={INFO_CARD_ROW} data-fees-extra="tax">{t("fees.salesTax")}</li>\n |
  // @mutate src/pages/info/Fees.tsx |         <li className={INFO_CARD_ROW} data-fees-extra="boost">{t("fees.boost")}</li>\n |
  it("FTU-0682: /fees says sales tax and boost in one short line each", () => {
    const { container } = render(<MemoryRouter><Fees /></MemoryRouter>);
    const extra = [...container.querySelectorAll<HTMLElement>("[data-fees-group=jobs] [data-fees-extra]")].map((n) => n.textContent);
    expect(extra).toEqual([
      "Most jobs have no sales tax. If yours does, you see it before you pay.",
      "Boosting a job is optional. You see the price before you pay.",
    ]);
    for (const k of ["fees.salesTax", "fees.boost"] as const) {
      for (const v of [enPublic[k], esPublic[k]]) expect(v).not.toMatch(/\d|%|¢|\$|[\u2014\u2013]/);
      expect(esPublic[k]).not.toBe(enPublic[k]);
    }
  });

  it("/safety: ID check (switch on), Stripe holds the money until you approve, where to report a problem", () => {
    idOn.value = true;
    const { container, unmount } = render(<MemoryRouter><Safety /></MemoryRouter>);
    const items = [...container.querySelectorAll("[data-safety-body] li")].map((li) => li.textContent);
    expect(items.length).toBeGreaterThan(2);
    // Owner 2026-11-20: the ID check is for posting and doing jobs, never Declutter.
    expect(items[0]).toMatch(/^Everyone who hires, works or delivers is ID checked/);
    expect(items).toContain("When you pay, Stripe, our payment company, holds your money until you approve the work. Then it goes to your Helpr.");
    expect(items).toContain("Something wrong on a job? While it’s going on, tap Report a problem. Once it’s marked done, tap Something’s not right before you approve. How reporting works");
    // Owner 12-7 (H2): what Helpr does not cover, right after the money-held line.
    const nc = "We don't run background checks or insure jobs. In an emergency, call 911 first.";
    expect(items[items.indexOf("When you pay, Stripe, our payment company, holds your money until you approve the work. Then it goes to your Helpr.") + 1]).toBe(nc);
    expect(esPublic["safety.notCovered"]).toBe("No hacemos verificaciones de antecedentes ni aseguramos los trabajos. En una emergencia, llame primero al 911.");
    for (const v of [enPublic["safety.notCovered"], esPublic["safety.notCovered"]]) expect(v).not.toMatch(/[\u2014\u2013]/);
    unmount();
    // With the identity_check switch off, the page never promises an ID check.
    idOn.value = false;
    render(<MemoryRouter><Safety /></MemoryRouter>);
    expect(screen.queryByText(/ID checked/)).toBeNull();
    expect(document.querySelector("[data-safety-report]")?.textContent).toBe("Something wrong on a job? While it’s going on, tap Report a problem. Once it’s marked done, tap Something’s not right before you approve. How reporting works");
    idOn.value = true;
  });

  it("both are lazy routes, served by vercel.json, and linked from the footer", () => {
    const app = read("src/App.tsx");
    const vercel = JSON.parse(readFileSync(resolve(ROOT, "vercel.json"), "utf8")) as { rewrites: { source: string; destination: string }[] };
    const footer = read("src/components/Footer.tsx");
    for (const [path, name] of [["/fees", "Fees"], ["/safety", "Safety"]] as const) {
      expect(app).toContain(`const ${name} = lazyWithPreload(() => import("./pages/info/${name}"));`);
      expect(app).toContain(`<Route path="${path}" element=`);
      expect(vercel.rewrites.filter((r) => r.source === path).map((r) => r.destination)).toEqual([`/api/share?_og=page&_id=${path.slice(1)}`, "/index.html"]);
      // FTUD-236: the Fees link opens on Declutter's fees from a Declutter page.
      expect(footer).toContain(path === "/fees" ? `<Link to={fromDeclutter ? "/fees?for=declutter" : "/fees"} className={FOOTER_LINK}>` : `<Link to="${path}" className={FOOTER_LINK}>`);
    }
  });
});
