#!/usr/bin/env node
/**
 * DEC-104: two REAL connections race for one Declutter item, on the current migrations.
 *
 * Runs nightly in .github/workflows/race-runner.yml, after replay-migrations.sh has replayed every migration into a
 * throwaway Supabase Postgres. It replaces the hand-run proof on the frozen Oct 14 harness (scripts/declutter/
 * race-accept.mjs) for the take paths, and covers the paths added since:
 *
 *   A  the seller accepts two buyers' offers at once (two tabs)
 *   B  two buyers press Buy now at once
 *   C  the seller accepts an offer while another buyer presses Buy now
 *   I  an offer that is accepted by itself (automatic offers) vs Buy now
 *   J  the seller answers a bundle vs accepts another buyer's offer on an item in it
 *   K  a trade is accepted vs Buy now on the item the trade is for
 *   L  the seller's offer to savers vs one saver's own offer
 *
 * How a round is forced: the runner holds the item's row lock, sends both calls, waits until BOTH backends are
 * blocked on a lock (pg_stat_activity), then lets go. Which call queues first alternates, so each order is run.
 *
 * A round is BAD when the item ends with anything but exactly one in_cart line (races A-K), when a buyer ends with
 * anything but exactly one open offer (race L), or when the loser is not told so by its own name (LOSER below).
 * The run also fails when a round never contended, or when a CONTROL fails: each call, run alone, must land.
 *
 *   ROUNDS=20 PGHOST=localhost PGUSER=postgres PGPASSWORD=... PGDATABASE=postgres node declutter-race-runner.mjs
 */
import { randomUUID } from "node:crypto";
import pg from "pg";

const HOST = process.env.PGHOST ?? "";
if (!["localhost", "127.0.0.1"].includes(HOST)) {
  console.error(`declutter-race-runner: refusing to run against '${HOST}'. It writes fixtures, so only a throwaway localhost Postgres.`);
  process.exit(2);
}
const ROUNDS = Number(process.env.ROUNDS ?? 20);
if (!Number.isInteger(ROUNDS) || ROUNDS < 2) {
  console.error("declutter-race-runner: ROUNDS must be a whole number of at least 2 (one per queue order).");
  process.exit(2);
}
const PRICE = 10_000;
const OFFER = 8_000;

const connect = async () => {
  const c = new pg.Client();
  await c.connect();
  return c;
};
const admin = await connect();
const connA = await connect();
const connB = await connect();
const conns = [connA, connB];
const one = async (c, sql, args) => (await c.query(sql, args)).rows[0];

/** Point a session at a member, as the app's own calls arrive (role authenticated, both claim spellings). */
async function actAs(c, uid) {
  await c.query("RESET ROLE");
  await c.query(
    "SELECT set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false), set_config('request.jwt.claim.role', 'authenticated', false)",
    [JSON.stringify({ sub: uid, role: "authenticated" }), uid],
  );
  await c.query("SET ROLE authenticated");
}
/** One RPC as `uid`; setup steps use it too, so an offer or a trade is made the way a member makes it. */
async function call(c, uid, sql, args) {
  await actAs(c, uid);
  return Object.values(await one(c, sql, args))[0];
}

async function member(who) {
  const id = randomUUID();
  // seed-policy: not prod — the throwaway localhost Postgres race-runner.yml boots (this file refuses a non-localhost PGHOST)
  await admin.query("INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `race-${who}-${id}@helpr.test`]);
  await admin.query(
    `UPDATE public.profiles
        SET full_name = $2, email_verified = true, stripe_account_id = $3, stripe_payouts_enabled = true,
            stripe_identity_verified = true, idv_status = 'verified', terms_version_accepted = public.current_terms_version()
      WHERE user_id = $1`,
    [id, `Race ${who}`, `acct_ci_race_${id.replace(/-/g, "")}`],
  );
  await admin.query(
    "INSERT INTO public.declutter_buyer_cards (user_id, stripe_customer_id, payment_method_id, brand, last4) VALUES ($1, $2, $3, 'visa', '4242')",
    [id, `cus_race_${id}`, `pm_race_${id}`],
  );
  return id;
}

async function liveItem(seller, { autoOffers = false } = {}) {
  const id = randomUUID();
  // seed-policy: not prod — the throwaway localhost Postgres race-runner.yml boots (this file refuses a non-localhost PGHOST)
  await admin.query(
    `INSERT INTO public.declutter_items (id, seller_id, status, title, description, category, condition_stars, delivery_size, sale_mode,
                                         price_cents, current_price_cents, area_label, area_lat, area_lng, live_at, submitted_at, admin_approved_at, accepts_trades)
     VALUES ($1, $2, 'live', 'Race dresser', 'declutter-race-runner.mjs fixture', 'furniture', 4, 'large', 'offers',
             $3, $3, 'Lafayette', 30.2, -92.0, now(), now(), now(), true)`,
    [id, seller, PRICE],
  );
  // seed-policy: not prod — the throwaway localhost Postgres race-runner.yml boots (this file refuses a non-localhost PGHOST)
  await admin.query(
    `INSERT INTO public.declutter_item_private (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng, auto_offers)
     VALUES ($1, $2, 6000, 'Test Address', 30.2, -92.0, $3)`,
    [id, seller, autoOffers],
  );
  return id;
}

// ── the calls the app makes ───────────────────────────────────────────────
const buyNow = (uid, item) => ({ uid, sql: "SELECT public.declutter_buy_now($1, $2)", args: [item, PRICE] });
const makeOffer = (uid, item) => ({ uid, sql: "SELECT public.declutter_make_offer($1, $2)", args: [item, OFFER] });
const accept = (uid, offer) => ({ uid, sql: "SELECT public.declutter_respond_offer($1, 'accept', NULL)", args: [offer] });
const run = (c, m) => call(c, m.uid, m.sql, m.args);

const RACES = {
  A: {
    name: "two offers accepted at once",
    async setup() {
      const [seller, b1, b2] = [await member("seller"), await member("buyer"), await member("buyer2")];
      const item = await liveItem(seller);
      const [o1, o2] = [await run(connA, makeOffer(b1, item)), await run(connA, makeOffer(b2, item))];
      return { item, a: accept(seller, o1), b: accept(seller, o2) };
    },
  },
  B: {
    name: "Buy now vs Buy now",
    async setup() {
      const item = await liveItem(await member("seller"));
      return { item, a: buyNow(await member("buyer"), item), b: buyNow(await member("buyer2"), item) };
    },
  },
  C: {
    name: "offer accepted vs Buy now",
    async setup() {
      const seller = await member("seller");
      const item = await liveItem(seller);
      const offer = await run(connA, makeOffer(await member("buyer"), item));
      return { item, a: accept(seller, offer), b: buyNow(await member("buyer2"), item) };
    },
  },
  I: {
    name: "automatic accept vs Buy now",
    async setup() {
      const item = await liveItem(await member("seller"), { autoOffers: true });
      return { item, a: makeOffer(await member("buyer"), item), b: buyNow(await member("buyer2"), item) };
    },
  },
  J: {
    name: "bundle answered vs offer accepted",
    async setup() {
      const [seller, bundler, b2] = [await member("seller"), await member("buyer"), await member("buyer2")];
      const [item, other] = [await liveItem(seller), await liveItem(seller)];
      const req = await call(connA, bundler, "SELECT public.declutter_request_bundle($1::uuid[])", [[item, other]]);
      const offer = await run(connA, makeOffer(b2, item));
      return {
        item,
        a: {
          uid: seller, sql: "SELECT public.declutter_answer_bundle($1, NULL)", args: [req],
          // A bundle that lost one item still sells the rest: it says so by count and by name, never by an error.
          async lost(value) {
            const row = await one(admin, "SELECT outcome FROM public.declutter_bundle_request_items WHERE request_id = $1 AND item_id = $2", [req, item]);
            const kept = await one(admin, "SELECT count(*)::int AS n FROM public.declutter_cart_items WHERE item_id = $1 AND buyer_id = $2 AND status = 'in_cart'", [other, bundler]);
            return value === 1 && row?.outcome === "unavailable" && kept.n === 1;
          },
          won: (value) => value === 2,
        },
        b: accept(seller, offer),
      };
    },
  },
  K: {
    name: "trade accepted vs Buy now",
    async setup() {
      const [seller, trader] = [await member("seller"), await member("buyer")];
      const [item, mine] = [await liveItem(seller), await liveItem(trader)];
      const swap = await call(connA, trader, "SELECT public.declutter_offer_swap($1, $2)", [item, mine]);
      return {
        item, both: mine,
        a: { uid: seller, sql: "SELECT public.declutter_respond_swap($1, 'accept')", args: [swap] },
        b: buyNow(await member("buyer2"), item),
      };
    },
  },
  L: {
    name: "offer to savers vs a saver's own offer",
    async setup() {
      const [seller, saver] = [await member("seller"), await member("buyer")];
      const item = await liveItem(seller);
      await admin.query("INSERT INTO public.declutter_watchlist (user_id, item_id) VALUES ($1, $2)", [saver, item]);
      return {
        item, saver,
        a: { uid: seller, sql: "SELECT public.declutter_send_saver_offer($1, NULL, $2)", args: [item, 9000] },
        b: makeOffer(saver, item),
      };
    },
  },
};
/** What the later call is allowed to say. Anything else means the round broke for another reason. */
const LOSER = {
  A: ["item_not_available", "offer_not_open"],
  B: ["item_not_available"],
  C: ["item_not_available", "offer_not_open"],
  I: ["item_not_available"],
  J: ["item_not_available", "offer_not_open"],
  K: ["item_not_available", "swap_not_open"],
  L: ["no_savers", "offer_already_open"],
};

const lines = async (item) => (await one(admin, "SELECT count(*)::int AS n FROM public.declutter_cart_items WHERE item_id = $1 AND status = 'in_cart'", [item])).n;
const openOffers = async (item, buyer) =>
  (await one(admin, "SELECT count(*)::int AS n FROM public.declutter_offers WHERE item_id = $1 AND buyer_id = $2 AND status = 'open'", [item, buyer])).n;
const landed = async (race, f) => (race === "L" ? openOffers(f.item, f.saver) : lines(f.item));
const say = (e) => [e.message, e.hint, e.where?.split("\n")[0]].filter(Boolean).join(" | ");

/** Each call alone on a fresh fixture: it must land, or no round of this race proves anything. */
async function control(race) {
  for (const side of ["a", "b"]) {
    const f = await RACES[race].setup();
    try {
      await run(connA, f[side]);
    } catch (e) {
      throw new Error(`CONTROL FAILED: side ${side} alone was refused: ${say(e)}`);
    }
    const n = await landed(race, f);
    if (n !== 1) throw new Error(`CONTROL FAILED: side ${side} alone left ${n}, wanted 1`);
  }
}

async function blocked() {
  const { n } = await one(admin, "SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = ANY($1) AND wait_event_type = 'Lock'", [conns.map((c) => c.processID)]);
  return n;
}
async function waitFor(count) {
  for (let i = 0; i < 200; i++) {
    if ((await blocked()) >= count) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}

async function round(race, i) {
  const f = await RACES[race].setup();
  await actAs(connA, f.a.uid);
  await actAs(connB, f.b.uid);
  const sides = [{ c: connA, m: f.a }, { c: connB, m: f.b }];
  const order = i % 2 ? [0, 1] : [1, 0];
  const settled = [];
  let contended;
  await admin.query("BEGIN");
  try {
    await admin.query("SELECT 1 FROM public.declutter_items WHERE id = $1 FOR UPDATE", [f.item]);
    for (const [k, s] of order.entries()) {
      settled[s] = sides[s].c.query(sides[s].m.sql, sides[s].m.args).then((r) => ({ value: Object.values(r.rows[0])[0] }), (error) => ({ error }));
      contended = await waitFor(k + 1);
    }
  } finally {
    await admin.query("COMMIT");
  }
  const got = await Promise.all(settled);

  const problems = [];
  const n = await landed(race, f);
  if (n !== 1) problems.push(`${n} ${race === "L" ? "open offers for the saver" : "in_cart lines on the item"}, wanted 1`);
  // A lost trade must not have sold the other half; a won one sells both.
  if (f.both && (await lines(f.both)) !== (got[0].error ? 0 : 1)) problems.push("the traded item does not match the trade's outcome");
  let wins = 0;
  const words = [];
  for (const [s, m] of [f.a, f.b].entries()) {
    const { value, error } = got[s];
    if (error) {
      const name = LOSER[race].find((w) => error.message === w);
      words.push(name ?? "refused");
      if (!name) problems.push(`refused for another reason: ${say(error)}`);
    } else if (m.won && !m.won(value)) {
      words.push("told");
      if (!(await m.lost(value))) problems.push(`returned ${value} without naming the item it lost`);
    } else {
      words.push("won");
      wins++;
    }
  }
  if (wins !== 1) problems.push(`${wins} calls were told they won`);
  return { contended, problems, words: `${words[0]}/${words[1]}`, first: order[0] ? "b" : "a" };
}

// The replay leaves the feature as a fresh database has it; prod has it on for everyone.
await admin.query("UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter' OR key LIKE 'declutter\\_%'");

let failed = false;
for (const [race, { name }] of Object.entries(RACES)) {
  try {
    await control(race);
    console.log(`race ${race} (${name}) CONTROL ok: each call lands when run alone`);
    let bad = 0;
    let notRaced = 0;
    const seen = {};
    for (let i = 1; i <= ROUNDS; i++) {
      const r = await round(race, i);
      seen[`${r.first} first: ${r.words}`] = (seen[`${r.first} first: ${r.words}`] ?? 0) + 1;
      if (!r.contended) notRaced++;
      if (r.problems.length) {
        bad++;
        console.log(`race ${race} round ${i} BAD: ${r.problems.join("; ")}`);
      }
    }
    console.log(`== race ${race} (${name}): BAD ${bad}/${ROUNDS}; not-raced ${notRaced}; ${Object.entries(seen).map(([k, v]) => `${k} x${v}`).join(", ")}`);
    if (bad || notRaced) {
      failed = true;
      console.error(`::error::Declutter race ${race} (${name}): ${bad} bad round(s), ${notRaced} round(s) where both calls were never waiting at once`);
    }
  } catch (e) {
    failed = true;
    console.error(`::error::Declutter race ${race} (${name}): ${say(e)}`);
  }
}
for (const c of [admin, ...conns]) await c.end();
process.exit(failed ? 1 : 0);
