/**
 * The edge double refuses the job status moves Postgres refuses the server (mocks/jobStatusMoves.ts). A double that
 * says yes to any write kept create-payment's full admin refund of a finished job green while the real database
 * refused completed -> cancelled after the money had gone back (2026-12-27). Its list is the newest migration's, both
 * ways, so a change to one is a change to both.
 *
 * @mutate src/test/edge/mocks/jobStatusMoves.ts |   ["completed", "disputed"], |   ["completed", "disputed"], ["completed", "cancelled"],
 * @mutate src/test/edge/mocks/supabase.ts |       if (refused) return { data: null, error: refused }; |
 */
import { describe, expect, it } from "vitest";
import { newestFunction } from "../helpers/parityReaders";
import { refusedJobStatusMove, SERVER_JOB_STATUS_MOVES } from "./mocks/jobStatusMoves";
import { createClient, resetSupabaseMock, scenario } from "./mocks/supabase";

describe("the edge double's job status moves", () => {
  it("are exactly the newest enforce_job_status_transition's list for a server call", () => {
    const { body } = newestFunction("enforce_job_status_transition");
    // The server's list is the VALUES one; the other list in the function is an admin who is on the job.
    const values = /FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s+allowed/i.exec(body)?.[1] ?? "";
    const db = [...values.matchAll(/\('(\w+)',\s*'(\w+)'\)/g)].map((m) => `${m[1]} -> ${m[2]}`);
    expect(db.length).toBeGreaterThan(15);
    expect(SERVER_JOB_STATUS_MOVES.map((m) => m.join(" -> ")).sort()).toEqual(db.sort());
  });

  it("a refused move answers the database's error; staying put and an unknown start are left alone", async () => {
    expect(refusedJobStatusMove("completed", "cancelled")?.code).toBe("23514");
    expect(refusedJobStatusMove("completed", "completed")).toBeNull();
    expect(refusedJobStatusMove(undefined, "cancelled")).toBeNull();
    resetSupabaseMock();
    scenario.reads.jobs = { rows: [{ id: "j", status: "completed" }] };
    const db = createClient("u", "k");
    const { error } = await db.from("jobs").update({ status: "cancelled" }).eq("id", "j").select("id") as { error: { message: string } | null };
    expect(error?.message).toContain("completed -> cancelled");
  });
});
