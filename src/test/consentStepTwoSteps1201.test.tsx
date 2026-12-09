/**
 * Whole-app walk 12-1 #222: /complete-profile on the way to a commitment said "One quick step … then you’re in" and
 * then showed a second full form (name, photo, town). The consent step now says it is the first of two when the
 * details form follows, and keeps "One quick step" when it does not.
 *
 * @mutate src/pages/auth/CompleteProfile.tsx |           moreToCome={consentMoreToCome(profile, user, nextDestination)} |           moreToCome={false}
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx | title={t(moreToCome ? "profileGate.consentTitleTwo" : "profileGate.consentTitle")} | title={t("profileGate.consentTitle")}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";
import { t } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { ConsentStep } from "@/pages/auth/completeProfile/ConsentStep";

afterEach(cleanup);

const renderStep = (moreToCome?: boolean) =>
  render(
    <MemoryRouter>
      <ConsentStep lang="en" t={t} ageBoxShown moreToCome={moreToCome} initiallyAgreed={false} initiallyAdult={false} onSave={async () => {}} onSignOut={() => {}} signingOut={false} footer={null} />
    </MemoryRouter>,
  );

describe("walk 12-1 #222 the consent step says how many steps there are", () => {
  it("one step when nothing follows; two when the details form follows", () => {
    renderStep();
    expect(screen.getByText(enScreens["profileGate.consentTitle"])).toBeTruthy();
    cleanup();
    renderStep(true);
    expect(screen.getByText(enScreens["profileGate.consentTitleTwo"])).toBeTruthy();
    expect(screen.getByText(enScreens["profileGate.consentIntroTwo"])).toBeTruthy();
    expect(screen.queryByText(enScreens["profileGate.consentIntro"])).toBeNull();
  });

  it("the page passes it exactly when the gate will show the details form next, and the words have Spanish", () => {
    const src = blankComments(readFileSync("src/pages/auth/CompleteProfile.tsx", "utf8"));
    // FTU-0109 (Q3-39): exactly when the gate shows the details form next (consentMoreToCome; q3-39.test.tsx).
    expect(src).toContain("moreToCome={consentMoreToCome(profile, user, nextDestination)}");
    expect(src).toContain("(consentDone && !isCommitmentPath(nextDestination))");
    expect(es["profileGate.consentTitleTwo"]).not.toBe(enScreens["profileGate.consentTitleTwo"]);
    expect(es["profileGate.consentIntroTwo"]).toBeTruthy();
  });
});
