/**
 * BDQ-04: a phone goes quiet while our server is failing, and comes back quickly.
 *
 * Measured on 2026-12-27 (every Supabase call answered 503): ONE signed-in phone on Home sent about 14 requests a
 * second, for as long as it was watched. Each layer retries by itself: postgrest-js sends a failed read four times,
 * React Query twice, the admin check three times, and every screen that draws its error card and mounts again asks
 * anew. Slowing one of them leaves the others, so the brake is here, under all of them: the one fetch every query,
 * RPC and read of the Supabase client goes through.
 *
 * How it works. TROUBLE_AFTER failures in a row, with no real answer in between, mean the SERVER is in trouble (a
 * gateway's 502 / 503 / 504 / 52x, or no answer at all; never a 4xx, and never a plain 500, which is one broken
 * function). From then on background requests are answered here with a 503, without leaving the phone (503 because
 * postgrest-js asks again after one, so a read held during a short signal drop still loads), and one request at a time is let through after a growing, random wait (about 2, 4, 8, 16, then 30 seconds), so many phones never
 * knock together. The first real answer ends it at once.
 *
 * Never held back: a read within READ_GESTURE_MS of a tap or a key (a person's own "Try again"), any RPC within
 * STEP_GESTURE_MS of one (the last step of "I delivered it" comes after the camera, the upload and the location),
 * table writes, sign-in, uploads and edge functions. A finished upload or edge function counts as a tap: the step after
 * it belongs to the same person. While the server is healthy this only counts; it never waits.
 */

const TROUBLE_AFTER = 3;
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 30_000;
/** A try that has not come back after this long counts as failed, so a hanging server cannot hold the door shut. */
const TRY_TIMEOUT_MS = 10_000;
const READ_GESTURE_MS = 4_000;
const STEP_GESTURE_MS = 60_000;

let failuresInARow = 0;
let waits = 0;
let nextTryAt = 0;
let trying = 0;
let lastGestureAt = -Infinity;
let timer: ReturnType<typeof setTimeout> | null = null;
/** The newest background read that was refused, sent again by the timer so a screen nobody touches recovers too. */
let lastRead: (() => Promise<Response>) | null = null;
const listeners = new Set<() => void>();
let listening = false;

/** True while background requests are being held back. */
export function serverInTrouble(): boolean {
  return waits > 0;
}

/** Calls `cb` each time the server answers again after trouble. Returns the unsubscribe. */
export function onServerBack(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** The person came back to the app, or the connection did: ask now instead of waiting out the rest. */
export function askServerNow(): void {
  if (!serverInTrouble()) return;
  nextTryAt = 0;
  schedule(0);
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const touched = () => {
    lastGestureAt = Date.now();
  };
  // click, not pointerdown: scrolling a page is not asking for anything.
  window.addEventListener("click", touched, true);
  window.addEventListener("keydown", touched, true);
  window.addEventListener("online", askServerNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") askServerNow();
  });
}

function schedule(ms: number) {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // A phone in a pocket asks for nothing; coming back to the app asks at once (listen).
    if (!serverInTrouble() || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
    const read = lastRead;
    if (!read || Date.now() < nextTryAt || trying > Date.now()) return;
    void attempt(read).catch(() => {
      // Not lost: attempt() already counted the failure and set the next wait.
    });
  }, ms);
}

function noteFailure(wasTheTry: boolean) {
  failuresInARow += 1;
  if (serverInTrouble() ? !wasTheTry : failuresInARow < TROUBLE_AFTER) return;
  const wait = Math.min(FIRST_WAIT_MS * 2 ** waits, LONGEST_WAIT_MS) * (0.5 + Math.random());
  waits += 1;
  nextTryAt = Date.now() + wait;
  schedule(wait + 1);
}

function noteAnswer() {
  const wasInTrouble = serverInTrouble();
  failuresInARow = 0;
  waits = 0;
  nextTryAt = 0;
  lastRead = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (wasInTrouble) for (const cb of [...listeners]) cb();
}

/** The gateway or the database is not answering. 520 to 529 are Cloudflare's, in front of Supabase. */
const isServerTrouble = (status: number) => status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 529);

async function send(run: () => Promise<Response>, isTheTry: boolean): Promise<Response> {
  try {
    const res = await run();
    if (isServerTrouble(res.status)) noteFailure(isTheTry);
    else noteAnswer();
    return res;
  } catch (err) {
    // An abort is our own doing (a screen left, a sign-out), and says nothing about the server.
    if (!(err instanceof DOMException && err.name === "AbortError")) noteFailure(isTheTry);
    throw err;
  }
}

/** The one request let through while the server is in trouble. */
async function attempt(run: () => Promise<Response>): Promise<Response> {
  const until = Date.now() + TRY_TIMEOUT_MS;
  trying = until;
  const giveUp = setTimeout(() => {
    if (trying !== until) return;
    trying = 0;
    noteFailure(true);
  }, TRY_TIMEOUT_MS);
  try {
    // A try that comes back after it was given up still ends the trouble when it is an answer.
    return await send(run, true);
  } finally {
    clearTimeout(giveUp);
    if (trying === until) trying = 0;
  }
}

const held = () =>
  new Response(JSON.stringify({ code: "server_unreachable", message: "We can't reach the server right now." }), {
    status: 503,
    headers: { "content-type": "application/json" },
  });

/** Can this request wait? Reads and RPCs (the client cannot tell which of those write); nothing else. */
function isBackground(url: string, method: string): boolean {
  const isRead = method === "GET" || method === "HEAD";
  if (Date.now() - lastGestureAt < (isRead ? READ_GESTURE_MS : STEP_GESTURE_MS)) return false;
  return isRead || url.includes("/rest/v1/rpc/");
}

/** An upload or an edge function that worked is a step a person is in the middle of: what comes next is not background. */
async function outsideTheDatabase(answer: Promise<Response>, url: string, method: string): Promise<Response> {
  const res = await answer;
  const isStep = url.includes("/functions/v1/") || (url.includes("/storage/v1/") && method !== "GET" && method !== "HEAD");
  if (isStep && res.ok) lastGestureAt = Date.now();
  return res;
}

/** Wrap the Supabase client's fetch. A pass-through until the server has failed TROUBLE_AFTER times in a row. */
export function calmInTrouble(fetchImpl: typeof fetch): typeof fetch {
  return (input, init) => {
    listen();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // Only the database's own door counts, both ways: an edge function's 503 is that function's answer, and sign-in
    // answering proves nothing about the database.
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!url.includes("/rest/v1/")) return outsideTheDatabase(fetchImpl(input, init), url, method);
    const run = () => fetchImpl(input, init);
    const isRead = method === "GET" || method === "HEAD";
    // Its screen may be gone by the time it is sent again, so without that screen's abort signal.
    if (isRead && !(input instanceof Request)) lastRead = () => fetchImpl(input, { ...init, signal: undefined });
    if (!serverInTrouble() || !isBackground(url, method)) return send(run, false);
    if (Date.now() >= nextTryAt && trying <= Date.now()) return attempt(run);
    return Promise.resolve(held());
  };
}

/** Tests only: a healthy server and no history. */
export function resetServerTroubleForTests(): void {
  noteAnswer();
  listeners.clear();
  trying = 0;
  lastGestureAt = -Infinity;
}
