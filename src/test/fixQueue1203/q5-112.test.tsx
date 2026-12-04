/**
 * Fix queue 1203, packets Q5-112 (You, profiles, settings) and Q5-109 (Shops notices and account). One test per finding,
 * named by its id; copy-only and style-only findings share a test named with all their ids. The SQL halves
 * (FTU-1662 / FTU-0660 notice text, SHO-501, SHO-491's pref-map row) are proved in PGlite by
 * src/test/pglite/q5112CredentialNoticeAndTestCounterpart.pglite.mjs; the test below only checks that proof and its
 * migration are wired.
 *
 * Red before: each test was run against origin/train/ftux-1203 with this branch's source changes reverted.
 *
 * @mutate src/components/profile/ReferralExtras.tsx |       {earnedFromReferrals > 0 && ( |       {true && (
 * @mutate src/components/notificationPanel/NotificationLeading.tsx |   const money = moneyKind \|\| isShopsMoneyNotice(n); |   const money = moneyKind;
 * @mutate supabase/functions/_shared/email-templates/notificationAction.ts |   "New order": "Answer the order", |
 * @mutate src/components/profile/DeleteAccountReauth.tsx |           {hasPasswordSignIn(user) && ( |           {true && (
 * @mutate api/og-profile.ts | fontWeight: 600, whiteSpace: "nowrap" }, "Louisiana Helpr") | fontWeight: 600 }, "Louisiana Helpr")
 */
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { ReferralExtras } from "@/components/profile/ReferralExtras";
import { NotificationLeading } from "@/components/notificationPanel/NotificationLeading";
import { ReverifyBanner } from "@/components/profile/credentialsTab/CredentialsNotices";
import { REVIEW_SLA } from "@/lib/reviewSla";
import { isShopsMoneyNotice, typeIcons } from "@/components/notificationPanel/notificationPanelHelpers";
import type { Notification } from "@/components/notificationPanel/types";
import { shopsRows } from "@/components/notificationPreferences/constants";
import { actionLabelInLanguage, notificationActionLabel } from "../../../supabase/functions/_shared/email-templates/notificationAction";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const root = join(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(join(root, p), "utf8"));
const raw = (p: string) => readFileSync(join(root, p), "utf8");

afterEach(cleanup);

const notice = (over: Partial<Notification>): Notification =>
  ({ id: "n1", user_id: "u1", title: "", message: "", type: "info", read: false, created_at: new Date().toISOString(), link: null, ...over }) as Notification;

describe("Q5-112 You, profiles, settings", () => {
  it("FTU-0217: the link card's brand name never wraps and the tagline has its own 24px line", () => {
    // Read, not imported: the renderer is server-only (satori, resvg) and outside the app's tsconfig.
    const src = code("api/og-profile.ts");
    const brand = src.slice(src.indexOf("const brand = el("), src.indexOf("return el(", src.indexOf("const brand = el(")));
    expect(brand).toContain('flexDirection: "column", flexShrink: 0, height: 92');
    expect(brand).toContain('el("div", { display: "flex", fontWeight: 600, whiteSpace: "nowrap" }, "Louisiana Helpr")');
    expect(brand).toMatch(/el\("div", \{ display: "flex", color: MUTED, marginTop: 6, fontSize: 24 \}, "Hire help, find work, or buy and sell\. One account, real neighbors\."\)/);
    expect(brand).not.toContain("marginLeft: 18");
  });

  it("V-388 FTU-1385: the steps card has a heading and sits under the code; Copy link copies the sign-up link, Copy code is a text link", () => {
    const src = code("src/components/ReferralSection.tsx");
    const how = src.indexOf('data-testid="referral-how-it-works"');
    expect(how).toBeGreaterThan(src.indexOf("data-referral-share-row"));
    expect(how).toBeLessThan(src.indexOf("grid grid-cols-3 gap-2"));
    expect(src).toContain('wordInLang("ref.howItWorks", "How it works")');
    expect(src).toMatch(/const copyLink = async[\s\S]{0,200}buildShareBody\(referralCode\)[\s\S]{0,80}copyToClipboard\(url\)/);
    expect(src).toContain('onClick={copyLink} data-testid="referral-copy-link"');
    expect(src).toContain('wordInLang("ref.copyLink", "Copy link")');
    expect(src).toMatch(/onClick=\{copyCode\}[^>]*data-testid="referral-copy-code"/);
  });

  it("V-389: the empty $0 progress bar is gone until some credit is earned", () => {
    const { rerender } = render(<ReferralExtras referralCount={0} earnedFromReferrals={0} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    rerender(<ReferralExtras referralCount={1} earnedFromReferrals={5} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("5");
  });

  it("V-390: a $0 amount reads in ink, not rust", () => {
    const { rerender } = render(<ReferralExtras referralCount={0} earnedFromReferrals={0} />);
    expect((screen.getByText("$0") as HTMLElement).style.color).toBe("hsl(var(--ink-deep))");
    rerender(<ReferralExtras referralCount={1} earnedFromReferrals={5} />);
    expect((screen.getByText("$5") as HTMLElement).style.color).toBe("hsl(var(--accent-ink))");
    const src = code("src/components/ReferralSection.tsx");
    expect(src).toContain("money: totalCredits > 0 }");
    expect(src).toContain("money: unredeemedCredits > 0 }");
  });

  it("FTU-0624: Color and text uses the Settings row type (15 / 13) and no tinted tile", () => {
    const src = code("src/components/profile/AccessibilityTab.tsx");
    expect(src).toContain('<p className="text-ds-15 font-semibold text-foreground leading-tight">{wordInLang("acct.bigger"');
    expect(src).toContain('<p className="text-ds-13 text-muted-foreground mt-0.5">{wordInLang("acct.biggerSub"');
    expect(src).toContain('<p className="text-ds-15 font-semibold text-foreground leading-tight">{t("acct.colorMode")}');
    expect(src).not.toContain("--stormy-sky");
    expect(src).not.toMatch(/text-ds-1[12]\b/);
  });

  it("FTU-0655: the off line says posters see Available now on your applications", () => {
    const src = code("src/components/profile/AvailabilityTab.tsx");
    expect(src).toContain('`${offSubtitle()} ${wordInLang("jh.a.whoSees", "Posters see “Available now” on your applications.")}`');
  });

  it("FTU-1402: no double error, an inline Try again when the switches' read fails, and a reserve while loading", () => {
    const tab = code("src/components/profile/AvailabilityTab.tsx");
    expect(tab).toMatch(/AvailabilityTab\.loadStatus[^\n]*\n\s*setStatusFailed\(true\);/);
    expect(tab).toMatch(/statusFailed && \([\s\S]{0,200}role="alert" data-testid="availability-status-failed"[\s\S]{0,600}setStatusTry\(\(n\) => n \+ 1\)/);
    expect(tab).toContain("}, [userId, statusTry]);");
    const grid = code("src/components/HelperAvailability.tsx");
    expect(grid).not.toContain("Couldn't load your availability");
    expect(grid).not.toContain("Loading availability...");
    expect(grid).toContain('data-testid="availability-loading" style={{ height: 636 }}');
  });

  it("V-343 V-344: each card previews its badge and says who sees it; the privacy line is up top at body size", () => {
    const card = code("src/components/profile/credentialsTab/CredentialCard.tsx");
    expect(card).toMatch(/state !== "verified" && \([\s\S]{0,200}<CredentialBadge credentials=\{kind === "license" \? \{ is_licensed: true, license_status: "verified" \} : \{ is_insured: true, insurance_status: "verified" \}\} \/>/);
    expect(card).toContain('wordInLang("cred.badgeBenefit", "People hiring see this badge on your profile.")');
    const tab = code("src/components/profile/CredentialsTab.tsx");
    const privacy = tab.indexOf('data-testid="credentials-privacy"');
    expect(privacy).toBeGreaterThan(tab.indexOf("<CredentialsSummaryCard"));
    expect(privacy).toBeLessThan(tab.indexOf("<CredentialCard"));
    expect(tab).toContain("Only the Louisiana Helpr team sees your documents. They're never shown on your profile.");
    expect(tab).not.toContain("Helpr admins");
  });

  it("FTU-0660 FTU-1405 FTU-1662: the back-in-review save confirmation shows; the banner and placeholder no longer blame clarity", () => {
    const tab = code("src/components/profile/CredentialsTab.tsx");
    expect(tab).not.toMatch(/toast\.success\(\s*anyVerified/);
    expect(tab).toContain('if (anyVerified) toast(wordInLang("cred.savedReview", "Saved. Your badge is back in review while we check the new name."));');
    const banner = code("src/components/profile/credentialsTab/CredentialsNotices.tsx");
    expect(banner).not.toContain("clearer copy");
    expect(banner).toContain('wordInLang("cred.rejectedBody", "Send a new copy that fixes the reason below.")');
    expect(code("src/components/admin/AdminCredentialQueue.tsx")).toContain('placeholder="e.g. The photo is blurry"');
    const mig = blankSqlComments(raw("supabase/migrations/20261204084644_credential_rejection_reason_and_test_counterpart_guard.sql"));
    expect(mig).not.toContain("Please re-upload a clearer document.");
    expect(mig).toContain("'. Open Licensed & Insured to send a new one.'");
    expect(raw("src/test/pglite/q5112CredentialNoticeAndTestCounterpart.pglite.mjs")).toContain("20261204084644_credential_rejection_reason_and_test_counterpart_guard.sql");
  });

  it("FTU-0660 review: the rejection banner says when we look again, what it costs, and only points below when there is a reason", () => {
    const { container, rerender } = render(<ReverifyBanner kind="license" hasReason />);
    expect(container.textContent).toContain("Send a new copy that fixes the reason below.");
    expect(container.textContent).toContain(`We usually review it in ${REVIEW_SLA}.`);
    expect(container.textContent).toContain("Until then, your verified badge isn't visible to people hiring.");
    rerender(<ReverifyBanner kind="license" hasReason={false} />);
    expect(container.textContent).not.toContain("reason below");
    expect(container.textContent).toContain("Send a new copy.");
    expect(container.textContent).toContain("isn't visible to people hiring");
    const tab = code("src/components/profile/CredentialsTab.tsx");
    expect(tab).toContain("<ReverifyBanner kind={reverifyKind} hasReason={reverifyHasReason} />");
    expect(tab).toMatch(/reverifyHasReason = \(licRejected && !!data\.license_rejection_reason\?\.trim\(\)\) \|\| \(insRejected && !!data\.insurance_rejection_reason\?\.trim\(\)\)/);
  });

  it("FTU-1385 review: the copy-link failure toast goes through the dictionary", () => {
    expect(code("src/components/ReferralSection.tsx")).toContain('toast.error(wordInLang("ref.copyLinkFailed", `Couldn\'t copy. Your link is ${url}`, { url }));');
    expect(esAccount["ref.copyLinkFailed"]).toBe("No se pudo copiar. Su enlace es {url}");
  });

  it("FTU-1427: the delete dialog names listings and the shop, reviews stay on that person's profile, no password link without a password", () => {
    expect(code("src/components/profile/DeleteAccountDialog.tsx")).toContain('t("deleteAccount.erasedListings")');
    expect(enScreens["deleteAccount.erasedListings"]).toBe("Your Declutter listings, Wanted posts and shop come down");
    expect(enScreens["deleteAccount.keptReviewsWritten"]).toBe("Reviews you wrote stay on that person's profile");
    expect(es["deleteAccount.keptReviewsWritten"]).not.toContain("Helpr");
    expect(es["deleteAccount.erasedListings"]).toBe("Sus anuncios de Declutter, sus publicaciones de Busco y su tienda se quitan");
    expect(code("src/components/profile/DeleteAccountReauth.tsx")).toMatch(/\{hasPasswordSignIn\(user\) && \(\s*<button[\s\S]{0,120}switchTo\("password"\)/);
  });

  it("FTU-0226: /u names its Work sections one way, each a plain panel below lg with a visible heading", () => {
    const page = code("src/pages/u/PublicProfilePage.tsx");
    expect(page).toContain('<HelperWorkPhotos urls={work} title="Work photos" sectionHeading />');
    expect(page).toMatch(/\$\{PHONE_PLAIN\}`\} aria-label="Work photos" data-testid="pp-work" data-pp-plain="">/);
    expect(page).toContain('<Section id="pp-helpr" title="Jobs done" icon={Star} headingOnPhone>');
    const jobs = code("src/components/profile/publicProfile/PublicJobPhotos.tsx");
    expect(jobs).toMatch(/max-lg:rounded-none max-lg:border-0 max-lg:p-0" aria-labelledby="pp-job-photos" data-testid="pp-job-photos" data-pp-plain="">/);
    expect(jobs).toContain("/> Photos from jobs");
    expect(jobs).not.toContain("From jobs\n");
  });
});

describe("Q5-109 Shops notices, settings and account", () => {
  it("SHO-495: Shops money notices wear the money tint again; a plain order update does not", () => {
    expect(isShopsMoneyNotice({ type: "shops_orders", title: "Payment sent" })).toBe(true);
    expect(isShopsMoneyNotice({ type: "shops_orders", title: "Your order is ready" })).toBe(false);
    expect(isShopsMoneyNotice({ type: "declutter_sales", title: "Payment sent" })).toBe(false);
    const { container, rerender } = render(<NotificationLeading n={notice({ type: "shops_orders", title: "Order refunded" })} face={undefined} />);
    expect(container.querySelector("[data-notif-tint]")?.getAttribute("data-notif-tint")).toBe("money");
    rerender(<NotificationLeading n={notice({ type: "shops_orders", title: "New order" })} face={undefined} />);
    expect(container.querySelector("[data-notif-tint]")?.getAttribute("data-notif-tint")).toBe("plain");
  });

  it("SHO-498: the Shops group header is in the reader's language, scrolls into view on show=shops, and My shop links to it", () => {
    const group = code("src/components/notificationPreferences/ShopsNotificationGroup.tsx");
    expect(group).toContain('{t("np.g.Shops")}');
    expect(group).toContain('{t("np.shops.body")}');
    expect(group).not.toMatch(/np\.sh\.(title|body)/);
    expect(group).toMatch(/get\("show"\) !== "shops"\) return;[\s\S]{0,200}el\.scrollIntoView/);
    expect(enNotifPrefs["np.shops.body"]).toBeTruthy();
    expect(esNotifPrefs["np.shops.body"]).toBeTruthy();
    expect(code("src/components/shops/ShopEditView.tsx")).toContain("{myId.data && <ShopNotificationsRow ");
    expect(code("src/components/shops/ShopNotificationsRow.tsx")).toContain('to="/profile?tab=notifications&show=shops"');
  });

  it("SHO-491 SHO-499: the Shop updates and Orders rows say what they carry and what is emailed; Shops you follow wears a heart", () => {
    const row = (k: string) => shopsRows.find((r) => r.key === k)!;
    expect(row("shops_updates").description).toBe("Item and permit checks, items taken down, and Shops strikes.");
    expect(row("shops_orders").description).toBe("New orders, accepted and ready orders, handovers, payments, refunds and custom orders. Emails: new orders, accepted, ready, refunds and payouts.");
    expect(enNotifPrefs["np.d.shops_updates"]).toBe(row("shops_updates").description);
    expect(enNotifPrefs["np.d.shops_orders"]).toBe(row("shops_orders").description);
    expect(esNotifPrefs["np.d.shops_orders"]).toContain("Correos:");
    expect(esNotifPrefs["np.d.shops_updates"]).not.toContain("configuración");
    const iconName = (node: unknown) => ((node as { type: { displayName?: string } }).type.displayName ?? "");
    expect(iconName(row("shops_following").icon)).toBe(iconName(typeIcons.shops_following));
    expect(iconName(row("shops_following").icon)).not.toBe(iconName(row("shops_orders").icon));
  });

  it("SHO-496: the New order email's button names the answer, in both languages", () => {
    expect(notificationActionLabel("/shops/dashboard", "New order")).toBe("Answer the order");
    expect(actionLabelInLanguage("Answer the order", "es")).toBe("Responder el pedido");
    expect(notificationActionLabel("/shops/dashboard", "Payment sent")).toBe("See your shop's orders");
  });

  it("SHO-501: member notices refuse any test-subject counterpart (migration wired; PGlite proves it)", () => {
    const mig = blankSqlComments(raw("supabase/migrations/20261204084644_credential_rejection_reason_and_test_counterpart_guard.sql"));
    expect(mig).toContain("IF p_other IS NOT NULL AND public.is_test_subject(p_other) AND NOT public.is_test_subject(p_user) THEN");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_notify_strict(uuid, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("SHO-288: a shop delivery's Helpr card says the shop, not the seller", () => {
    expect(code("src/components/declutter/DeliverOpenTaskRow.tsx")).toContain('t.source_kind === "shop_delivery" ? tl("ddv.shop.from")');
    const card = code("src/components/declutter/DeclutterDeliveryViews.tsx");
    expect(card).toContain('v.source_kind === "shop_delivery" ? tl("ddv.shop.pickItUp")');
    expect(card).toContain('v.source_kind === "shop_delivery" ? tl("ddv.shop.handedOver")');
    const stop = code("src/components/declutter/StopActions.tsx");
    expect(stop).toContain('t(shop ? "ddv.stop.awayLabelShop" : "ddv.stop.awayLabel")');
    expect(stop).toContain('shop={view.data?.source_kind === "shop_delivery"}');
    expect(enDeclSell["ddv.stop.awayQShop"]).toBe("Report that the shop wasn't there?");
  });
});

describe("Q5-112 Q5-109 new words are in English and Spanish, with no em dash", () => {
  const pairs: [Record<string, string>, Record<string, string>, string[]][] = [
    [enAccount, esAccount, ["ref.copyLink", "ref.copyCode", "ref.howItWorks", "cred.savedReview", "cred.privacy", "cred.rejectedBody", "cred.badgeBenefit", "ref.copyLinkFailed", "cred.rejectedNoReason", "cred.rejectedWhen"]],
    [enJobsHelpr, esJobsHelpr, ["jh.a.whoSees", "jh.a.statusFailed", "jh.a.tryAgain"]],
    [enNotifPrefs, esNotifPrefs, ["np.shops.body", "np.shops.row", "np.shops.rowHint"]],
    [enDeclSell, esDeclSell, ["ddv.shop.from", "ddv.shop.pickItUp", "ddv.shop.handedOver", "ddv.stop.awayLabelShop", "ddv.stop.awayQShop"]],
    [enScreens, es, ["deleteAccount.erasedListings"]],
  ];
  it("V-388 FTU-1385 FTU-0655 FTU-1402 V-343 V-344 FTU-0660 FTU-1427 SHO-498 SHO-288: every new key has both languages", () => {
    let n = 0;
    for (const [en, esd, keys] of pairs) {
      for (const k of keys) {
        expect(en[k], k).toBeTruthy();
        expect(esd[k], k).toBeTruthy();
        expect(en[k]).not.toContain("—");
        expect(esd[k]).not.toContain("—");
        n++;
      }
    }
    expect(n).toBeGreaterThan(15);
  });
});
