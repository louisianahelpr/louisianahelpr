/**
 * JOB-230 (Jobs deep audit 12-03): the opened cancelled card said "Re-Post this job" (stray capital) while the job page
 * says "Post this job again", and the block was English-only. It uses the job page's key now, and the fee line reads
 * the member's language.
 *
 * @mutate src/pages/posts/postedJobCard/PostedCancelledBlock.tsx |         {t("jp.postThisAgain")} |         Re-Post this job
 * @mutate src/pages/posts/postedJobCard/PosterCancelFeeLine.tsx |   if (status === "waived") return { label: w("jp.fee.waived", "Nothing to your Helpr · waived"), cardCharged: false }; |   if (status === "waived") return { label: "Nothing to your Helpr · waived", cardCharged: false };
 */
import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { PostedCancelledBlock } from "./PostedCancelledBlock";
import { posterCancelFeeLine } from "./PosterCancelFeeLine";

const job = { id: "j1", cancellation_fee: null, cancellation_fee_status: null } as never;

describe("JOB-230: one name for Post this job again", () => {
  afterEach(() => __resetLangForTests());

  it("English: Post this job again", () => {
    render(<MemoryRouter><PostedCancelledBlock job={job} userId="u1" /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Post this job again" })).toBeTruthy();
    expect(screen.queryByText(/Re-Post/)).toBeNull();
  });

  it("Spanish: the button and the fee line", async () => {
    setLang("es");
    await ensureLangLoaded("es");
    render(<MemoryRouter><PostedCancelledBlock job={job} userId="u1" /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Publicar este trabajo de nuevo" })).toBeTruthy();
    expect(posterCancelFeeLine("waived", 10, null).label).toBe("Nada para su Helpr · no se cobró");
    expect(posterCancelFeeLine("pending", 12.5, null).label).toBe("$12.50 por el tiempo de su Helpr · pendiente");
  });
});
