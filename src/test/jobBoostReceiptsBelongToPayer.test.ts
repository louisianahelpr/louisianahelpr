/**
 * Owner 2026-12-30, question 27: a paid job boost is written down and read by its payer only. Read from the newest
 * definition; run proof: src/test/pglite/jobBoostReceipts1230.pglite.mjs.
 *
 * @mutate supabase/migrations/20261230150343_job_boost_receipts.sql |    WHERE p.payer_id = (SELECT auth.uid())\n |
 * @mutate supabase/migrations/20261230150343_job_boost_receipts.sql | REVOKE ALL ON public.job_boost_payments FROM PUBLIC, anon, authenticated; | REVOKE ALL ON public.job_boost_payments FROM PUBLIC;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";

const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const file = (name: string) => flat(readFileSync(`supabase/migrations/${name}`, "utf8"));

describe("question 27: a paid boost belongs to its payer", () => {
  it("my_card_extras reads only the caller's, and nobody else can open the table", () => {
    expect(flat(newestFunction("my_card_extras").body)).toContain("FROM public.job_boost_payments p LEFT JOIN public.jobs j ON j.id = p.job_id WHERE p.payer_id = (SELECT auth.uid())");
    const sql = file("20261230150343_job_boost_receipts.sql");
    expect(sql).toContain("ALTER TABLE public.job_boost_payments ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON public.job_boost_payments FROM PUBLIC, anon, authenticated;");
  });
});
