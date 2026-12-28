/**
 * A METERED RUN PACES ITSELF UNDER ITS PER-MINUTE CEILING (docs/OPEN.md Q104;
 * nightly-red #1754 prod-audit, #1742 e2e-real-backend).
 *
 * The budget step judges each run by its busiest wall-clock minute. Measured
 * on CI: prod-audit 871 (run 36069316906) and 751 (36003051878) against the
 * 400/min ceiling; its `profile-title-alignment` spec ALONE, the only two
 * tests of dispatch 36095495499, sent 836 requests with 707 in one minute (27
 * Profile surfaces per width, back to back); e2e-real-backend's authenticated
 * leg 929 (35987836495) and 857 (35984980556), 1,282 requests in 1.2 minutes.
 * Every one of those runs had its tests pass or fail on their own merits and
 * then went red on the budget step.
 *
 * So e2e/requestMeter.mjs gates every `page.goto` / `page.reload` and every
 * test start of a metered run (e2e/prodTest.ts) on the same minute buckets
 * the budget step reads. This drives that gate with a fake clock through the
 * load the profile spec measured, and proves the same load UNGATED breaks the
 * ceiling, so the scenario is a real one.
 *
 * @mutate e2e/requestMeter.mjs | if (used + need <= room \|\| used === 0) break; | break;
 * @mutate e2e/requestMeter.mjs | const need = known === undefined ? Math.min(Math.floor(this.ceiling / 2), this.reserve) : Math.max(PACE_MIN_RESERVE, known); | const need = this.reserve;
 * @mutate e2e/requestMeter.mjs | const need = known === undefined ? Math.min(Math.floor(this.ceiling / 2), this.reserve) : Math.max(PACE_MIN_RESERVE, known); | const need = Math.min(Math.floor(this.ceiling / 2), this.reserve);
 * @mutate e2e/requestMeter.mjs | await this.pace(pageKey(name === "goto" ? args[0] : page.url?.()), held()); | await this.pace();
 * @mutate e2e/requestMeter.mjs | const used = (this.minutes[m] \|\| 0) + (this.prior[m] \|\| 0); | const used = this.minutes[m] \|\| 0;
 * @mutate e2e/requestMeter.mjs |       page[name] = async (...args) => { |       page[`${name}Unpaced`] = async (...args) => {
 * @mutate e2e/prodTest.ts | meter.paceTo(ceilingFor(label), { workers: workerInfo.config.workers, slot: workerInfo.parallelIndex, followSiblings: true }); | void ceilingFor;
 * @mutate e2e/requestMeter.mjs |     page.__requestMeterGate = (path) => this.pace(pageKey(path), held()); |
 * @mutate e2e/requestMeter.mjs | export const PACE_HELD_SHARE = 0.75; | export const PACE_HELD_SHARE = 1;
 * @mutate e2e/journeys/fixtures.ts |     (ctx as unknown as { __requestMeterHeld?: boolean }).__requestMeterHeld = true; |
 * @mutate e2e/requestMeter.mjs |     this.bursts = { ...learned.bursts, ...this.bursts }; |     void learned;
 * @mutate e2e/requestMeter.mjs |     this.reserve = Math.max(this.reserve, learned.reserve); |     void learned.reserve;
 * @mutate e2e/requestMeter.mjs |       learnedBursts: this.currentBursts(), |       learnedBursts: {},
 * @mutate e2e/prodTest.ts | if (running.timeout > 0) running.setTimeout(running.timeout + ms); | void running;
 * @mutate e2e/requestMeter.mjs |       this.ceiling = Math.floor(this.ceilingTotal / Math.max(1, this.workers - freeSlots)); |       this.ceiling = Math.floor(this.ceilingTotal / this.workers);
 * @mutate e2e/requestMeter.mjs |     const free = !unreadable && newest.live === false && now - (newest.endedAt ?? now) >= SLOT_RESTART_GRACE_MS; |     const free = !unreadable && newest.live === false;
 * @mutate e2e/requestMeter.mjs |     const free = !unreadable && newest.live === false && now - (newest.endedAt ?? now) >= SLOT_RESTART_GRACE_MS; |     const free = list.some((x) => x.live === false);
 * @mutate e2e/requestMeter.mjs |     if (s.ppid !== ppid) { |     if (false) {
 * @mutate e2e/requestMeter.mjs |     this.live = false; |     this.live = true;
 * @mutate e2e/prodTest.ts |       meter.close(); |       meter.flush();
 */
import { afterAll, describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PACE_HELD_SHARE, RequestMeter, SLOT_RESTART_GRACE_MS, ceilingFor, gateClientNav, priorBursts } from "../../e2e/requestMeter.mjs";
import { aggregate } from "../../scripts/e2e/request-budget.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const URL = "https://fncmgoasalhdgfwzhsqa.supabase.co/rest/v1/profiles?select=*";

/** A clock the meter reads and sleeps on, so an hour of pacing runs in milliseconds. */
function fakeClock(start: number) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

/**
 * The profile-title-alignment load: 2 widths x 28 navigations, each sending 15
 * backend requests over ~1.3 s (the page boot plus the spec's 900 ms settle).
 * 56 x 15 = 840, the 836 dispatch 36095495499 measured.
 */
async function profileSpecLoad(meter: RequestMeter, clock: ReturnType<typeof fakeClock>, gated: boolean) {
  const page = meter.pacePage({ goto: async () => undefined, reload: async () => undefined });
  for (let nav = 0; nav < 56; nav++) {
    if (gated) await page.goto();
    for (let r = 0; r < 15; r++) {
      meter.record(URL, "GET", clock.now());
      clock.advance(1300 / 15);
    }
  }
}

const peak = (m: RequestMeter) => Math.max(...Object.values(m.minutes));

describe("the request meter paces a run under its ceiling", () => {
  const CEILING = ceilingFor("prod-audit");

  it("reads a real ceiling for the label", () => {
    expect(CEILING).toBeGreaterThan(0);
    expect(() => ceilingFor("prod-audit", join(ROOT, "package.json"))).toThrow(/no ceilingPerMinute/);
  });

  it("the profile spec's load, ungated, breaks the ceiling (the nightly's red)", async () => {
    const clock = fakeClock(1_790_000_000_000);
    const meter = new RequestMeter("prod-audit").paceTo(CEILING, { prior: {}, now: clock.now, sleep: clock.sleep });
    await profileSpecLoad(meter, clock, false);
    expect(meter.total).toBe(840);
    expect(peak(meter)).toBeGreaterThan(CEILING);
  });

  it("the same load through the gated goto never puts more than the ceiling in one minute", async () => {
    const clock = fakeClock(1_790_000_000_000);
    const meter = new RequestMeter("prod-audit").paceTo(CEILING, { prior: {}, now: clock.now, sleep: clock.sleep });
    const holds: number[] = [];
    meter.onPaceWait = (ms) => holds.push(ms);
    await profileSpecLoad(meter, clock, true);
    expect(meter.total, "pacing holds requests, it never drops them").toBe(840);
    expect(peak(meter)).toBeLessThanOrEqual(CEILING);
    expect(holds.length, "the gate held at least once").toBeGreaterThan(0);
    expect(meter.paceWaitMs).toBe(holds.reduce((a, b) => a + b, 0));
    // The budget step sees the same numbers the gate paced on.
    const agg = aggregate([meter.toJSON()])["prod-audit"];
    expect(agg.peakPerMinute).toBeLessThanOrEqual(CEILING);
    expect(agg.paceWaitMs).toBe(meter.paceWaitMs);
  });

  it("an earlier process of the same label counts against the minute", async () => {
    const clock = fakeClock(1_790_000_000_000);
    const minute = Math.floor(clock.now() / 60_000);
    const meter = new RequestMeter("chromium").paceTo(CEILING, {
      prior: { [minute]: CEILING - 10 },
      now: clock.now,
      sleep: clock.sleep,
    });
    const held = await meter.pace();
    expect(held, "a minute the previous step filled is not reused").toBeGreaterThan(0);
    expect(Math.floor(clock.now() / 60_000)).toBe(minute + 1);
  });

  it("a page whose burst is bigger than half a worker's share still fits (a11y-prod-webkit 439 > 400, #1794)", async () => {
    // Two CI workers each get 200 of the 400 ceiling. A list page that sends
    // 130 requests between two gates, admitted at 100 used (the old reserve,
    // capped at half the share for every page), put 230 in a 200 share each
    // time it came round. The a11y sweep visits every path once per role and
    // variant, so a page's burst is known from its second visit on.
    const clock = fakeClock(1_790_000_000_000);
    const meter = new RequestMeter("a11y-prod-webkit").paceTo(400, { workers: 2, prior: {}, now: clock.now, sleep: clock.sleep });
    const page = meter.pacePage({ goto: async (_url: string) => undefined, reload: async () => undefined });
    const visits = Array.from({ length: 10 }, () => [["/a", 20], ["/b", 20], ["/c", 20], ["/d", 20], ["/jobs?tab=open", 130]] as const).flat();
    for (const [url, n] of visits) {
      await page.goto(url);
      for (let r = 0; r < n; r++) {
        meter.record(URL, "GET", clock.now());
        clock.advance(20);
      }
    }
    expect(meter.total).toBe(2100);
    // Only the first visit to the list page, before its burst is known, may
    // overshoot; one reserve for every page put 210 in EVERY minute.
    const over = Object.values(meter.minutes).filter((n) => n > 200);
    expect(over, "only the learning minute may exceed the share").toEqual([210]);
    expect(meter.toJSON().topBursts?.["/jobs"], "the sample names the page and its burst").toBe(130);
  });

  it("one big page does not make every other page wait for an empty minute (a11y legs cancelled at 60 min, #1794)", async () => {
    // One reserve for every page, uncapped (0d0010181): a single burst over
    // the per-worker share made every later gate wait for an empty minute, one
    // page per minute, and both a11y legs hit their 60-minute timeout at test
    // ~330 of 368 (run 36271541309).
    const clock = fakeClock(1_790_000_000_000);
    const start = clock.now();
    const meter = new RequestMeter("a11y-prod").paceTo(400, { workers: 2, prior: {}, now: clock.now, sleep: clock.sleep });
    const page = meter.pacePage({ goto: async (_url: string) => undefined, reload: async () => undefined });
    const visits: [string, number][] = [["https://louisianahelpr.com/big", 339], ...Array.from({ length: 40 }, (_, i) => [`/p${i}`, 20] as [string, number])];
    for (const [url, n] of visits) {
      await page.goto(url);
      for (let r = 0; r < n; r++) {
        meter.record(URL, "GET", clock.now());
        clock.advance(20);
      }
    }
    expect(meter.total).toBe(339 + 800);
    const minutes = (clock.now() - start) / 60_000;
    expect(minutes, "40 small pages pack several to a minute (one per minute would take 40)").toBeLessThan(10);
    expect(Object.values(meter.minutes).filter((n) => n > 200), "only the big page's own minute exceeds the share").toEqual([339]);
  });

  it("a burst bigger than the whole share is still admitted by a fresh minute (no deadlock)", async () => {
    const clock = fakeClock(1_790_000_000_000);
    const meter = new RequestMeter("a11y-prod-webkit").paceTo(100, { prior: {}, now: clock.now, sleep: clock.sleep });
    const page = meter.pacePage({ goto: async () => undefined, reload: async () => undefined });
    for (let nav = 0; nav < 3; nav++) {
      await page.goto();
      for (let r = 0; r < 150; r++) meter.record(URL, "GET", clock.now());
    }
    expect(meter.total).toBe(450);
    expect(peak(meter), "one burst per minute: the overshoot is the burst itself, nothing stacked on it").toBe(150);
  });

  it("an in-app walk gates each route through gateClientNav (route-retention 519 on /home, #1754)", async () => {
    // One goto("/home"), then 37 routes x 4 laps (2026-09-27) by pushState, 13 requests
    // each. Ungated, every request is one burst charged to "/home".
    const walk = async (gated: boolean) => {
      const clock = fakeClock(1_790_000_000_000);
      const meter = new RequestMeter("prod-audit").paceTo(400, { prior: {}, now: clock.now, sleep: clock.sleep });
      const page = meter.pacePage({ goto: async (_url: string) => undefined, reload: async () => undefined });
      await page.goto("https://www.louisianahelpr.com/home");
      for (let lap = 0; lap < 4; lap++) {
        for (let r = 0; r < 37; r++) {
          if (gated) await gateClientNav(page, `/route${r}?tab=x`);
          for (let q = 0; q < 13; q++) {
            meter.record(URL, "GET", clock.now());
            clock.advance(60);
          }
        }
      }
      return meter;
    };
    const ungated = await walk(false);
    expect(ungated.toJSON().topBursts?.["/home"], "the red: the whole walk is one burst").toBe(4 * 37 * 13);
    const gated = await walk(true);
    expect(gated.total).toBe(4 * 37 * 13);
    expect(gated.toJSON().topBursts?.["/home"] ?? 0, "the walk is no longer charged to its first page").toBe(0);
    expect(gated.toJSON().topBursts?.["/route0"], "each route carries its own burst").toBe(13);
    expect(peak(gated)).toBeLessThanOrEqual(400);
    expect(await gateClientNav({}, "/x"), "an unmetered page is a no-op").toBe(0);
  });

  it("a worker restarted after a failure keeps what its predecessor learned (prod-audit 403 > 400, run 38689259675)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lh-meter-"));
    try {
      // Process A learns two pages' bursts (one over half the ceiling) and writes its sample.
      const clockA = fakeClock(1_790_000_000_000);
      const a = new RequestMeter("prod-audit").paceTo(400, { prior: {}, learned: { bursts: {}, reserve: 40 }, now: clockA.now, sleep: clockA.sleep });
      await a.pace("/jobs/:id");
      for (let i = 0; i < 77; i++) a.record(URL, "GET", clockA.now());
      clockA.advance(60_000);
      await a.pace("/admin");
      for (let i = 0; i < 250; i++) a.record(URL, "GET", clockA.now());
      await a.pace("/home");
      writeFileSync(join(dir, "prod-audit.1.json"), JSON.stringify(a.toJSON()));
      const learned = priorBursts("prod-audit", dir);
      expect(learned.bursts["/jobs/:id"]).toBe(77);
      expect(learned.bursts["/admin"]).toBe(250);
      expect(learned.reserve).toBe(250);

      // Process B (Playwright's replacement worker) finds the minute part-full and sends `burst` after the gate.
      const load = async (l: { bursts: Record<string, number>; reserve: number }, key: string, used: number, burst: number) => {
        const clock = fakeClock(1_790_000_600_000);
        const minute = Math.floor(clock.now() / 60_000);
        const b = new RequestMeter("prod-audit").paceTo(400, { prior: { [minute]: used }, learned: l, now: clock.now, sleep: clock.sleep });
        await b.pace(key);
        const m = Math.floor(clock.now() / 60_000);
        for (let i = 0; i < burst; i++) b.record(URL, "GET", clock.now());
        return (m === minute ? used : 0) + (b.minutes[m] ?? 0);
      };
      const fresh = { bursts: {}, reserve: 40 };
      // A page it saw (the 77 of run 38689259675) into a minute at 330.
      expect(await load(fresh, "/jobs/:id", 330, 77), "a fresh process admits it into the full minute").toBeGreaterThan(400);
      expect(await load(learned, "/jobs/:id", 330, 77)).toBeLessThanOrEqual(400);
      // A page bigger than half the ceiling: only its own learned burst holds it (the reserve is capped at 200).
      expect(await load({ bursts: {}, reserve: 250 }, "/admin", 160, 250), "the reserve alone admits it").toBeGreaterThan(400);
      expect(await load(learned, "/admin", 160, 250)).toBeLessThanOrEqual(400);
      // A page nobody has seen yet: the learned reserve holds it.
      expect(await load(fresh, "/never-seen", 330, 77), "the starting reserve admits it").toBeGreaterThan(400);
      expect(await load({ bursts: learned.bursts, reserve: learned.reserve }, "/never-seen", 330, 77)).toBeLessThanOrEqual(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("workers share the ceiling", () => {
    const meter = new RequestMeter("chromium").paceTo(400, { workers: 2, prior: {} });
    expect(meter.ceiling).toBe(200);
  });

  describe("a worker's share follows the run's other workers (nightly-red #2375)", () => {
    const T0 = 1_790_000_000_000;
    const MINUTE = Math.floor(T0 / 60_000);
    const LONG_AGO = T0 - 10 * 60_000;
    const dirs: string[] = [];
    const tmp = () => {
      const d = mkdtempSync(join(tmpdir(), "rm-share-"));
      dirs.push(d);
      return d;
    };
    afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
    /** A sibling sample as a worker of THIS run (same ppid) or of another invocation writes it. */
    const sibling = (dir: string, name: string, fields: Record<string, unknown>) =>
      writeFileSync(join(dir, `${name}.json`), JSON.stringify({ label: "a11y-prod", minutes: {}, ppid: process.ppid, startedAt: LONG_AGO, endedAt: LONG_AGO, ...fields }));
    const meterIn = (dir: string, clock: ReturnType<typeof fakeClock>, slot = 0) =>
      new RequestMeter("a11y-prod").paceTo(400, { workers: 2, slot, prior: {}, learned: { bursts: {}, reserve: 40 }, followSiblings: true, siblingsDir: dir, now: clock.now, sleep: clock.sleep });

    it("the red: a lone worker kept half the ceiling after its sibling finished (a11y-prod held 1862 s, 38911703338)", async () => {
      // The sweep's shape: reduced-motion's worker (slot 1) is done, a11y-prod
      // (slot 0) walks 22-request pages alone. Fixed split: every minute stops at 200.
      const run = async (follow: boolean) => {
        const dir = tmp();
        sibling(dir, "done", { slot: 1, live: false });
        const clock = fakeClock(T0);
        const meter = new RequestMeter("a11y-prod").paceTo(400, {
          workers: 2, slot: 0, prior: {}, learned: { bursts: {}, reserve: 40 }, followSiblings: follow, siblingsDir: dir, now: clock.now, sleep: clock.sleep,
        });
        const page = meter.pacePage({ goto: async (_url: string) => undefined, reload: async () => undefined });
        for (let nav = 0; nav < 180; nav++) {
          await page.goto(`/p${nav % 30}`);
          for (let r = 0; r < 22; r++) {
            meter.record(URL, "GET", clock.now());
            clock.advance(25);
          }
        }
        return { meter, ms: clock.now() - T0 };
      };
      const fixed = await run(false);
      const following = await run(true);
      expect(fixed.meter.total).toBe(180 * 22);
      expect(following.meter.total).toBe(180 * 22);
      expect(peak(fixed.meter), "the fixed split never uses the finished sibling's half").toBeLessThanOrEqual(200);
      expect(peak(following.meter), "the lone worker uses the whole ceiling").toBeGreaterThan(200);
      expect(peak(following.meter), "and never more").toBeLessThanOrEqual(400);
      expect(following.meter.paceWaitMs, "it is held less").toBeLessThan(fixed.meter.paceWaitMs);
      expect(following.ms).toBeLessThan(fixed.ms);
    });

    it("a sibling still running keeps its half, and its requests sit in its own share", async () => {
      const dir = tmp();
      sibling(dir, "running", { slot: 1, live: true, minutes: { [MINUTE]: 150 } });
      const meter = meterIn(dir, fakeClock(T0));
      await meter.pace();
      expect(meter.ceiling).toBe(200);
      expect(meter.prior[MINUTE] ?? 0).toBe(0);
    });

    it("a worker restarted after a failure takes its predecessor's slot: the run never gets a second share (prod-audit 403 > 400 shape)", async () => {
      const dir = tmp();
      // Slot 1's first worker failed a test and was torn down (live:false);
      // its replacement is running in the same slot.
      sibling(dir, "failed", { slot: 1, live: false, startedAt: LONG_AGO, endedAt: T0 - 60_000, minutes: { [MINUTE]: 30 } });
      sibling(dir, "replacement", { slot: 1, live: true, startedAt: T0 - 55_000, endedAt: T0 });
      const meter = meterIn(dir, fakeClock(T0));
      await meter.pace();
      expect(meter.ceiling, "slot 1 is busy again").toBe(200);
      expect(meter.prior[MINUTE] ?? 0, "slot 1's history is slot 1's share").toBe(0);
    });

    it("a slot just let go stays busy for the restart window, then is given back", async () => {
      const dir = tmp();
      sibling(dir, "just-done", { slot: 1, live: false, endedAt: T0 - 1_000 });
      const clock = fakeClock(T0);
      const meter = meterIn(dir, clock);
      await meter.pace();
      expect(meter.ceiling, "a replacement may be about to start in it").toBe(200);
      clock.advance(SLOT_RESTART_GRACE_MS);
      await meter.pace();
      expect(meter.ceiling).toBe(400);
    });

    it("a sibling killed before teardown (no live:false) keeps its half: the safe side", async () => {
      const dir = tmp();
      sibling(dir, "killed", { slot: 1, minutes: { [MINUTE]: 10 } });
      const meter = meterIn(dir, fakeClock(T0));
      await meter.pace();
      expect(meter.ceiling).toBe(200);
    });

    it("an unreadable sample gives no slot back on that read", async () => {
      const dir = tmp();
      sibling(dir, "done", { slot: 1, live: false });
      writeFileSync(join(dir, "mid-write.json"), "{\"label\": \"a11y-");
      const meter = meterIn(dir, fakeClock(T0));
      await meter.pace();
      expect(meter.ceiling).toBe(200);
    });

    it("a finished sibling's requests still count in the minutes they landed in", async () => {
      const dir = tmp();
      sibling(dir, "done", { slot: 1, live: false, minutes: { [MINUTE]: 390 } });
      const clock = fakeClock(T0);
      const meter = meterIn(dir, clock);
      meter.record(URL, "GET", clock.now());
      const held = await meter.pace();
      expect(meter.ceiling).toBe(400);
      expect(held, "390 + this worker's own request + a reserve does not fit this minute").toBeGreaterThan(0);
      expect(Math.floor(clock.now() / 60_000)).toBe(MINUTE + 1);
    });

    it("a finished process of ANOTHER invocation never shrinks the split, but its requests count", async () => {
      const dir = tmp();
      sibling(dir, "earlier", { slot: 1, live: false, ppid: process.ppid + 1, minutes: { [MINUTE]: 50 } });
      const meter = meterIn(dir, fakeClock(T0));
      await meter.pace();
      expect(meter.ceiling, "an earlier step's worker was never one of this run's").toBe(200);
      expect(meter.prior[MINUTE]).toBe(50);
    });

    it("close() writes live:false; every sample carries the runner's ppid and the worker's slot", () => {
      const meter = new RequestMeter("a11y-prod").paceTo(400, { workers: 2, slot: 1, prior: {}, learned: { bursts: {}, reserve: 40 } });
      expect(meter.toJSON()).toMatchObject({ live: true, ppid: process.ppid, slot: 1 });
      meter.live = false;
      expect(meter.toJSON().live).toBe(false);
      const src = blankComments(read("e2e/requestMeter.mjs"));
      expect(src).toMatch(/close\(\) \{\s*this\.live = false;\s*return this\.flush\(\);/);
    });
  });

  it("pacing is off unless a run turns it on (the node scripts measure without it)", async () => {
    const meter = new RequestMeter("press-every-control");
    for (let i = 0; i < 5000; i++) meter.record(URL, "GET", 1_790_000_000_000);
    expect(await meter.pace()).toBe(0);
  });

  it("the metered fixture turns pacing on for every run, gates each test and lengthens its timeout by the hold", () => {
    const src = blankComments(read("e2e/prodTest.ts"));
    expect(src).toMatch(
      /meter\.paceTo\(ceilingFor\(label\), \{ workers: workerInfo\.config\.workers, slot: workerInfo\.parallelIndex, followSiblings: true \}\);\s*meter\.flush\(\);/,
    );
    expect(src, "worker teardown marks the sample finished, so its slot goes back to the run").toMatch(/await use\(meter\);\s*meter\.close\(\);/);
    expect(src).toMatch(/await _requestMeter\.pace\(\);\s*await use\(\);/);
    expect(src).toMatch(/meter\.onPaceWait = \(ms\) => \{[\s\S]*?running = base\.info\(\);[\s\S]*?if \(running\.timeout > 0\) running\.setTimeout\(running\.timeout \+ ms\);/);
    const meter = blankComments(read("e2e/requestMeter.mjs"));
    expect(meter, "every page a metered context opens gets the gate").toMatch(/context\.on\("page", \(page\) => this\.pacePage\(page\)\);/);
  });
});

/**
 * e2e-journeys, Thursdays (runs 50093497848 and 51625658157): the marketplace chain on the `slow` network row, where
 * every backend call is held 3-8 s. Busiest minute 486 and 452 of 400; the four other runs 382 to 400.
 */
describe("a page whose backend calls are held keeps sending after the next gate opens", () => {
  /** Each page asks for 30 things at once, and for the 30 those answers lead to 6 s later, when another page is already open. */
  async function heldLoad(held: boolean) {
    const clock = fakeClock(1_800_000_000_000);
    const meter = new RequestMeter("held").paceTo(400, { prior: {}, learned: { bursts: {}, reserve: 40 }, now: clock.now, sleep: clock.sleep });
    const page = meter.pacePage({ goto: async () => undefined, reload: async () => undefined, context: () => ({ __requestMeterHeld: held }) } as never);
    const late: number[] = [];
    for (let nav = 0; nav < 60; nav++) {
      await (page as { goto: (u: string) => Promise<unknown> }).goto("/jobs");
      for (let r = 0; r < 30; r++) meter.record(URL, "GET", clock.now());
      for (let r = 0; r < 30; r++) late.push(clock.now() + 6_000);
      clock.advance(3_000); // the shortest a call is held (fixtures.ts), so the soonest a screen can be read and left
      while (late.length && late[0] <= clock.now()) meter.record(URL, "GET", late.shift()!);
    }
    return Math.max(...Object.values(meter.minutes));
  }

  it("is over the ceiling when the gate does not know, and under it when it does", async () => {
    expect(PACE_HELD_SHARE).toBeLessThan(1);
    expect(await heldLoad(false)).toBeGreaterThan(400);
    expect(await heldLoad(true)).toBeLessThanOrEqual(400);
  });

  it("the journeys' slow row says so on its context", () => {
    const slow = /network === "slow"\) \{([\s\S]*?)\} else if/.exec(blankComments(read("e2e/journeys/fixtures.ts")))?.[1] ?? "";
    expect(slow).toContain("setTimeout"); // the row that holds the calls
    expect(slow).toMatch(/__requestMeterHeld = true/);
  });
});
