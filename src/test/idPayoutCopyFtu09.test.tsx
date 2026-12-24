// @mutate src/components/profile/IdVerifiedPill.tsx | It's asked once: when someone first sends an offer, gets hired or takes a delivery. | Members verify it in Profile.
// Audit 12-16 lane ftu-09: ID and payout copy says what really happens, in the member's language.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { ID_VERIFIED_DESCRIPTION } from "@/components/profile/IdVerifiedPill";
import { awardBlockCopy, helperApplyBlockNotice } from "@/lib/awardGate";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { IdentityPromptCard } from "@/components/identity/IdentityPromptCard";

afterEach(() => {
  cleanup();
  setIdentityCheckOn(false);
});

describe("FTU-1448: the ID badge never points to a Profile step", () => {
  it("says when the ID is asked, not 'in Profile'", () => {
    expect(ID_VERIFIED_DESCRIPTION).not.toMatch(/in Profile/i);
    expect(ID_VERIFIED_DESCRIPTION).toMatch(/first sends an offer, gets hired or takes a delivery/);
  });
});

describe("FTU-1452: the compact ID line says why and by when", () => {
  it("start: before you head out", () => {
    setIdentityCheckOn(true);
    render(<IdentityPromptCard compact reason="start" idvStatus="not_started" />);
    expect(screen.getByTestId("identity-prompt-line").textContent).toContain("Verify your ID before you head out");
  });
  it("checking: says they will be told when they can head out", () => {
    setIdentityCheckOn(true);
    render(<IdentityPromptCard compact reason="start" idvStatus="processing" />);
    expect(screen.getByTestId("identity-prompt-line").textContent).toContain("You'll be told when you can head out.");
  });
  it("both titles have Spanish twins", () => {
    for (const k of ["idv.card.compactStartTitle", "idv.card.compactCheckingTitle"] as const) {
      expect(enIdentity[k]).toBeTruthy();
      expect((esIdentity as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe("FTU-1454: the accept-step dialog and apply notice have Spanish twins", () => {
  // On the merged jobs train the accept gate reads JOB-178's jh.gate.* (enJobsHelpr); the apply notice keeps jp.gate.*.
  it("every English line is the dictionary's English, and Spanish exists", () => {
    const en = enJobPoster as Record<string, string>;
    const es = esJobPoster as Record<string, string>;
    const enH = enJobsHelpr as Record<string, string>;
    const esH = esJobsHelpr as Record<string, string>;
    const pay = awardBlockCopy("helper_payout_setup_incomplete");
    const id = awardBlockCopy("helper_identity_unverified");
    const unk = awardBlockCopy("helper_unknown");
    const apply = helperApplyBlockNotice("helper_payout_setup_incomplete");
    expect(pay.title).toBe(enH["jh.gate.payTitle"]);
    expect(id.body).toBe(enH["jh.gate.idBody"]);
    expect(unk.body).toBe(enH["jh.gate.unknownBody"]);
    expect(unk.body).not.toContain("\u2014");
    expect(apply.headline).toBe(en["jp.gate.applyHeadline"]);
    for (const k of Object.keys(en).filter((x) => x.startsWith("jp.gate."))) expect(es[k], k).toBeTruthy();
    for (const k of ["jh.gate.payTitle", "jh.gate.idBody", "jh.gate.unknownBody"]) expect(esH[k], k).toBeTruthy();
  });
});
