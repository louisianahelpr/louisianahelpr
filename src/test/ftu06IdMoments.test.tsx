/**
 * Audit ml lane ftu-06 (2026-12-16), the ID check moments: FTU-0744 (say when, and that a hand review can take a day),
 * FTU-0745 (why, and who sees the ID), FTU-0751 (the badge names no Profile step), FTU-0752 (the Help center's ID
 * answer), FTU-0753 (a direct offer says the ID comes first), FTU-0756 (a failed check says what still works),
 * FTU-0758 (applicants verify after they accept), FTU-0760 (reminder emails name the action), FTU-0766 (no Shops reason).
 *
 * @mutate src/components/identity/IdentityCheckSheet.tsx | <span>{t("idv.privacy")}</span> | <span>{t("idv.needStripe")}</span>
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";
import { ID_VERIFIED_DESCRIPTION } from "@/components/profile/IdVerifiedPill";
import { APPLICANTS_ID_NOTE } from "@/lib/awardGate";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { notificationActionLabel, actionLabelInLanguage } from "../../supabase/functions/_shared/email-templates/notificationAction";
import { IDENTITY_REMINDER_LINK, identityReminderCopy } from "../../supabase/functions/_shared/payoutSetupReminder";

vi.mock("@/lib/posterIdAtOffer", async (orig) => ({ ...(await orig<typeof import("@/lib/posterIdAtOffer")>()), usePosterIdComesFirst: () => true }));

const read = (p: string) => readFileSync(p, "utf8");

describe("FTU-0744/0745: the ID sheet's words", () => {
  it("the hired lead says do it now, and that a hand review takes up to a day", () => {
    expect(enIdentity["idv.lead.start"]).toMatch(/Do it now, not on the morning of the job/);
    expect(enIdentity["idv.lead.start"]).toMatch(/usually within 24 hours/);
    expect(esIdentity["idv.lead.start"]).toMatch(/24 horas/);
  });

  it("says why, who sees the ID, and that a computer can hand off to a phone; 'Stripe runs the check' is no longer a thing you need", () => {
    for (const k of ["idv.why.post", "idv.why.start", "idv.why.deliver", "idv.privacy", "idv.desktopPhone", "idv.with_team.soon"] as const) {
      expect(enIdentity[k]).toBeTruthy();
      expect(esIdentity[k]).toBeTruthy();
    }
    expect(enIdentity).not.toHaveProperty("idv.needStripe");
    const sheet = read("src/components/identity/IdentityCheckSheet.tsx");
    expect(sheet).toContain('t("idv.privacy")');
    expect(sheet).not.toContain("idv.needStripe");
  });

  it("the hired job card's line names the day", async () => {
    setIdentityCheckOn(true);
    const { IdentityPromptCard } = await import("@/components/identity/IdentityPromptCard");
    render(<IdentityPromptCard compact reason="start" idvStatus="not_started" beforeDay="Sat, Dec 6" />);
    expect(screen.getByText("Verify your ID before Sat, Dec 6")).toBeTruthy();
  });
});

describe("FTU-0751: the badge description", () => {
  it("names no ID step in Profile and says when it is asked", () => {
    expect(ID_VERIFIED_DESCRIPTION).not.toMatch(/in Profile/);
    expect(ID_VERIFIED_DESCRIPTION).toMatch(/first sends an offer, gets hired or takes a delivery/);
  });
});

describe("FTU-0752: the Help center answers why and who sees it", () => {
  it("has the Trust & Safety question in English and Spanish", async () => {
    const { FAQ_SECTIONS } = await import("@/pages/info/helpCenter/helpCenterContent");
    const { FAQ_SECTIONS_ES } = await import("@/pages/info/helpCenter/helpCenterContentEs");
    const trust = FAQ_SECTIONS.find((s) => s.topic === "Trust & Safety")!;
    expect(trust.items.map((i) => i.q)).toContain("Why do I need to verify my ID, and who sees it?");
    const trustEs = FAQ_SECTIONS_ES.find((s) => s.topic === "Trust & Safety")!;
    expect(trustEs.items.map((i) => i.q)).toContain("¿Por qué tengo que verificar mi identidad, y quién la ve?");
  });
});

describe("FTU-0753: a direct offer says the ID comes first", () => {
  it("shows the poster's ID line on the banner while it is owed", async () => {
    const { DirectOfferBanner } = await import("@/pages/post-job/DirectOfferBanner");
    const { container } = render(<DirectOfferBanner offerToHelperName="Ann Smith" onCancel={() => {}} responseHours={24} onResponseHoursChange={() => {}} />);
    expect(container.querySelector("[data-direct-offer-id-first]")?.textContent).toMatch(/Stripe checks a photo ID and a selfie before it goes out/);
  });
});

describe("FTU-0756: a failed check says what still works", () => {
  it("in the sheet and in the admin's reject notice, with an email", () => {
    expect(enIdentity["idv.failed.body"]).toMatch(/You can still browse, post jobs and buy and sell on Declutter/);
    const admin = read("supabase/functions/admin-user-actions/index.ts");
    expect(admin).toContain("You can still post a job and use Declutter. Contact support and we\\'ll help you sort it out.");
    expect(admin).toContain("templateName: 'admin_idv_reject'");
  });
});

describe("FTU-0758: applicants verify after they accept", () => {
  it("never says the accept itself waits on the ID", () => {
    expect(APPLICANTS_ID_NOTE).toBe("Helprs verify their ID with Stripe after they accept, before they head out to your job.");
  });
});

describe("FTU-0760: ID reminder emails name the action", () => {
  it("each ID reminder title gets 'Verify my ID', in Spanish too", () => {
    for (const stage of ["hired", "money"] as const) {
      const { title } = identityReminderCopy(stage, "Mow the lawn");
      expect(notificationActionLabel(IDENTITY_REMINDER_LINK, title)).toBe("Verify my ID");
    }
    expect(notificationActionLabel("/home", "Verify your ID before you head out")).toBe("Verify my ID");
    expect(notificationActionLabel("/home", "Please retake your ID photos")).toBe("Retake my ID photos");
    expect(actionLabelInLanguage("Verify my ID", "es")).toBe("Verificar mi identidad");
  });

  it("the link carries the hired reason, and the sheet reads it", () => {
    expect(IDENTITY_REMINDER_LINK).toBe("/jobs?tab=working&verify_id=1&verify_reason=start");
    expect(read("src/components/identity/IdentityCheckSheet.tsx")).toMatch(/linkReason === "start"/);
  });
});

describe("FTU-0766: no Shops reason", () => {
  it("the reason type and dictionary drop shop_buy / shop_list; accept reads head out", () => {
    const reasons = read("src/lib/identityCheck.ts");
    expect(reasons.length).toBeGreaterThan(8000);
    expect(reasons).not.toMatch(/"shop_buy"|"shop_list"/);
    expect(Object.keys(enIdentity).some((k) => k.startsWith("idv.lead.shop"))).toBe(false);
    expect(enIdentity["idv.lead.accept"]).toBe("Before you head out on your first job, Stripe checks a photo ID and a selfie.");
  });
});
