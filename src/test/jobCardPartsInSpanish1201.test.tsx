/**
 * Audit 12-1 High #3 and #10 (jobs-helpr, gap-walk-4): after round 1 the Working cards still drew English in Español:
 * the More button and its "More options" sheet, the expanded Applied card's "Edit application" / "Withdraw", the
 * tracker's "The day passed without a confirm. Message E2E to sort out what happens next.", and the address row's hidden
 * "Job address:" and "Open <city> in Maps". Each now reads enJobWorking/esJobWorking through useLanguage(). This
 * mounts each real component in English (word for word as before) and in Spanish.
 *
 * @mutate src/components/job-card/JobActionRow.tsx | <SheetHero title={t("jw.moreTitle")} /> | <SheetHero title="More options" />
 * @mutate src/components/TrackerConfirmNote.tsx | {t("jw.dayPassed", { name: posterFirst })} | The day passed without a confirm. Message {posterFirst} to sort out what happens next.
 * @mutate src/pages/jobs/appliedJobCard/HelperPendingActions.tsx | label={withdrawingAppId === app.id ? t("jw.withdrawing") : t("jw.withdraw")} | label={withdrawingAppId === app.id ? "Withdrawing…" : "Withdraw"}
 * @mutate src/components/job-card/JobCardMetaRow.tsx | {t("jw.openMaps", { city })} | Open {city} in Maps
 * @mutate src/pages/jobs/appliedJobCard/DirectionsButton.tsx | {wordInLang("jw.directions", "Directions")} | Directions
 * @mutate src/pages/jobs/AppliedJobCard.tsx | eyebrow={t("jw.postedBy")} | eyebrow="Posted by"
 * @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx | label={wordInLang("jw.cancelJob", "Cancel job")} | label="Cancel job"
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps } from "react";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());

const { TrackerConfirmNote } = await import("@/components/TrackerConfirmNote");
const { JobStepOverflowChip } = await import("@/components/job-card/JobActionRow");
const { HelperPendingActions } = await import("@/pages/jobs/appliedJobCard/HelperPendingActions");
const { JobCardMetaRow } = await import("@/components/job-card/JobCardMetaRow");
const { DirectionsButton } = await import("@/pages/jobs/appliedJobCard/DirectionsButton");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

afterEach(() => { cleanup(); __resetLangForTests(); });
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

type PendingProps = ComponentProps<typeof HelperPendingActions>;
const pending = (): PendingProps => ({
  app: { id: "a1", job_id: "j1", message: "hi", status: "pending" },
  job: { id: "j1", title: "SEED Mow" },
  viewedApp: { id: "a1", job_id: "j1", poster_viewed_at: null },
  isMinimalCard: false, isPending: true, isExpanded: true, editingMessageAppId: null,
  toggleExpandedJobId: () => {}, setEditingMessageAppId: () => {}, setEditMessageText: () => {}, withdrawingAppId: null, setWithdrawTarget: () => {},
} as unknown as PendingProps);

const meta = () => (
  <MemoryRouter>
    <JobCardMetaRow dateNeeded="" startTime={null} isFlexibleSchedule location="12 Oak St, Lafayette, LA" expiresAt={null} locationPressToMap showFullAddress />
  </MemoryRouter>
);

function moreSheet(): string {
  render(<JobStepOverflowChip count={2}><button type="button">x</button></JobStepOverflowChip>);
  const chip = document.querySelector("[data-job-step-overflow]") as HTMLElement;
  const label = `${chip.getAttribute("aria-label")} ${chip.textContent}`;
  fireEvent.click(chip);
  const panel = document.querySelector("[data-job-step-overflow-panel]") as HTMLElement;
  // The shared sheet's sr-only close word (src/components/ui/sheet.tsx, "Close" / "Cerrar" since audit 12-1 #40) is
  // every sheet's, not this card's: left out.
  const own = panel.cloneNode(true) as HTMLElement;
  const buttons = own.querySelectorAll("button");
  expect(buttons.length).toBeGreaterThan(1);
  buttons.forEach((b) => { if (b.textContent === "Close" || b.textContent === "Cerrar") b.remove(); });
  return `${label} ${panel.getAttribute("aria-label")} ${own.textContent}`;
}

describe("audit 12-1 #3/#10: the Working card's expanded parts", () => {
  it("English is word for word what it was", () => {
    expect(moreSheet()).toBe("More — 2 more actions for this job More More actions for this job More optionsx");
    cleanup();
    render(<TrackerConfirmNote dayPassed posterName="E2E Poster" />);
    expect(document.body.textContent).toBe("The day passed without a confirm. Message E2E to sort out what happens next.");
    cleanup();
    render(<TrackerConfirmNote dayPassed={false} />);
    expect(document.body.textContent).toBe("Tap Confirm below. I'm on my way turns on after that."); // JOB-615 (12-03): the button says just "Confirm"
    cleanup();
    render(<HelperPendingActions {...pending()} />);
    expect(screen.getByRole("button", { name: /Edit application/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Withdraw/ })).toBeTruthy();
    cleanup();
    render(meta());
    expect(document.body.textContent).toContain("Job address: ");
    expect(document.body.textContent).toContain("Open 12 Oak St, Lafayette, LA in Maps");
  });

  it("Spanish: no English left in any of them", async () => {
    await spanish();
    const sheet = moreSheet();
    expect(sheet).toBe("Más — 2 acciones más para este trabajo Más Más acciones para este trabajo Más opcionesx");
    cleanup();
    render(<TrackerConfirmNote dayPassed posterName="E2E Poster" />);
    expect(document.body.textContent).toBe("El día pasó sin confirmar. Envíe un mensaje a E2E para acordar qué sigue.");
    cleanup();
    render(<HelperPendingActions {...pending()} />);
    expect(screen.getByRole("button", { name: /Editar postulación/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Retirar/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Edit application|Withdraw/);
    cleanup();
    render(meta());
    const text = `${document.body.textContent} ${Array.from(document.querySelectorAll("[aria-label],[title]")).map((e) => `${e.getAttribute("aria-label")} ${e.getAttribute("title")}`).join(" ")}`;
    expect(text).toContain("Dirección del trabajo: ");
    expect(text).toContain("Abrir 12 Oak St, Lafayette, LA en Mapas");
    expect(text).not.toMatch(/Job address|in Maps|tap to open/);
  });

  it("the Directions chip: English as before, Spanish with no English", async () => {
    render(<DirectionsButton location="12 Oak St, Lafayette, LA" />);
    const a = document.querySelector("a") as HTMLElement;
    expect(`${a.getAttribute("aria-label")}|${a.textContent}`).toBe("Directions — get directions to 12 Oak St, Lafayette, LA|Directions");
    cleanup();
    await spanish();
    render(<DirectionsButton location="12 Oak St, Lafayette, LA" />);
    const b = document.querySelector("a") as HTMLElement;
    expect(`${b.getAttribute("aria-label")}|${b.textContent}`).toBe("Cómo llegar — indicaciones a 12 Oak St, Lafayette, LA|Cómo llegar");
  });

  it("the expanded card's Posted by eyebrow and the Helpr's Cancel job chip read the dictionary", () => {
    const card = blankComments(readFileSync(join(process.cwd(), "src/pages/jobs/AppliedJobCard.tsx"), "utf8"));
    const active = blankComments(readFileSync(join(process.cwd(), "src/pages/jobs/appliedJobCard/ActiveJobSection.tsx"), "utf8"));
    expect(card).toContain('eyebrow={t("jw.postedBy")}');
    expect(card).not.toContain('eyebrow="Posted by"');
    expect(active).toContain('label={wordInLang("jw.cancelJob", "Cancel job")}');
    expect(active).not.toMatch(/label="Cancel job"\s+ariaLabel="Cancel this job\?/);
  });
});
