/**
 * SPQ-03 (audit 2026-12-28): a cold job page ("Review work" in an email) starts its two reads from the entry, beside the
 * page's code, and fetchJobPage takes the answer once. The reads are plain fetches (the entry must not import Supabase),
 * so their URLs are hand-built copies; this builds the same reads with supabase-js from useJobPage.ts's own column lists,
 * so the copies cannot drift.
 *
 * @mutate src/boot/signedInPrefetch.ts |   startJobPagePrefetch(pathname); |
 * @mutate src/entry.ts | jobs(\/[0-9a-f-]{36})?\|posts | jobs\|posts
 * @mutate src/pages/jobs/jobPage/useJobPage.ts |   const early = await takeJobPagePrefetch(id, userId); |   const early = undefined;
 * @mutate src/pages/jobs/jobPage/useJobPage.ts |     queryFn: () => fetchJobPage(id!, userId), |     queryFn: () => fetchJobPage(id!),
 * @mutate src/lib/jobPageTake.ts |   w[KEY] = undefined; |
 * @mutate src/lib/jobPageTake.ts | if (!own && (!browse \|\| browse.customer_id === userId)) return undefined; |
 * @mutate src/lib/jobPageTake.ts | Promise.race([s.rows, late]) | Promise.race([s.rows])
 * @mutate src/lib/jobPageTake.ts | s.userId !== userId \|\| | false \|\|
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { BROWSE_SELECT, JOB_PAGE_PREFETCH_KEY, PARTY_SELECT, jobPageUrls, startJobPagePrefetch } from "./jobPagePrefetch";
import { JOB_PAGE_PREFETCH_MAX_AGE_MS, takeJobPagePrefetch } from "@/lib/jobPageTake";
import { blankComments } from "@/test/helpers/blankNonCode";
import { walkSource } from "@/test/helpers/walkSource";

const db = vi.hoisted(() => ({ tables: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    from: (table: string) => {
      db.tables.push(table);
      const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve({ data: { id: "x", title: "from the server", budget: 1 }, error: null }) };
      return chain;
    },
  },
}));
const { fetchJobPage } = await import("@/pages/jobs/jobPage/useJobPage");

const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const BASE = "https://proj.supabase.co";
const UID = "11111111-2222-4333-8444-555555555555";
const JOB = "50315e1b-8465-5996-8f78-797bbf1bb713";
const w = window as unknown as Record<string, unknown>;

function signIn(expiresInS = 3600) {
  vi.stubEnv("VITE_SUPABASE_URL", BASE);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "pk");
  localStorage.setItem("sb-proj-auth-token", JSON.stringify({ access_token: "tok", expires_at: Math.floor(Date.now() / 1000) + expiresInS, user: { id: UID } }));
}
const answering = (own: unknown, browse: unknown, ok = true) => {
  const f = vi.fn(async (url: string) => ({ ok, json: async () => (url.includes("/open_jobs_browse") ? browse : own) }) as unknown as Response);
  vi.stubGlobal("fetch", f);
  return f;
};

afterEach(() => {
  w[JOB_PAGE_PREFETCH_KEY] = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  db.tables.length = 0;
});

describe("a cold job page's read starts from the entry (SPQ-03)", () => {
  it("asks exactly what fetchJobPage asks", () => {
    const src = code("src/pages/jobs/jobPage/useJobPage.ts");
    const base = /const BASE_COLUMNS =\s*"([^"]+)";/.exec(src)?.[1];
    const party = /const PARTY_COLUMNS =\s*"([^"]+)";/.exec(src)?.[1];
    expect(PARTY_SELECT).toBe(party);
    expect(src).toContain("`${BASE_COLUMNS}, expires_at, direct_offer_status`");
    expect(BROWSE_SELECT).toBe(`${base}, expires_at, direct_offer_status`);
    const sb = createClient(BASE, "k");
    const url = (q: unknown) => (q as { url: URL }).url.toString();
    expect(jobPageUrls(BASE, JOB)).toEqual({
      own: url(sb.from("jobs").select(party!).eq("id", JOB).maybeSingle()),
      browse: url(sb.from("open_jobs_browse").select(`${base}, expires_at, direct_offer_status`).eq("id", JOB).maybeSingle()),
    });
  });

  it("the entry reaches it on a job page, and nothing else imports it", () => {
    const gate = /hasToken\(\) && (\/.*\/)\.test\(window\.location\.pathname\)/.exec(code("src/entry.ts"))?.[1];
    const re = new Function(`return ${gate}`)() as RegExp;
    expect(re.test(`/jobs/${JOB}`)).toBe(true);
    expect(re.test("/jobs/settings")).toBe(false);
    expect(code("src/boot/signedInPrefetch.ts")).toContain("startJobPagePrefetch(pathname);");
    const all = walkSource([resolve(ROOT, "src")]);
    expect(all.length).toBeGreaterThan(500); // the walk reached the app
    const importers = all
      .filter((f: string) => !/\.test\.tsx?$/.test(f))
      .filter((f: string) => /from ["'][^"']*jobPagePrefetch["']/.test(readFileSync(f, "utf8")))
      .map((f: string) => f.replace(ROOT + "/", ""));
    expect(importers).toEqual(["src/boot/signedInPrefetch.ts"]);
  });

  it("only for a member with time left, on a job page", () => {
    const f = answering([], []);
    startJobPagePrefetch(`/jobs/${JOB}`);
    signIn(30);
    startJobPagePrefetch(`/jobs/${JOB}`);
    signIn();
    for (const p of ["/jobs", "/jobs/settings", "/home"]) startJobPagePrefetch(p);
    expect(f).not.toHaveBeenCalled();
    startJobPagePrefetch(`/jobs/${JOB}/`);
    expect(f).toHaveBeenCalledTimes(2);
    expect((f.mock.calls as unknown as [string, RequestInit][]).every(([, i]) => (i.headers as Record<string, string>).Authorization === "Bearer tok")).toBe(true);
  });

  it("the page draws the early answer without asking again; its next read asks the server", async () => {
    signIn();
    answering([{ id: JOB, title: "early", budget: "50" }], []);
    startJobPagePrefetch(`/jobs/${JOB}`);
    const first = await fetchJobPage(JOB, UID);
    expect(first).toMatchObject({ party: true, job: { title: "early", budget: 50 } });
    expect(db.tables).toEqual([]);
    // and the page itself hands over who is reading: without it the early answer is never taken.
    expect(code("src/pages/jobs/jobPage/useJobPage.ts")).toContain("queryFn: () => fetchJobPage(id!, userId),");
    expect((await fetchJobPage(JOB, UID))?.job.title).toBe("from the server");
    expect(db.tables).toEqual(["jobs", "open_jobs_browse"]);
  });

  it("a job I may only browse comes back as that", async () => {
    signIn();
    answering([], [{ id: JOB, title: "open job", budget: 20 }]);
    startJobPagePrefetch(`/jobs/${JOB}`);
    expect(await fetchJobPage(JOB, UID)).toMatchObject({ party: false, job: { title: "open job" } });
  });

  it("another member, another job, an old answer or a failed one: the server is asked", async () => {
    signIn();
    const early = () => { answering([{ id: JOB }], []); startJobPagePrefetch(`/jobs/${JOB}`); };
    early();
    expect(await takeJobPagePrefetch(JOB, "someone-else")).toBeUndefined();
    early();
    expect(await takeJobPagePrefetch("other-job", UID)).toBeUndefined();
    early();
    expect(await takeJobPagePrefetch(JOB, UID, Date.now() + JOB_PAGE_PREFETCH_MAX_AGE_MS + 1)).toBeUndefined();
    answering({ message: "x" }, [], false);
    startJobPagePrefetch(`/jobs/${JOB}`);
    expect((await fetchJobPage(JOB, UID))?.job.title).toBe("from the server");
  });

  it("read before the 6-digit code was typed: no job, or my own job as a stranger sees it, is asked again", async () => {
    signIn();
    for (const browse of [[], [{ id: JOB, title: "as a visitor", customer_id: UID, budget: 20 }]]) {
      answering([], browse);
      startJobPagePrefetch(`/jobs/${JOB}`);
      expect(await fetchJobPage(JOB, UID)).toMatchObject({ party: true, job: { title: "from the server" } });
    }
  });

  it("a read that hangs holds the page 3 seconds, no longer", async () => {
    signIn();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    startJobPagePrefetch(`/jobs/${JOB}`);
    vi.useFakeTimers();
    try {
      let answer: unknown = "waiting";
      void takeJobPagePrefetch(JOB, UID).then((v) => { answer = v; });
      await vi.advanceTimersByTimeAsync(2_900);
      expect(answer).toBe("waiting");
      await vi.advanceTimersByTimeAsync(200);
      expect(answer).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
