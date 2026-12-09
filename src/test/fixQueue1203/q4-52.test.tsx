/**
 * Fix queue 12-03, Q4-52 (everything else: street address, toasts, sign-up, Free asks, Wanted names, Safety, job
 * volume). One test per finding, named by its id.
 *
 * @mutate src/lib/streetAddressRule.ts | "Your street address goes only to the Helpr who accepts your offer." | "Your street address goes only to the Helpr you offer the job to."
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {streetOpen && job.location && job.status !== "cancelled" ? ( |             {isHired && job.location && job.status !== "cancelled" ? (
 * @mutate src/lib/toastPolicy.ts |       const withTime = opts.duration === undefined ? { ...opts, duration: failureToastDuration(message, data) } : data; |       const withTime = data;
 * @mutate src/lib/toastPolicy.ts |   return Math.min(12000, Math.max(6000, 4000 + 60 * (text(message) + text(description)))); |   return 4000;
 * @mutate src/components/declutter/FreeAskSheet.tsx |           {" "}{t("fask.noteIfNot", { name: giverFirstName })} |
 * @mutate src/pages/info/Safety.tsx |       <p className={`${INFO_COLUMN} mb-4 px-1 text-ds-15 text-muted-foreground`} data-safety-intro="">{t("safety.intro")}</p> |
 * @mutate src/pages/info/Safety.tsx |           <Link to="/help#faq-trust-safety" className="underline underline-offset-2">{t("safety.reportHelpLink")}</Link> |
 * @mutate src/pages/info/Safety.tsx |           <h2 id="safety-wrong" className="mb-2 px-1 text-ds-17 font-semibold" data-safety-group="wrong">{t("safety.groupWrong")}</h2> |
 * @mutate supabase/migrations/20261209235500_q4_52_free_notices_say_ask.sql | PERFORM public.declutter_notify(v_seller, 'new_offers', 'A neighbor is taking your free item', | PERFORM public.declutter_notify(v_seller, 'new_offers', 'Someone claimed your free item',
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["A neighbor asked for your free item", "Un vecino pidió su artículo gratis"], |
 *
 * FTU-1309 server part: backend proof src/test/pglite/q452FreeNoticesSayAsk.pglite.mjs (migration 20261209235500,
 * 3x replay; NEW_MIGRATION=skip red: 5 FAIL).
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => true }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import { STREET_ADDRESS_RULE } from "@/lib/streetAddressRule";
import { applyToastPolicy, failureToastDuration } from "@/lib/toastPolicy";
import { enSignupWhy } from "@/lib/i18n/enSignupWhy";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { enJobs } from "@/lib/i18n/enJobs";
import { enFree } from "@/lib/i18n/enFree";
import { esFree } from "@/lib/i18n/esFree";
import { enFreeAsk } from "@/lib/i18n/enFreeAsk";
import { esFreeAsk } from "@/lib/i18n/esFreeAsk";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { SHELL_EMPTY_HTML } from "@/lib/browseShellCards.mjs";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import Safety from "@/pages/info/Safety";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
/** No AI tells in new copy: no em or en dash, no "seamless" family. */
const plain = (v: string) => expect(v).not.toMatch(/[—–]|seamless|effortless/i);

afterEach(cleanup);

describe("Q4-52", () => {
  it("FTU-1450: the street goes to the Helpr who accepts; an offered Helpr's job page shows the town, not an Address row", () => {
    expect(STREET_ADDRESS_RULE).toBe("Your street address goes only to the Helpr who accepts your offer.");
    expect(enAccount["str.addr.help"]).toBe(`Helprs see only the town. ${STREET_ADDRESS_RULE}`);
    expect(es["jobPage.streetAfterAccept"]).toBeTruthy();
    expect(enJobs["jobPage.streetAfterAccept"]).toBe("Street address after you accept");
    const page = code("src/pages/jobs/jobPage/JobPage.tsx");
    // The rendered proof is JobPage.test.tsx ("FTU-1450: the offered Helpr sees the town..."); here, the one gate.
    expect(page).toContain("const streetOpen = isHired && (onCrew ? crewConfirmed : !!job.helper_confirmed_at);");
    expect(page).toContain('{streetOpen && job.location && job.status !== "cancelled" ? (');
    expect(page).not.toContain('{isHired && job.location && job.status !== "cancelled" ? (');
  });

  it("FTU-1613: a failure toast with no duration stays 4 s + 60 ms a character, 6 to 12 s; explicit ones are left alone", () => {
    expect(failureToastDuration("Card declined")).toBe(6000);
    const long = "Work started, we saved it, but couldn't tell the person who posted this job. Send them a message so they know.";
    expect(failureToastDuration(long)).toBe(4000 + 60 * long.length);
    expect(failureToastDuration("x".repeat(400))).toBe(12000);
    expect(failureToastDuration("Short", { description: "d".repeat(100) })).toBe(4000 + 60 * 105);

    const realError = vi.fn(() => "id");
    const realWarning = vi.fn(() => "id");
    const keep = { error: toast.error, warning: toast.warning, success: toast.success, info: toast.info, message: toast.message };
    toast.error = realError as unknown as typeof toast.error;
    toast.warning = realWarning as unknown as typeof toast.warning;
    try {
      applyToastPolicy();
      toast.error(long);
      expect(realError).toHaveBeenLastCalledWith(long, { duration: 4000 + 60 * long.length });
      toast.error("Payment failed", { duration: Infinity, id: "pay" });
      expect(realError).toHaveBeenLastCalledWith("Payment failed", { duration: Infinity, id: "pay" });
      toast.error("Saved?", { duration: 3000 });
      expect(realError).toHaveBeenLastCalledWith("Saved?", { duration: 3000 });
      toast.warning("Heads up", { duration: undefined, id: "w" });
      expect(realWarning).toHaveBeenLastCalledWith("Heads up", { duration: 6000, id: "w" });
      // A second apply (hot reload) does not wrap twice.
      applyToastPolicy();
      toast.error("Once");
      expect(realError).toHaveBeenLastCalledWith("Once", { duration: 6000 });
    } finally {
      Object.assign(toast, keep);
    }
  });

  it("FTU-0013: the sign-up subtitle says the draft is in THIS browser and to come back here, not 'we'll bring you back'", () => {
    expect(enSignupWhy["signup.postSubtitle"]).toBe("Your job post is saved in this browser. After you confirm your email, come back here and log in to post it.");
    expect(enSignupWhy["signup.sellSubtitle"]).toBe("Your listing is saved in this browser. After you confirm your email, come back here and log in to post it.");
    for (const k of ["signup.postSubtitle", "signup.sellSubtitle"] as const) {
      expect(enSignupWhy[k]).not.toMatch(/this device|bring you right back/);
      expect(es[k]).toMatch(/en este navegador/);
      expect(es[k]).not.toMatch(/dispositivo|le traeremos/);
      plain(enSignupWhy[k]);
    }
  });

  it("FTU-0713: the 30-day pause is told before asking, in How it works and under the Ask button", () => {
    const rule = "If you're picked and miss the pickup, free asks pause for 30 days.";
    expect(enFreeAsk["fask.upTo3"]).toBe(`You can ask for up to 3 free items at a time. ${rule}`);
    expect(enFree["free.rulesLine"].endsWith(`You can ask for up to 3 free items at a time. ${rule}`)).toBe(true);
    expect(esFreeAsk["fask.upTo3"]).toMatch(/30 días\.$/);
    expect(esFree["free.rulesLine"]).toMatch(/30 días\.$/);
    expect(code("src/components/declutter/FreeAskSheet.tsx")).toContain('{t("fask.upTo3")}');
  });

  it("FTU-1301: the asker is told the ask ends if the giver hasn't picked by their time", () => {
    expect(enFreeAsk["fask.noteIfNot"]).toBe("If {name} hasn't picked by then, your ask ends.");
    expect(esFreeAsk["fask.noteIfNot"]).toMatch(/\{name\}.*su pedido termina\.$/);
    expect(enFree["free.rulesLine"]).toContain("If they haven't picked by your time, your ask ends.");
    expect(esFree["free.rulesLine"]).toContain("Si no ha elegido antes de su hora, su pedido termina.");
    // Rendered in the sheet note (declutterYourOffer.test.tsx reads the whole note).
    expect(code("src/components/declutter/FreeAskSheet.tsx")).toContain('{" "}{t("fask.noteIfNot", { name: giverFirstName })}');
  });

  it("FTU-1309 (client part): Wanted says offer, the free no-show says pickup", () => {
    const wanted = code("src/components/declutter/DeclutterWantedViews.tsx");
    for (const gone of ["No replies from sellers yet.", "1 reply from a seller:", "replies from sellers:", "Any answer you already have", "Waiting on sellers near you to answer\""]) {
      expect(wanted).not.toContain(gone);
    }
    expect(wanted).toContain("No offers from sellers yet.");
    expect(wanted).toContain('"1 offer from a seller:"');
    expect(wanted).toContain("Waiting on sellers near you to send an offer");
    expect(enDeclBuy["dhs.ns.ifNotFree"]).toBe("If they don't, this pickup is cancelled. Nothing was charged.");
  });

  it("FTU-0152: no claim that jobs post all day or every day, in the app, the raw HTML shell and Spanish", () => {
    expect(enPublic["pub.guest.emptyBody"]).toBe("Jobs show up here as soon as neighbors post them.");
    expect(enPublic["pub.job.unavailableBody"]).toBe("It may have been filled, expired, or removed. See what’s open now.");
    const everyDay = /throughout the day|every day|todo el día|Cada día/i;
    for (const v of [enPublic["pub.guest.emptyBody"], enPublic["pub.job.unavailableBody"], esPublic["pub.guest.emptyBody"], esPublic["pub.job.unavailableBody"]]) {
      expect(v).not.toMatch(everyDay);
      plain(v);
    }
    expect(SHELL_EMPTY_HTML).toContain(">Jobs show up here as soon as neighbors post them.</p>");
    expect(SHELL_EMPTY_HTML).not.toMatch(/throughout the day/);
    for (const f of ["src/pages/jobs/AppliedJobsTab.tsx", "src/pages/jobs/JobDetail.tsx", "src/pages/home/DashboardGuest.tsx"]) {
      expect(code(f)).not.toMatch(/New jobs (are posted across Louisiana every day|post throughout the day)/);
    }
  });

  it("FTU-0925 V-637 V-638: Safety opens with what it is for, says Stripe holds the money, and where to report on a job", () => {
    const { container } = render(<MemoryRouter><Safety /></MemoryRouter>);
    expect(container.querySelector("[data-safety-intro]")?.textContent).toBe("How we help keep you safe when you hire someone or buy and sell locally.");
    const items = [...container.querySelectorAll("[data-safety-body] li")].map((li) => li.textContent ?? "");
    expect(items).toContain("When you pay, Stripe, our payment company, holds your money until you approve the work. Then it goes to your Helpr.");
    expect(items.join(" ")).not.toMatch(/from any job|held safely/);
    const report = container.querySelector("[data-safety-report]")!;
    expect(report.textContent).toMatch(/^Something wrong on a job\? While it’s going on, tap Report a problem\. Once it’s marked done, tap Something’s not right before you approve\./);
    expect(report.querySelector("a")?.getAttribute("href")).toBe("/help#faq-trust-safety");
    const meta = PUBLIC_PAGE_META["/safety"];
    expect(`${meta.description} ${meta.ogDescription}`).not.toMatch(/from any job/);
    expect(meta.description).toMatch(/Stripe holds your money/);
    expect(readFileSync("public/llms.txt", "utf8")).not.toMatch(/reported from any job/);
    for (const k of ["safety.intro", "safety.moneyHeld", "safety.report", "safety.reportHelpLink"] as const) {
      expect(esPublic[k]).toBeTruthy();
      plain(enPublic[k]);
      plain(esPublic[k]);
    }
    expect(esPublic["safety.moneyHeld"]).toMatch(/Stripe/);
  });

  it("FTU-1309 (server part): the giver's free notices say asked and taking, never request or claimed, in English and Spanish", () => {
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261209235500_q4_52_free_notices_say_ask.sql", "utf8"));
    const fn = (name: string) => {
      const at = sql.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
      expect(at, name).toBeGreaterThan(-1);
      const next = sql.indexOf("CREATE OR REPLACE FUNCTION", at + 1);
      return sql.slice(at, next < 0 ? undefined : next);
    };
    const ask = fn("declutter_request_free");
    expect(ask).toContain("'declutter_offers', 'A neighbor asked for your free item',");
    expect(ask).not.toContain("New request for your free item");
    const take = fn("declutter_take_item");
    expect(take).toContain("'new_offers', 'A neighbor is taking your free item',");
    expect(take).toContain(`format('%s is taking "%s". They have 48 hours to choose a pickup.', v_buyer, v_title)`);
    expect(take).not.toMatch(/Someone claimed your free item|claimed "%s"|was claimed\. The buyer/);
    // The new title is filed with the old one (kept for rows already sent).
    const kinds = fn("declutter_notice_type");
    expect(kinds).toContain("'Someone claimed your free item', 'Sold: waiting for the buyer to pay',");
    expect(kinds).toContain("'A neighbor is taking your free item',");
    expect(noticeInSpanish("A neighbor asked for your free item")).toBe("Un vecino pidió su artículo gratis");
    expect(noticeInSpanish("A neighbor is taking your free item")).toBe("Un vecino se lleva su artículo gratis");
    expect(noticeInSpanish('Cal C. is taking "Stroller". They have 48 hours to choose a pickup.')).toBe('Cal C. se lleva "Stroller". Tiene 48 horas para elegir cómo recogerlo.');
    for (const t of ["A neighbor asked for your free item", "A neighbor is taking your free item"]) expect(t.length).toBeLessThanOrEqual(40);
  });

  it("V-637: Safety tips sit in three groups a first-timer can scan, with Contact support under If something goes wrong", () => {
    const { container } = render(<MemoryRouter><Safety /></MemoryRouter>);
    const groups = [...container.querySelectorAll("[data-safety-tips] section")];
    expect(groups.map((g) => g.querySelector("h2")?.textContent)).toEqual(["Before you meet", "Meeting in person", "If something goes wrong"]);
    const text = (i: number) => groups[i].textContent ?? "";
    expect(text(0)).toMatch(/reviews/);
    expect(text(0)).toMatch(/Venmo, Cash App, Zelle/);
    expect(text(1)).toMatch(/SOS button/);
    expect(text(1)).toMatch(/Meet at a safe spot/);
    expect(text(2)).toMatch(/Block user/);
    expect(groups[2].querySelector('a[href="tel:911"]')).not.toBeNull();
    expect(groups[2].querySelector('a[href="/support?topic=report_someone"]')?.textContent).toBe("Contact support");
    for (const k of ["safety.groupBefore", "safety.groupMeeting", "safety.groupWrong"] as const) {
      expect(esPublic[k]).toBeTruthy();
      plain(enPublic[k]);
      plain(esPublic[k]);
      // Sentence case, no Title Case.
      expect(enPublic[k].slice(1)).toBe(enPublic[k].slice(1).toLowerCase());
    }
  });
});
