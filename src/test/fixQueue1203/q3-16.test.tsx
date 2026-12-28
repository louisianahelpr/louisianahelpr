/**
 * Fix queue 1203, packet Q3-16: Messages and notifications (first-time user audit 12-03 and visual audit 12-03).
 *
 * FTU-0450 (+ FTU-1133, FTU-1706): the empty inbox says how a chat really starts (already fixed by JOB-546; confirmed).
 * FTU-0472: the empty Declutter chip says order chats start once paid, questions are on the item and offers in
 *   Selling; a seller with a live listing gets "Go to Selling".
 * FTU-1705: the Inbox icon opens Notifications when only notifications are unread, and its name says so.
 * FTU-0486: a day's "New job posted" notices fold into one "{n} new jobs posted" row that goes to Browse (the trigger
 *   and the 14-day sweep are proved in src/test/pglite/jobMatchReadWhenJobCloses.pglite.mjs and q3-16.edge.test.ts).
 * FTU-0490: the push card says "Not set up" while no device is registered, "Turn on alerts ...", and shows the
 *   blocked words at once when the phone or browser already says no.
 * FTU-0491: one intro line says where notices go before the switches.
 * FTU-0493: the empty Notifications list names what lands there, says chats are in Messages, and has a settings
 *   button; "Show all" is a real control.
 * FTU-0504: the load-failed line says "You're offline" when the device is offline; the list states are in Spanish.
 * FTU-0489 / V-363: every main settings row has a one-line description; strikes and Declutter are explained.
 * V-362: the Declutter group names the Inbox, as Shops and Quiet hours do.
 * FTU-0567: the hired Helpr's notice is "You're booked" (SQL proof src/test/pglite/helprBookedNoticeTitle.pglite.mjs),
 *   in Spanish "Ya tiene el trabajo".
 *
 * Red before: on 99b5bb131a (origin/train/ftux-1203) every test below fails but the FTU-0450 confirmation.
 *
 * @mutate src/components/inbox/inboxTab.ts |   if (unreadMessages === 0 && unreadNotifications > 0) return "notifications"; |
 * @mutate src/components/notificationPanel/notificationPanelHelpers.tsx |   const foldPosted = posted.length > 1; |   const foldPosted = false;
 * @mutate src/components/notificationPreferences/PushDeviceHint.tsx |     void readPushPermission().then((p) => { if (live && p === "denied") setState((s) => (s === "idle" ? "blocked" : s)); }); |     void readPushPermission();
 * @mutate src/components/notificationPanel/NotificationListStates.tsx |         {isOnline() ? t("notif.loadFailedOurSide") : t("notif.loadFailedOffline")} |         {t("notif.loadFailedOurSide")}
 * @mutate src/pages/messages/useMessageSections.tsx |     else if (section === "declutter" && hasLiveListing) { |     else if (false) {
 * @mutate src/components/notificationPanel/notificationPanelHelpers.tsx | n.type === "job_match" && n.title === JOB_POSTED_BROADCAST_TITLE && | n.type === "job_match" &&
 * @mutate src/lib/i18n/enNotifPrefs.ts | "Warnings about payments and payouts, account holds, application results and replies from our support team." | "Disputes, account holds, expired jobs and last-chance review reminders."
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

let PERMISSION: "granted" | "denied" | "prompt" | "unsupported" = "prompt";
vi.mock("@/lib/pushPermissionNudge", () => ({ readPushPermission: async () => PERMISSION }));
vi.mock("@/lib/nativePush", () => ({ useRequestPushPermissionOutcome: () => async () => "dismissed" }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));

import { setLang, ensureLangLoaded, __resetLangForTests, t } from "@/lib/i18n/language";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { mainInboxEmptyBody, SECTION_INBOX_EMPTY } from "@/components/messages/messageSections";
import { inboxIconTab } from "@/components/inbox/inboxTab";
import { foldByJob, isJobPostedBroadcast, JOBS_POSTED_HREF } from "@/components/notificationPanel/notificationPanelHelpers";
import { JobFoldToggle } from "@/components/notificationPanel/JobFoldToggle";
import { NotificationListEmpty, NotificationLoadFailed } from "@/components/notificationPanel/NotificationListStates";
import { PushDeviceHint } from "@/components/notificationPreferences/PushDeviceHint";
import { NotificationSummary, summaryOffCount } from "@/components/notificationPreferences/NotificationSummary";
import { ALL_PRESENT } from "@/components/notificationPreferences/deployLagColumns";
import { defaultPrefs, rows } from "@/components/notificationPreferences/constants";
import type { Notification } from "@/components/notificationPanel/types";
import type { Prefs } from "@/components/notificationPreferences/types";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

let seq = 0;
const note = (over: Partial<Notification> = {}): Notification => ({
  id: `n${++seq}`, user_id: "u1", title: "New job posted", message: '"Help move" was just posted in New Orleans.',
  type: "job_match", read: false, link: "/jobs?job=j", job_id: `job-${seq}`, created_at: new Date().toISOString(), ...over,
});

beforeEach(() => {
  PERMISSION = "prompt";
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q3-16 Messages", () => {
  it("FTU-0450 FTU-1133 FTU-1706: the empty inbox says the poster writes first and posters send offers (confirmed, JOB-546)", () => {
    expect(mainInboxEmptyBody(false)).toMatch(/Post a job and message the Helprs who apply/);
    expect(mainInboxEmptyBody(false)).not.toMatch(/accept a Helpr's offer/);
  });

  it("FTU-0472: the empty Declutter chip says where questions and offers live, in both languages; sellers go to Selling", () => {
    const body = "Order chats start once an item is paid for. Questions about your items are answered on the item page, and offers are in Selling.";
    expect(enMessages["msg.empty.declutter.body"]).toBe(body);
    expect(SECTION_INBOX_EMPTY.declutter.body).toBe(body);
    expect(esMessages["msg.empty.declutter.body"]).toMatch(/Vendiendo/);
    expect(enMessages["msg.empty.declutter.goSelling"]).toBe("Go to Selling");
    expect(esMessages["msg.empty.declutter.goSelling"]).toBe("Ir a Vendiendo");
    const hook = src("src/pages/messages/useMessageSections.tsx");
    expect(hook).toMatch(/else if \(section === "declutter" && hasLiveListing\) \{\s*empty\.action = \{ label: t\("msg\.empty\.declutter\.goSelling"\), to: "\/declutter\?tab=selling" \};/);
    expect(hook).toMatch(/const hasLiveListing = \(myListings\.data \?\? \[\]\)\.some\(\(i\) => i\.status === "live"\);/);
    // The listings read comes in the Declutter reads' own chunk, never on the inbox's first paint.
    expect(hook).toMatch(/loadModule\(\(\) => import\("@\/lib\/declutter\/myReads"\)\)/);
  });

  it("FTU-1705: the Inbox icon opens the side that has unread, and names it", () => {
    expect(inboxIconTab("messages", 0, 5)).toBe("notifications");
    expect(inboxIconTab("notifications", 2, 0)).toBe("messages");
    expect(inboxIconTab("notifications", 2, 3)).toBe("notifications");
    expect(inboxIconTab("messages", 0, 0)).toBe("messages");
    expect(enCore["inbox.unreadNotifs"]).toBe("{name}, {n} unread notifications");
    expect((es as Record<string, string>)["inbox.unreadNotifs"]).toBe("{name}, {n} notificaciones sin leer");
    const button = src("src/components/inbox/InboxButton.tsx");
    expect(button).toContain("inboxPath(inboxIconTab(lastInboxTab(), messages, notifications))");
    expect(button).toContain('t(messages === 0 ? "inbox.unreadNotifs" : "inbox.unread"');
  });
});

describe("Q3-16 Notifications list", () => {
  it("FTU-0486: two or more new-job notices in a day fold into one row that goes to Browse; the rest stay their own rows", () => {
    const a = note(), b = note(), c = note({ read: true });
    const mine = note({ type: "application", title: "New application", job_id: a.job_id });
    const out = foldByJob([a, mine, b, c], "today");
    expect(out.length).toBe(2);
    const lead = out[0];
    expect(lead.jobsPosted).toBe(true);
    expect(lead.n.id).toBe("jobs-posted:today");
    expect(lead.n.title).toBe("3 new jobs posted");
    expect(lead.n.message).toBe("Tap to browse jobs near you.");
    expect(lead.n.link).toBe(JOBS_POSTED_HREF);
    expect(JOBS_POSTED_HREF).toBe("/jobs?tab=browse");
    expect(lead.n.read).toBe(false);
    expect(lead.more.map((m) => m.id)).toEqual([a.id, b.id, c.id]);
    // The member's own notice is never folded under strangers' jobs.
    expect(out[1].n).toBe(mine);
    // One new job alone stays an ordinary row.
    const single = foldByJob([note()], "today");
    expect(single[0].jobsPosted).toBeUndefined();
    expect(single[0].n.title).toBe("New job posted");
  });

  it("FTU-0486 review: only the statewide New job posted broadcast folds; a delivery offer, saved-search alert and parish digest stay their own rows", () => {
    const a = note({ link: "/home?job=job-a" }), b = note({ link: "/home?job=job-b" });
    const offer = note({ title: "New delivery near you", message: "A Declutter delivery near you is open.", link: "/declutter?view=deliver", job_id: null });
    // As the server leaves it: deliver_saved_search_alert inserts no job_id, and trg_notifications_fill_job_id
    // (20260901035600) fills it from the '/home?job=<id>' link, so the saved-search alert carries a job_id.
    const saved = note({ title: "New job matches your saved search", link: "/home?job=job-x", job_id: "job-x" });
    const digest = note({ title: "New jobs in Lafayette Parish", link: "/jobs?tab=browse", job_id: null });
    const out = foldByJob([a, offer, b, saved, digest], "today");
    expect(out.length).toBe(4);
    expect(out[0].jobsPosted).toBe(true);
    expect(out[0].n.title).toBe("2 new jobs posted");
    expect(out[0].more.map((m) => m.id)).toEqual([a.id, b.id]);
    // The offer is its own row, with its own link to the delivery, not hidden behind Show all.
    expect(out[1].n).toBe(offer);
    expect(out[1].n.link).toBe("/declutter?view=deliver");
    expect(out[1].jobsPosted).toBeUndefined();
    expect(out[2].n).toBe(saved);
    expect(out[3].n).toBe(digest);
    // A delivery offer that ever carried a job id still never folds.
    expect(isJobPostedBroadcast({ type: "job_match", job_id: "j", link: "/declutter?view=deliver", title: "New job posted" })).toBe(false);
    expect(isJobPostedBroadcast({ type: "job_match", job_id: "j", link: "/home?job=j", title: "New job posted" })).toBe(true);
    expect(isJobPostedBroadcast(saved)).toBe(false);
    // Two saved-search alerts in a day never fold, and never pull a lone broadcast into a fold either.
    const saved2 = note({ title: "New job matches your saved search", link: "/home?job=job-y", job_id: "job-y" });
    const twoSaved = foldByJob([saved, note({ link: "/home?job=j9" }), saved2], "today");
    expect(twoSaved.map((r) => r.jobsPosted)).toEqual([undefined, undefined, undefined]);
    expect(twoSaved[0].n).toBe(saved);
    expect(twoSaved[2].n).toBe(saved2);
    // One broadcast plus one offer: nothing folds, both stay actionable rows.
    const pair = foldByJob([note({ link: "/home?job=j1" }), offer], "today");
    expect(pair.map((r) => r.jobsPosted)).toEqual([undefined, undefined]);
    expect(pair[1].n).toBe(offer);
  });

  it("FTU-0486: the folded row opens with Show all {n}, in both languages", async () => {
    render(<JobFoldToggle more={[note(), note()]} jobsPosted open={false} onToggle={() => {}} />);
    expect(screen.getByText("Show all 2")).toBeTruthy();
    expect(placeholders(esNotifications["notif.jobsPosted"])).toEqual(["n"]);
    setLang("es");
    await ensureLangLoaded();
    expect(t("notif.jobsPosted", { n: 4 })).toBe("4 trabajos nuevos publicados");
    const view = src("src/components/NotificationPanelView.tsx");
    expect(view).toContain("foldByJob(group.items, group.key)");
    expect(view).toContain("more.forEach((m) => { if (!m.read) void markAsRead(m.id); }); setOpen(false); navigate(JOBS_POSTED_HREF);");
  });

  it("FTU-0493: the empty list names what lands here, says chats are in Messages, and leads to settings", () => {
    const onOpenSettings = vi.fn();
    render(<NotificationListEmpty unreadOnly={false} onShowAll={() => {}} onOpenSettings={onOpenSettings} />);
    expect(screen.getByText("Nothing here yet.")).toBeTruthy();
    expect(screen.getByText("Offers, sales, job updates and payouts show up here. Chats are in Messages.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Notification settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("FTU-0493: under Unread with nothing unread, Show all is a real button", () => {
    const onShowAll = vi.fn();
    render(<NotificationListEmpty unreadOnly onShowAll={onShowAll} onOpenSettings={() => {}} />);
    expect(screen.getByText("Nothing unread.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(onShowAll).toHaveBeenCalledTimes(1);
  });

  it("FTU-0504: offline is the member's connection, not our side; the card reads in Spanish", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<NotificationLoadFailed onRetry={() => {}} />);
    expect(screen.getByText("You're offline. Check your connection and try again.")).toBeTruthy();
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    online.mockReturnValue(true);
    render(<NotificationLoadFailed onRetry={() => {}} />);
    expect(screen.getAllByText("No se pudieron cargar las notificaciones.").length).toBeGreaterThan(0);
    expect(screen.getByText("Algo falló de nuestro lado. Intente de nuevo.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeTruthy();
    online.mockRestore();
    // No more hardcoded English in the panel's states.
    const view = src("src/components/NotificationPanelView.tsx");
    for (const s of ["Our end had a hiccup", "Loading notifications…", ">\n                Try again"]) expect(view).not.toContain(s);
  });

  it("FTU-0493 FTU-0504 FTU-0486: every new list word has a Spanish twin with the same blanks", () => {
    const keys = ["notif.nothingNew", "notif.landHere", "notif.switchToAll", "notif.loadFailed", "notif.loadFailedOffline", "notif.loadFailedOurSide", "notif.tryAgain", "notif.loading", "notif.jobsPosted", "notif.jobsPostedBody", "notif.fold.showAllJobs"] as const;
    for (const k of keys) {
      expect(esNotifications[k], k).toBeTruthy();
      expect(esNotifications[k], `${k} still English`).not.toBe(enNotifications[k]);
      expect(placeholders(esNotifications[k]), k).toEqual(placeholders(enNotifications[k]));
      expect(enNotifications[k], k).not.toMatch(/—/);
    }
  });
});

describe("Q3-16 Notification settings", () => {
  it("FTU-0490: no device yet reads Not set up, and the button says what it does", async () => {
    render(<PushDeviceHint />);
    expect(screen.getByText("Not set up")).toBeTruthy();
    expect(screen.queryByText("Off")).toBeNull();
    expect(screen.getByRole("button", { name: "Turn on alerts in this browser" })).toBeTruthy();
    expect(enNotifPrefs["np.push.cta"]).toBe("Turn on alerts for this phone");
    expect(esNotifPrefs["np.push.notSetUp"]).toBe("Sin configurar");
  });

  it("FTU-0490: already blocked in the browser shows where to change it at once, with no button", async () => {
    PERMISSION = "denied";
    render(<PushDeviceHint />);
    // Wait for the blocked answer itself (a first paint has none), and with it on screen, no button.
    await waitFor(() => {
      expect(screen.getByTestId("push-device-hint-result").textContent).toBe(enNotifPrefs["np.push.blockedBrowser"]);
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  it("FTU-0491: one line says where notices go before the switches", () => {
    expect(enNotifPrefs["np.intro"]).toBe("Everything always shows in your Inbox. Choose what also reaches you as a push alert or an email. Text alerts are a separate opt-in below.");
    expect(esNotifPrefs["np.intro"]).toMatch(/Buzón/);
    const panels = src("src/pages/profile/ProfileTabPanels.tsx");
    expect(panels).toMatch(/<p data-testid="notif-prefs-intro" className="mb-2 text-ds-13 text-muted-foreground">\{wordInLang\("np\.intro", "Everything always shows in your Inbox\./);
  });

  it("V-358: one line under the title says all set, or how many the member turned off, and to turn alerts on below", () => {
    // A new account (every default) is all set; Helpr on the way by email starts off for everyone and is not counted.
    expect(summaryOffCount(ALL_PRESENT, (k) => defaultPrefs[k] === true)).toBe(0);
    // SET-10: a main switch that is off is said in words, not counted.
    const off: Prefs = { ...defaultPrefs, reviews: false, email_reviews: false, push_enabled: false };
    expect(summaryOffCount(ALL_PRESENT, (k) => off[k] === true)).toBe(2);
    // No push device: the push card below needs the member, so the line never says nothing below needs changing.
    render(<NotificationSummary off={0} pushOn emailOn noPushDevice />);
    expect(screen.getByTestId("notif-summary").textContent).toBe("Your alerts are on the usual settings. Turn on alerts below so you don't miss a job.");
    cleanup();
    render(<NotificationSummary off={0} pushOn emailOn noPushDevice={false} />);
    expect(screen.getByTestId("notif-summary").textContent).toBe("You're all set. Nothing below needs changing.");
    cleanup();
    render(<NotificationSummary off={3} pushOn emailOn noPushDevice={false} />);
    expect(screen.getByTestId("notif-summary").textContent).toBe("You turned off 3 alerts below.");
    expect(enNotifPrefs["np.summary.turnOnPush"]).toBe("Turn on alerts below so you don't miss a job.");
    expect(esNotifPrefs["np.summary.turnOnPush"]).toBe("Active las alertas abajo para no perderse ningún trabajo.");
    expect(esNotifPrefs["np.summary.allOnButPush"]).toBeTruthy();
    for (const v of [enNotifPrefs, esNotifPrefs].flatMap((m) => Object.entries(m)).filter(([k]) => k.startsWith("np.summary.")).map(([, v]) => v)) {
      expect(v).not.toMatch(/above|arriba/);
    }
    expect(src("src/components/NotificationPreferences.tsx")).toContain("<NotificationSummary off={summaryOffCount(columns, shownOn)} pushOn={prefs.push_enabled} emailOn={emailMasterEnabled} noPushDevice={pushTokenCount === 0} />");
    // The summary line comes before the push card on the page.
    const page = src("src/components/NotificationPreferences.tsx");
    expect(page.indexOf("<NotificationSummary")).toBeLessThan(page.indexOf("<PushDeviceHint"));
  });

  it("V-358 review: Declutter, Shops, Job reminders and quote reminders switches count too", () => {
    expect(summaryOffCount(ALL_PRESENT, (k) => defaultPrefs[k] === true)).toBe(0);
    const off: Prefs = { ...defaultPrefs, declutter_offers: false, email_shops_orders: false, remind_two_hours: false, email_quote_reminders: false };
    expect(summaryOffCount(ALL_PRESENT, (k) => off[k] === true)).toBe(4);
    // A group whose columns are not deployed yet is not shown, so its switches are not counted.
    const noDeclutter = { ...ALL_PRESENT, declutter_offers: false };
    expect(summaryOffCount(noDeclutter, (k) => off[k] === true)).toBe(3);
  });

  it("FTU-0489 V-363: every main row says what it sends, in both languages; strikes and Declutter are explained", () => {
    for (const r of rows) {
      expect(r.description ?? "", r.key).toMatch(/^[A-Z].{15,}\.$/);
      expect((enNotifPrefs as Record<string, string>)[`np.d.${r.key}`] ?? r.description, r.key).toBe(r.description);
      expect((esNotifPrefs as Record<string, string>)[`np.d.${r.key}`], `${r.key} has no Spanish`).toBeTruthy();
    }
    expect(rows.find((r) => r.key === "giveaway_reminders")?.description).toBe(enNotifPrefs["np.d.giveaway_reminders"]);
    expect(enNotifPrefs["np.d.shops_updates"]).toMatch(/strikes \(warnings for breaking the rules\)/);
    expect(enNotifPrefs["np.d.declutter_refunds"]).toMatch(/strikes \(warnings for breaking the rules\)/);
    expect(enNotifPrefs["np.dc.body"]).toMatch(/^Buy and sell used things with neighbors\./);
  });

  it("FTU-0489 review: Account and safety alerts names what that switch really sends, in both languages", () => {
    // FTU-0488 (Q4-48): info/success notices (support replies) moved here, so the line names them.
    const en = "Warnings about payments and payouts, account holds, application results and replies from our support team.";
    expect(rows.find((r) => r.key === "system_alerts")?.description).toBe(en);
    expect(enNotifPrefs["np.d.system_alerts"]).toBe(en);
    expect(esNotifPrefs["np.d.system_alerts"]).toBe("Avisos sobre pagos y depósitos, suspensiones de cuenta, resultados de solicitudes y respuestas de nuestro equipo de ayuda.");
    // Expired jobs go to Job updates and the last review reminder to Reviews (_shared/notificationTypes.ts), not here.
    const routes = src("supabase/functions/_shared/notificationTypes.ts");
    expect(routes).toMatch(/expired:\s*\{ prefCol: 'email_job_updates'/);
    expect(routes).toMatch(/review:\s*\{ prefCol: 'email_reviews'/);
    for (const w of [enNotifPrefs["np.d.system_alerts"], esNotifPrefs["np.d.system_alerts"]]) {
      expect(w).not.toMatch(/expired|review|vencid|reseña/i);
      // The ID check is switched off (identity_check): a settings line never promises its results (identityCheckOffEntryPoints).
      expect(w).not.toMatch(/\bID check|identidad/i);
    }
  });

  it("V-362: the Declutter group names the Inbox, like Shops and Quiet hours", () => {
    expect(enNotifPrefs["np.dc.body"]).toMatch(/Everything still lands in your Inbox\.$/);
    expect(enNotifPrefs["np.shops.body"]).toMatch(/Everything still lands in your Inbox\.$/);
    expect(esNotifPrefs["np.dc.body"]).toMatch(/Buzón/);
    for (const v of Object.values(enNotifPrefs)) expect(v).not.toMatch(/bell icon|in your notifications/);
  });
});

describe("Q3-16 notices in Spanish", () => {
  it("FTU-0567: You're booked, never 'Trabajo pagado'", () => {
    expect(noticeInSpanish("You're booked")).toBe("Ya tiene el trabajo");
    expect(noticeInSpanish("Job funded")).toBe("Ya tiene el trabajo");
    expect(noticeInSpanish('You\'re booked for "Mow". Louisiana Helpr holds the pay safely and releases it to you after the job is done. Next: confirm you\'ll be there by Sat, Nov 16 at 7:00 AM.'))
      .toBe('Ya tiene el trabajo "Mow". Louisiana Helpr guarda el pago de forma segura y se lo entrega cuando termine el trabajo. Siguiente: confirme que va a ir antes del sáb 16 nov a las 7:00 AM.');
  });

  it("FTU-0502 (part): the giveaway reminder bodies and two titles read in Spanish", () => {
    expect(noticeInSpanish("Application withdrawn")).toBe("Postulación retirada");
    expect(noticeInSpanish("Two jobs booked at the same time")).toBe("Dos trabajos a la misma hora");
    expect(noticeInSpanish("Last chance! Only a few days of giveaways left 🎄")).toBe("¡Última oportunidad! Quedan solo unos días de sorteos 🎄");
    expect(noticeInSpanish("It's not too late! Enter today's 25 Days of Louisiana Giveaways for a chance to win.")).toMatch(/^¡Todavía está a tiempo!/);
  });
});

describe("Q3-16 FTU-0502: the bell and the settings screen read in Spanish", () => {
  const NEW_NOTIF = ["notif.refreshFailed", "notif.pushOffDevice", "notif.pushOffBrowser", "notif.markAllFailed", "notif.bellWithMessages", "notif.bellUnread"] as const;
  const NEW_NP = Object.keys(enNotifPrefs).filter((k) => /^np\.(tr\.|saveFailed|quietSaveFailed|master|row(Push|Email)Aria|quiet(Start|End)Aria|saving$|loadFailed|admin\.)/.test(k)) as (keyof typeof enNotifPrefs)[];

  it("FTU-0502 FTU-0504: every new toast, switch name and test result has a Spanish twin with the same blanks, and no dashes", () => {
    expect(NEW_NP.length).toBeGreaterThan(30);
    for (const k of NEW_NOTIF) {
      expect(esNotifications[k], `${k} still English`).not.toBe(enNotifications[k]);
      expect(placeholders(esNotifications[k]), k).toEqual(placeholders(enNotifications[k]));
      expect(enNotifications[k], k).not.toMatch(/—/);
    }
    for (const k of NEW_NP) {
      expect(esNotifPrefs[k], k).toBeTruthy();
      expect(esNotifPrefs[k], `${k} still English`).not.toBe(enNotifPrefs[k]);
      expect(placeholders(esNotifPrefs[k]), k).toEqual(placeholders(enNotifPrefs[k]));
      expect(enNotifPrefs[k], k).not.toMatch(/—/);
    }
  });

  it("FTU-0502: no hardcoded English left in the toasts, names and labels the audit listed", () => {
    const gone: [string, string[]][] = [
      ["src/components/NotificationPanel.tsx", ["Couldn't load notifications — try again?", "\"Notifications are off.", "Couldn't mark all as read"]],
      ["src/components/notificationPanel/NotificationTrigger.tsx", ["\"Notifications and messages\"", "unread`"]],
      ["src/components/notificationPanel/quickActions.ts", ["label: \"View\""]],
      ["src/components/NotificationPreferences.tsx", ["couldn't save that preference", "couldn't save quiet hours", "ariaLabel=\"Push notifications master toggle\"", "ariaLabel=\"Email notifications master toggle\""]],
      ["src/components/notificationPreferences/CategoryRow.tsx", ["${item.label} push`", "${item.label} email`"]],
      ["src/components/notificationPreferences/QuietHoursCard.tsx", ["ariaLabel=\"Quiet hours", "title=\"Push-only"]],
      ["src/components/notificationPreferences/SwitchSlot.tsx", ["aria-label=\"Saving\""]],
      ["src/components/notificationPreferences/NotificationPrefsLoadFailed.tsx", ["title=\"We couldn't load"]],
      ["src/components/notificationPreferences/AdminActivityNotificationGroup.tsx", ["Member activity always lands"]],
      ["src/components/notificationPreferences/useSendTestPush.ts", ["Test didn't reach you", "`Sent to ", "\"Test failed", "\"your Inbox\"", "device${"]],
      ["src/components/notificationPreferences/testNotificationCopy.ts", ["\"the Email switch", "bounce list\"", "\"the email was skipped\"", " and ${"]],
    ];
    for (const [file, words] of gone) {
      const code = src(file);
      for (const w of words) expect(code, `${file}: ${w}`).not.toContain(w);
    }
  });

  it("FTU-0502: in Spanish the bell's name, the View pill and the test result read in Spanish", async () => {
    const { NotificationTrigger } = await import("@/components/notificationPanel/NotificationTrigger");
    const { quickActionFor } = await import("@/components/notificationPanel/quickActions");
    const { emailSkipCopy, joinList } = await import("@/components/notificationPreferences/testNotificationCopy");
    setLang("es");
    await ensureLangLoaded();
    render(<NotificationTrigger unreadCount={3} withMessages />);
    expect(screen.getByRole("button", { name: "Notificaciones y mensajes, 3 sin leer" })).toBeTruthy();
    const row = note({ type: "expired", title: "Job expired", message: "x", link: "/jobs?job=j" });
    expect(quickActionFor(row, () => "/jobs?job=j", "Publicar de nuevo", "Ver postulantes", t("notif.view"))?.label).toBe(esNotifications["notif.view"]);
    expect(joinList(["su Buzón", "correo"])).toBe("su Buzón y correo");
    expect(emailSkipCopy({ status: "skipped", reason: "email_disabled", pref_column: "email_enabled" })).toBe(esNotifPrefs["np.tr.masterOff"]);
    expect(emailSkipCopy({ status: "skipped", reason: "suppressed" })).toBe("su correo está en nuestra lista de rebotes");
    expect(emailSkipCopy({ status: "skipped", reason: "email_disabled", pref_column: "email_messages" })).toBe(`el interruptor de Correo de ${esNotifPrefs["np.l.messages"]} está apagado`);
  });

  it("FTU-0502: the settings load-failed card and the admin group read in Spanish", async () => {
    const { NotificationPrefsLoadFailed } = await import("@/components/notificationPreferences/NotificationPrefsLoadFailed");
    setLang("es");
    await ensureLangLoaded();
    render(<NotificationPrefsLoadFailed onRetry={() => {}} />);
    expect(screen.getAllByText(esNotifPrefs["np.loadFailedTitle"]).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeTruthy();
  });

  it("FTU-0502: in English the words are unchanged where e2e and the press harness read them", () => {
    expect(enNotifPrefs["np.masterPushAria"]).toBe("Push notifications master toggle");
    expect(enNotifications["notif.bellWithMessages"]).toBe("Notifications and messages");
    expect(t("notif.bellUnread", { name: "Notifications", n: "3" })).toBe("Notifications, 3 unread");
  });
});
