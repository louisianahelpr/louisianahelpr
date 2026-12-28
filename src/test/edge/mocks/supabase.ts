/**
 * Test double for `@supabase/supabase-js` used by the edge functions.
 *
 * Edge functions create up to two clients (anon + service-role). The harness
 * rewrites `npm:@supabase/supabase-js@2` to this module. `createClient()`
 * returns a chainable query builder backed by an in-memory table store, plus
 * an `auth.getUser()` and `rpc()` that tests configure per-scenario.
 *
 * The builder mimics the subset of the PostgREST chain the payment functions
 * actually use: from().select().eq().in().limit().single()/maybeSingle(),
 * from().update(...).eq()...select(), from().insert(...).select().
 */
import { vi } from "vitest";
import { refusedJobStatusMove } from "./jobStatusMoves";

type Row = Record<string, unknown>;

/**
 * Every PostgREST clause this double records, by name.
 *
 * The list used to be `eq | neq | in | or` and everything else — `is`, `lte`,
 * `gte`, `lt`, `gt`, `not`, `ilike` — was a chainable method whose whole body
 * was `return this;`. `npm run vacuity`'s harness preflight measured what that
 * cost: 16 edge functions call `.is()`, 8 call `.lte()`, 8 `.gte()`, 6 `.lt()`,
 * 4 `.gt()`, so any test asserting the PRESENCE or the ABSENCE of one of those
 * clauses was green either way. That is the same hole that made
 * `stalled-completion-reminder`'s `.eq("is_seed", false)` — a sweep scoped so
 * it could never touch the eleven prod rows it was written for — untestable
 * until `readQueries` landed; it just moved one method along.
 *
 * `not` and `ilike` were worse than absent: they recorded themselves AS `neq`
 * and `eq`, so a test reading the record could not tell `.not("x","is",null)`
 * from `.neq("x", null)`, or an `ilike` pattern from an equality scope.
 *
 * Recording is ADDITIVE — the scenario still decides every result by table
 * name, so no existing test changes behaviour; the clauses simply become
 * visible.
 */
type FilterOp =
  | "eq"
  | "neq"
  | "in"
  | "or"
  | "is"
  | "not"
  | "ilike"
  | "lt"
  | "lte"
  | "gt"
  | "gte";

export interface RecordedFilter {
  op: FilterOp;
  column: string;
  value: unknown;
  /** Only `not`, which is `(column, operator, value)` in PostgREST. */
  operator?: string;
}

/** `.order(column, { ascending })`, in the order the chain applied them. */
interface RecordedOrder {
  column: string;
  ascending: boolean;
}

export interface TableResult {
  /** Rows to return for a read (.single / .maybeSingle / awaited select). */
  rows?: Row[];
  /** Error object to return instead of data. */
  error?: { message: string; code?: string } | null;
  /**
   * Per-SELECT overrides, matched on the column list the code passed to
   * `.select(...)`. The first entry whose `includes` string appears in that
   * column list wins; anything unmatched falls through to `rows` / `error`.
   *
   * Needed because a scenario keys results by TABLE NAME alone, and several
   * money paths read the SAME table twice for different reasons — notably
   * `profiles`, which `getHelperFeePercent` reads for
   * `subscription_tier, subscription_expires_at` while the payout code reads
   * it for `stripe_account_id, onboarding_fee_paid`. Failing the whole table
   * cannot distinguish "the tier read failed" (the fee-fallback path under
   * test) from "the helper has no Connect account" (a different branch that
   * aborts before the fee is ever committed).
   *
   * Additive: a scenario that does not set this behaves exactly as before.
   * `alsoIncludes`: further strings that must ALL appear too, for a guard on
   * columns that are not next to each other in the list.
   */
  selectOverrides?: Array<{ includes: string; alsoIncludes?: string[]; result: TableResult }>;
  /**
   * Per-FILTER overrides: the first entry whose column was filtered `eq` to
   * its value wins (checked after `selectOverrides`). For a path that reads one
   * table by two different keys and must find the row by only one of them.
   * Additive: a scenario that does not set this behaves exactly as before.
   */
  eqOverrides?: Array<{ column: string; value: unknown; result: TableResult }>;
  /**
   * The exact row count PostgREST reports for `.select(cols, { count: "exact" })`.
   *
   * OPT-IN ON PURPOSE. Real PostgREST answers the count from a `COUNT(*)` that
   * is NOT subject to `db-max-rows`, which is why `_shared/paginate.ts` uses it
   * as its independent proof that a paged read saw everything: the header on a
   * capped read literally reads `0-999/1619`. Leaving it unset makes the mock
   * return `count: null`, which is how every pre-existing scenario behaved and
   * is what `scanAll` reads as "the server withheld a count" — so those tests
   * are untouched.
   *
   * Set it ABOVE `rows.length` to simulate the truncation this project's cap
   * actually produces: the store hands back the seeded rows while the server
   * insists more exist, which is precisely the shape of a silently short read.
   */
  count?: number;
}

/**
 * Per-test scenario config. `tables` maps a table name to the result its
 * reads resolve to. `updates`/`inserts` capture writes for assertions.
 */
export interface SupabaseScenario {
  /** The verified caller. Confirmed unless `email_confirmed_at` is given (null = unconfirmed, Q837). */
  authUser?: { id: string; email?: string; email_confirmed_at?: string | null } | null;
  /** What auth.getUser answers; `status` 0 or 5xx is the sign-in service being down, 401/403 a refusal. */
  authError?: { message: string; name?: string; status?: number } | null;
  /**
   * auth.admin.getUserById(id) lookups, keyed by user id. Absent id → returns
   * a confirmed user (the common prod case) so callers that only care about
   * email confirmation get the happy path by default; set `email_confirmed_at`
   * to null to simulate an unconfirmed account.
   */
  adminUsers?: Record<string, { email?: string; email_confirmed_at?: string | null } | { error: { message: string } }>;
  /** table name -> read result */
  reads: Record<string, TableResult>;
  /** rpc name -> resolved data */
  rpc: Record<string, unknown>;
  /** rpc name -> error to return instead of data. Fail-closed paths need it. */
  rpcErrors?: Record<string, { message: string; code?: string }>;
  /** Every rpc() call, in order — lets a test assert an RPC was NOT made. */
  rpcCalls?: Array<{ name: string; args: unknown; client?: number }>;
  /**
   * Every createClient(url, key, options) call, in order, WITH the options.
   *
   * The third argument used to be dropped on the floor here, and that blind
   * spot let a real outage ship on 2026-09-05: create-pro-checkout called an
   * `authenticated`-only RPC on a client built from the anon key with no
   * Authorization header, so it ran as `anon`, hit 42501, failed closed, and
   * killed every membership purchase. No source grep could see it and no edge
   * test could either, because the mock could not tell the two clients apart.
   *
   * Recording the options is what makes "which identity did this call run as"
   * an assertable property rather than a code-review hope.
   */
  clients?: Array<{ url: string; key: string; options?: Record<string, unknown> }>;
  /**
   * Captured writes, in order. `filters` records the `eq`/`neq`/`in`/`or` calls that
   * were chained onto the write — the filters themselves are no-ops for
   * matching (the scenario decides the result), but a conditional write's
   * predicate IS the behaviour under test in the money paths, so it has to be
   * assertable.
   */
  writes: Array<{
    table: string;
    op: "insert" | "update" | "delete";
    payload: unknown;
    filters: RecordedFilter[];
    /**
     * The column list passed to the write's trailing `.select(...)`, or null
     * when the write did not end in one.
     *
     * Recorded because the store resolves a result by TABLE NAME and hands back
     * the seeded rows regardless of projection — so a `.select("id")` on a table
     * whose primary key is NOT `id` passes every behavioural assertion here and
     * 400s in production. `stripe_webhook_events` is exactly that table
     * (`event_id TEXT PRIMARY KEY`, no `id` column; verified against prod:
     * `?select=id` → 400, `?select=event_id` → 200), so the projection itself
     * has to be assertable, not just the row count it produces.
     */
    selectCols: string | null;
  }>;
  /**
   * Every READ, in order, with the filters that were chained onto it.
   *
   * Writes have been assertable this way for a while; reads were not, and a
   * read's WHERE clause is sometimes the entire behaviour. The case that forced
   * it (owner, 2026-09-19, pop-up: "Sweep everything, fixtures included"):
   * `stalled-completion-reminder` shipped scoped to `.eq("is_seed", false)`,
   * which made it a sweep that could never touch the eleven prod rows it was
   * written for — all of them fixtures. Nothing in the harness could tell that
   * query from an unscoped one, because filters are no-ops for matching here.
   *
   * EVERY filter clause the builder implements now records here: `eq`, `neq`,
   * `in`, `or`, `is`, `not`, `ilike`, `lt`, `lte`, `gt`, `gte` — each under its
   * OWN op, so `.not("x","is",null)` no longer reads back as a `neq` and an
   * `ilike` pattern no longer reads back as an equality scope. `limit` and
   * `order` record too, in their own fields below, because "did this sweep cap
   * itself at 50 rows" and "did it take the oldest first" are behaviours, not
   * decoration.
   *
   * WHAT STILL DOES NOT RECORD, so nobody assumes more than is true:
   *   - `.range(from, to)`, which is not a filter — it really slices, and a
   *     test asserts it through the rows it gets back;
   *   - `.single()` / `.maybeSingle()` / `.csv()`-style terminators;
   *   - anything the builder does not implement at all. A chain that calls a
   *     method missing from this class throws, which is loud, not silent —
   *     see the `.not` / `.ilike` notes below.
   *   - filters are still NOT used for MATCHING (except `eqOverrides`). The scenario decides the
   *     result by table name, so recording tells you what the code ASKED for,
   *     never what the server would have returned for it.
   *
   * Additive: no existing scenario reads this, and an unused recording changes
   * no result.
   */
  readQueries: Array<{
    table: string;
    cols: string;
    filters: RecordedFilter[];
    /** `.limit(n)`, or null when the read asked for no cap. */
    limit: number | null;
    /** `.order(...)` calls, in chain order. Empty when the read asked for none. */
    order: RecordedOrder[];
  }>;
  /** Optional override: table name -> error to return on write. */
  writeErrors: Record<string, { message: string; code?: string }>;
  /**
   * Optional override: rows returned from a write that ends in .select().
   *
   * Keyed by table name, or by `"<table>:<op>"` (e.g. `"tips:delete"`) when one
   * table is both written and deleted in the same run and only one of them is
   * under test — auto-tip-charge INSERTs the `tips` claim with `.select("id")`
   * and then DELETEs it with `.select("id")`, so a bare `tips` key that forced
   * zero rows would fail the claim insert and the delete would never be
   * reached. The more specific key wins.
   */
  writeSelectRows: Record<string, Row[]>;
  /**
   * Optional, checked FIRST: a result for the one write whose payload matches
   * `when` (money lane, 2026-10-05). `writeErrors` / `writeSelectRows` key on
   * the table, so a run that claims a row (update ... select) and later
   * records the outcome on the same row (update ... select) could not fail
   * only the second write: forcing it failed the claim and the outcome write
   * was never reached. `rows` answers a write ending in `.select()`.
   */
  writeOverrides?: Array<{
    table: string;
    op?: "insert" | "update" | "delete";
    /** `filters`: the WHERE the write chained (so a double can evaluate it, e.g. a claim). */
    when: (payload: Record<string, unknown>, filters: RecordedFilter[]) => boolean;
    rows?: Row[];
    error?: { message: string; code?: string };
  }>;
  /**
   * The Storage double, backed by a REAL key set rather than recorded calls.
   *
   * "Did the object survive?" has to be answered by the same `list()` the
   * function code makes, because the defect class here is a delete that
   * reports success and removes nothing: `remove()` answers
   * `{ data: [], error: null }` when RLS filtered every path out, when the
   * object was already gone, and when the caller was not the owner. A double
   * that only records the call cannot tell those apart from a real delete, so
   * `removeBehaviour: "silent-noop"` is the RLS-filtered delete verbatim.
   *
   * Additive: every pre-existing scenario starts with an empty bucket and the
   * honest `"delete"` behaviour, and no function that never touches storage
   * can observe this at all.
   */
  storage: {
    /** Live objects, as full `<prefix>/<name>` keys. Mutated by upload/remove. */
    objects: Set<string>;
    removeBehaviour: "delete" | "silent-noop";
    /** Forced failures. `null` (the default) means the call succeeds. */
    listError: { message: string } | null;
    uploadError: { message: string } | null;
    /** A forced `remove()` failure (Storage refused the call itself); `null` by default. */
    removeError?: { message: string } | null;
    /** Every `remove()` call, in order — lets a test assert NOTHING was deleted. */
    removeCalls: string[][];
    /** Every accepted `upload()`, in order, with the bytes sent (SEC-03: what reaches storage is what is under test). */
    uploads: Array<{ bucket: string; path: string; body: unknown; opts?: { contentType?: string; upsert?: boolean; cacheControl?: string } }>;
    /** Bytes `download()` answers for a path; without an entry a live object downloads as the small stand-in below. */
    files?: Record<string, Uint8Array>;
  };
}

function freshScenario(): SupabaseScenario {
  return {
    authUser: undefined,
    authError: null,
    reads: {},
    rpc: {
      // `create-payment`'s admin dispute actions and `execute-dispute-split`
      // take a settlement claim before their Stripe step (20260915034822).
      // `{verdict:"claimed"}` is the neutral answer — this caller won the claim
      // — so every scenario that is not ABOUT the race keeps testing what it
      // was written to test. A scenario that IS about the race overrides it
      // with `{verdict:"held_by_release"}` / `{verdict:"held_by_refund"}` /
      // `{verdict:"held_by_split"}`. The token is what the release is keyed on:
      // a `joined` verdict carries none, and frees nothing.
      claim_dispute_settlement: { verdict: "claimed", token: "claim-token-default" },
      // The holder stamps its claim immediately before its first money-moving
      // Stripe call and refuses to make it unless the stamp landed (round 4,
      // M2). `true` is the neutral answer; a scenario about a lost claim sets
      // it to `false`.
      stamp_dispute_settlement_claim: true,
      // Q137 seed boundary: `false` (a real subject) is the neutral answer; a
      // scenario ABOUT a seed subject sets `true` (or a function of the args).
      notification_crosses_seed_boundary: false,
      // Board 141 (Q2326): no agreed come-back is pending on the job, the
      // neutral answer; a scenario ABOUT one sets `true`.
      refund_come_back_pending: false,
      // One wallet (Q2139): the claim keeps the customer it was offered (first
      // writer). A scenario about a lost race returns another id.
      claim_stripe_customer: (a?: unknown) => (a as { p_customer?: string } | undefined)?.p_customer ?? null,
      // auto-tip-charge re-reads the job's state right before each charge
      // (20261019043709). "chargeable" (payment held, no live dispute, no
      // refund) is the neutral answer.
      auto_tip_job_state: "chargeable",
      // Hidden switches that stripe-connect / stripe-idv-start ask (owner
      // 2026-10-23): `payout_setup` and `identity_check` read ON here, so
      // scenarios that are not ABOUT a switch keep testing what they were
      // written to test. Every other key answers nothing (off), as before.
      // stripeConnectPayoutSetupPaused.test.ts and
      // stripeIdvStartIdentityCheckOff.test.ts set them off to prove the refusals.
      feature_enabled_for_user: (a?: unknown) => {
        const key = (a as { p_key?: string } | undefined)?.p_key;
        return key === "payout_setup" || key === "identity_check" ? true : undefined;
      },
      // Payout setup only after a hire (owner 2026-10-25): stripe-connect asks
      // payout_setup_hire_allowed before every setup action. It reads TRUE
      // here so scenarios not ABOUT the hire rule keep testing what they test;
      // src/test/edge/stripeConnectNeedsHire.test.ts sets it false to prove
      // the refusal.
      payout_setup_hire_allowed: true,
      // Current Terms (owner 2026-11-08): the member has accepted them, the
      // neutral answer. src/test/edge/termsNotAcceptedRefused.test.ts sets it
      // false (and an error) to prove the refusals.
      terms_accepted_is_current: true,
    },
    rpcErrors: {},
    rpcCalls: [],
    clients: [],
    writes: [],
    readQueries: [],
    writeErrors: {},
    writeSelectRows: {},
    storage: {
      objects: new Set<string>(),
      removeBehaviour: "delete",
      listError: null,
      uploadError: null,
      removeCalls: [],
      uploads: [],
    },
  };
}

/** The active scenario the harness-created clients consult. */
export let scenario: SupabaseScenario = freshScenario();

export function setScenario(s: SupabaseScenario) {
  scenario = s;
}

export function resetSupabaseMock() {
  scenario = freshScenario();
}

/**
 * Chainable query builder. Filter methods are no-ops for MATCHING — the
 * scenario decides the result by table name — but every one of them RECORDS
 * what the code asked for (see `FilterOp`), and all are chainable and thenable
 * so the function code runs unchanged.
 *
 * The distinction matters when reading an assertion: `readQueries`/`writes`
 * answer "what did this function ask the database for", never "what would the
 * database have answered". `.range()` is the single exception — it really
 * slices, because `_shared/paginate.ts` decides it has reached the end of a
 * table by getting a SHORT page back.
 */
class QueryBuilder implements PromiseLike<{ data: unknown; error: unknown }> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private payload: unknown;
  private endsWithSelect = false;
  /** Column list passed to `.select(...)` on a read — see `selectOverrides`. */
  private cols = "";
  /** Column list passed to a WRITE's trailing `.select(...)`. */
  private writeSelectCols: string | null = null;
  private filters: RecordedFilter[] = [];
  /** `.limit(n)`. Null means the chain asked for no cap. */
  private limitValue: number | null = null;
  /** `.order(column, opts)` calls, in chain order. */
  private orders: RecordedOrder[] = [];
  /** Set by `.select(cols, { count: "exact" })`. */
  private wantsCount = false;
  /** Set by `.select(cols, { head: true })` — a count with no rows. */
  private headOnly = false;
  /** Set by `.range(from, to)`. Null means "no window requested". */
  private window: { from: number; to: number } | null = null;

  constructor(private table: string) {}

  select(_cols?: string, _opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    if (this.op === "select") {
      // Remembered so `selectOverrides` can tell two reads of the same table
      // apart by the columns they asked for.
      this.cols = _cols ?? "";
      // `{ count: "exact" }` asks PostgREST for the true total alongside the
      // (possibly capped) page. `head: true` asks for the count and NO rows.
      if (_opts?.count) this.wantsCount = true;
      if (_opts?.head) this.headOnly = true;
    } else {
      this.endsWithSelect = true;
      // Remembered so a test can assert the PROJECTION, not merely that some
      // rows came back — see `writes[].selectCols`.
      this.writeSelectCols = _cols ?? "";
    }
    return this;
  }
  insert(payload: unknown) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: unknown) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  /**
   * Recorded as an insert. Every ledger path in the codebase upserts on the
   * Stripe object id (`onConflict: "stripe_refund_id"`) so a replayed refund
   * updates one row instead of duplicating it; for assertion purposes the
   * distinction doesn't matter — what a test cares about is the payload that
   * reached the table. The `onConflict` options object is accepted and ignored.
   */
  upsert(payload: unknown, _opts?: unknown) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column?: string, value?: unknown) {
    this.filters.push({ op: "eq", column: column ?? "", value });
    return this;
  }
  neq(column?: string, value?: unknown) {
    this.filters.push({ op: "neq", column: column ?? "", value });
    return this;
  }
  in(column?: string, value?: unknown) {
    this.filters.push({ op: "in", column: column ?? "", value });
    return this;
  }
  /**
   * `.or("a.is.null,a.neq.b")` — RECORDED, not a silent no-op.
   *
   * It used to drop the expression on the floor, which meant a test could not
   * tell an `.or(...)` guard from no guard at all. That is the whole shape of
   * the bug this mock exists to catch: `execute-dispute-split`'s markFailed
   * guarded with `.neq("execution_status","executed")`, which is NULL-blind in
   * SQL and matched zero rows on exactly the disputes it needed to mark. The
   * fix is an `.or()` — and an unrecorded `.or()` is a guard no test can assert.
   */
  or(expression?: string) {
    this.filters.push({ op: "or", column: "", value: expression });
    return this;
  }
  /**
   * `.is(column, value)` — PostgREST's `IS` (null / true / false), and the only
   * correct way to test for NULL. RECORDED, because it is very often the whole
   * scope of a sweep: `.is("reminded_at", null)` is what stops a cron re-sending
   * to everyone it already reminded, and an unrecorded one is a guard no test
   * could assert either way. 16 edge functions call it.
   */
  is(column?: string, value?: unknown) {
    this.filters.push({ op: "is", column: column ?? "", value });
    return this;
  }
  /**
   * `.ilike(column, pattern)` — case-insensitive LIKE. Chainable no-op like its
   * siblings; the scenario decides the result.
   *
   * It was MISSING, and the omission was not inert — it is the same trap
   * `.not()` was. `review-nag-cron`'s duplicate-nag guard is
   * `.eq().eq().ilike("link", "%job=…%").gte()`, so the chain threw
   * `TypeError: … .ilike is not a function` inside the function's own
   * try/catch and the whole run took the error path. The function simply could
   * not be loaded by this harness at all.
   */
  ilike(column?: string, value?: unknown) {
    this.filters.push({ op: "ilike", column: column ?? "", value });
    return this;
  }
  /**
   * `.not(column, operator, value)` — PostgREST's negation. Chainable no-op
   * like its siblings; the scenario decides the result.
   *
   * It was MISSING, and the omission was not inert: any function whose query
   * chain contains `.not(...)` threw `TypeError: … .not is not a function`
   * inside its own try/catch, so the whole run took the error path and the test
   * saw a plausible-looking failure envelope instead of the behaviour it meant
   * to assert. `expire-subscriptions` opens with two `.not()` calls.
   */
  not(column?: string, operator?: string, value?: unknown) {
    this.filters.push({ op: "not", column: column ?? "", value, operator });
    return this;
  }
  /**
   * The range comparators. All four RECORD, for the same reason `.is()` does:
   * a sweep's window IS its behaviour. `auto-release-payment` is only correct
   * because of `.lte("auto_release_at", now)`; a test that could not see that
   * clause could not tell it from a sweep that releases everything, today.
   * Measured callers: 8 `.lte()`, 8 `.gte()`, 6 `.lt()`, 4 `.gt()`.
   */
  lte(column?: string, value?: unknown) {
    this.filters.push({ op: "lte", column: column ?? "", value });
    return this;
  }
  gte(column?: string, value?: unknown) {
    this.filters.push({ op: "gte", column: column ?? "", value });
    return this;
  }
  lt(column?: string, value?: unknown) {
    this.filters.push({ op: "lt", column: column ?? "", value });
    return this;
  }
  gt(column?: string, value?: unknown) {
    this.filters.push({ op: "gt", column: column ?? "", value });
    return this;
  }
  /**
   * `.limit(n)` — recorded, NOT applied. 30 edge functions call it, and the
   * number is load-bearing in both directions: a batch cap that is too low
   * silently leaves a backlog undrained, and one applied to a read the code
   * then treats as the whole table is a silently short answer. The rows the
   * scenario hands back are still the rows it seeded, so a test that wants to
   * exercise truncation seeds fewer rows or sets `count` above `rows.length` —
   * this records the ASK.
   */
  limit(n?: number) {
    this.limitValue = typeof n === "number" ? n : null;
    return this;
  }
  /**
   * `.order(column, { ascending })` — recorded, NOT applied. 16 edge functions
   * call it; "oldest first" is the difference between a drain that clears a
   * backlog and one that starves it.
   */
  order(column?: string, opts?: { ascending?: boolean }) {
    this.orders.push({ column: column ?? "", ascending: opts?.ascending !== false });
    return this;
  }
  /**
   * `.range(from, to)` — PostgREST's inclusive row window, and the ONLY way to
   * read past `db-max-rows`. Implemented as a real slice rather than a
   * chainable no-op: `_shared/paginate.ts` decides it has reached the end of a
   * table when a page comes back SHORTER than it asked for, so a no-op `range`
   * would hand every page the full seeded set and spin the loop to its page
   * ceiling. Slicing makes a paged read terminate here the same way it does
   * against the real server.
   */
  range(from: number, to: number) {
    this.window = { from, to };
    return this;
  }

  private resolveValue(): { data: unknown; error: unknown; count?: number | null } {
    if (this.op === "select") {
      // Recorded before the result is resolved, so a read that errors is still
      // visible to a test asserting what it asked for.
      (scenario.readQueries ??= []).push({
        table: this.table,
        cols: this.cols,
        filters: this.filters,
        limit: this.limitValue,
        order: this.orders,
      });
      const base = scenario.reads[this.table] ?? {};
      const override = base.selectOverrides?.find((o) => this.cols.includes(o.includes) && (o.alsoIncludes ?? []).every((c) => this.cols.includes(c)));
      const eqOverride = override ? undefined
        : base.eqOverrides?.find((o) => this.filters.some((f) => f.op === "eq" && f.column === o.column && f.value === o.value));
      const t = override ? override.result : eqOverride ? eqOverride.result : base;
      if (t.error) return { data: null, error: t.error, count: null };
      const all = t.rows ?? [];
      // Two different count behaviours, and the split is deliberate.
      //
      // A `head: true` count returns no rows, and several already-tested
      // functions (`auto-release-payment`, `review-nag-cron`) branch on it. Its
      // count stays strictly OPT-IN — unset means null, exactly how this mock
      // has always behaved — so those tests are untouched.
      //
      // A PAGED read (`.select(cols, {count:"exact"})` + `.range()`) is
      // different: real PostgREST ALWAYS answers such a request with a total,
      // and `_shared/paginate.ts` now treats a MISSING total as unverifiable
      // rather than complete. Defaulting to the seeded row count models the
      // real server; a test simulating truncation sets `count` ABOVE
      // `rows.length` to say "more exist than I handed you".
      const count = this.wantsCount
        ? (t.count ?? (this.headOnly ? null : all.length))
        : undefined;
      if (this.headOnly) return { data: null, error: null, count };
      const rows = this.window ? all.slice(this.window.from, this.window.to + 1) : all;
      return { data: rows, error: null, count };
    }
    // write
    scenario.writes.push({
      table: this.table,
      op: this.op,
      payload: this.payload,
      filters: this.filters,
      selectCols: this.writeSelectCols,
    });
    const ov = (scenario.writeOverrides ?? []).find((o) =>
      o.table === this.table && (!o.op || o.op === this.op) &&
      o.when((this.payload ?? {}) as Record<string, unknown>, this.filters));
    if (ov) {
      if (ov.error) return { data: null, error: ov.error };
      return { data: this.endsWithSelect ? (ov.rows ?? []) : null, error: null };
    }
    const writeErr = scenario.writeErrors[this.table];
    if (writeErr) return { data: null, error: writeErr };
    // A jobs status move the database refuses the server is refused here too. The status it moves FROM is the one the
    // write pins, else the one seeded job's; unknown (no status seeded, several rows) is left alone.
    if (this.table === "jobs" && this.op === "update") {
      const pinned = this.filters.find((f) => f.op === "eq" && f.column === "status")?.value;
      const seeded = scenario.reads.jobs?.rows;
      const refused = refusedJobStatusMove(
        pinned ?? (seeded?.length === 1 ? seeded[0].status : undefined),
        (this.payload as Record<string, unknown> | null)?.status,
      );
      if (refused) return { data: null, error: refused };
    }
    if (this.endsWithSelect) {
      // Default to "the write matched a row" unless a test explicitly opts
      // into the zero-row case via `scenario.writeSelectRows[table] = []`
      // (see execute-dispute-split.test.ts / stripe-webhook.test.ts) — most
      // scenarios set up `scenario.reads[table]` to assert the row exists and
      // never think about the write-time `.select()` at all, so an empty
      // default here would make every such test spuriously hit the "matched
      // 0 rows" failure path the source code now checks for.
      // `"<table>:<op>"` wins over the bare table name so one table can be
      // written twice in a run with only one of the writes forced to zero rows.
      const override =
        scenario.writeSelectRows[`${this.table}:${this.op}`] ??
        scenario.writeSelectRows[this.table];
      return { data: override ?? [{ id: "mock-matched-row" }], error: null };
    }
    return { data: null, error: null };
  }

  single(): Promise<{ data: unknown; error: unknown }> {
    const v = this.resolveValue();
    if (v.error) return Promise.resolve({ data: null, error: v.error });
    const rows = Array.isArray(v.data) ? v.data : [];
    if (rows.length === 0) {
      return Promise.resolve({
        data: null,
        error: { message: "no rows", code: "PGRST116" },
      });
    }
    return Promise.resolve({ data: rows[0], error: null });
  }

  maybeSingle(): Promise<{ data: unknown; error: unknown }> {
    const v = this.resolveValue();
    if (v.error) return Promise.resolve({ data: null, error: v.error });
    const rows = Array.isArray(v.data) ? v.data : [];
    return Promise.resolve({ data: rows.length ? rows[0] : null, error: null });
  }

  then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.resolveValue()).then(onfulfilled, onrejected);
  }
}

/** The public base the double mints URLs from — matches the real path shape. */
const STORAGE_PUBLIC_BASE = "https://mock.supabase.co/storage/v1/object/public";

/**
 * The subset of the Storage API the edge functions use, over `scenario.storage`.
 *
 * `list()` reports a sub-prefix (`<uid>/portfolio/…`) as ONE entry with a null
 * `id`, exactly as PostgREST's storage API does — that null is what keeps a
 * portfolio image out of range of the avatar sweep, so the double has to
 * reproduce it or the sweep's most important exclusion is untested.
 */
function storageBucket(_bucket: string) {
  const store = () => scenario.storage;
  return {
    upload: async (
      path: string,
      body: unknown,
      opts?: { contentType?: string; upsert?: boolean; cacheControl?: string },
    ) => {
      const s = store();
      if (s.uploadError) return { data: null, error: s.uploadError };
      s.objects.add(path);
      s.uploads.push({ bucket: _bucket, path, body, opts });
      return { data: { path, id: `obj-${path}`, fullPath: `${_bucket}/${path}` }, error: null };
    },
    getPublicUrl: (path: string) => ({
      data: { publicUrl: `${STORAGE_PUBLIC_BASE}/${_bucket}/${path}` },
    }),
    list: async (prefix: string, _opts?: { limit?: number }) => {
      const s = store();
      if (s.listError) return { data: null, error: s.listError };
      const seen = new Set<string>();
      const entries: Array<{ name: string; id: string | null; metadata?: { size: number } }> = [];
      for (const key of s.objects) {
        if (!key.startsWith(`${prefix}/`)) continue;
        const rest = key.slice(prefix.length + 1);
        const slash = rest.indexOf("/");
        const name = slash === -1 ? rest : rest.slice(0, slash);
        if (seen.has(name)) continue;
        seen.add(name);
        const file = slash === -1 ? s.files?.[key] : undefined;
        entries.push({ name, id: slash === -1 ? `obj-${name}` : null, ...(file && { metadata: { size: file.length } }) });
      }
      return { data: entries, error: null };
    },
    // Additive (LEAD-CHECK-SWEEP, declutterCheckSweep.test.ts): a live object downloads as a small JPEG-sized blob;
    // a missing one answers the not-found error the Storage API gives.
    // `.asStream()` answers the same file a piece at a time, as storage-js does (SEC-03: a video is never read whole).
    download: (path: string) => {
      const answer = async () => {
        const s = store();
        if (!s.objects.has(path)) return { data: null, error: { message: "Object not found" } };
        const file = s.files?.[path];
        if (file) return { data: new Blob([file as BlobPart]), error: null };
        return { data: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])]), error: null };
      };
      return Object.assign(answer(), {
        asStream: async () => {
          const { data, error } = await answer();
          return data ? { data: new Response(await data.arrayBuffer()).body, error } : { data, error };
        },
      });
    },
    // Additive (SHO-327, shop-request-photos.test.ts): one-time upload links and short viewing links.
    createSignedUploadUrl: async (path: string) => ({
      data: { path, token: `token-${path}`, signedUrl: `https://mock.supabase.co/upload/${path}` },
      error: null,
    }),
    createSignedUrl: async (path: string, seconds: number) =>
      store().objects.has(path)
        ? { data: { signedUrl: `https://mock.supabase.co/sign/${_bucket}/${path}?s=${seconds}` }, error: null }
        : { data: null, error: { message: "Object not found" } },
    remove: async (paths: string[]) => {
      const s = store();
      s.removeCalls.push(paths);
      if (s.removeError) return { data: null, error: s.removeError };
      // BOTH branches answer `error: null` — that is the whole point.
      if (s.removeBehaviour !== "silent-noop") for (const p of paths) s.objects.delete(p);
      return { data: [], error: null };
    },
  };
}

interface SupabaseClientMock {
  from: (table: string) => QueryBuilder;
  storage: { from: (bucket: string) => ReturnType<typeof storageBucket> };
  auth: {
    getUser: ReturnType<typeof vi.fn>;
    admin: { getUserById: ReturnType<typeof vi.fn> };
  };
  rpc: ReturnType<typeof vi.fn>;
}

/** The constructor the function code calls as `createClient(url, key, options)`. */
export function createClient(
  _url: string,
  _key: string,
  _options?: Record<string, unknown>,
): SupabaseClientMock {
  // Recorded so a test can assert WHICH client an RPC ran on — see `clients`.
  (scenario.clients ??= []).push({ url: _url, key: _key, options: _options });
  const clientIndex = (scenario.clients?.length ?? 1) - 1;
  return {
    from: (table: string) => new QueryBuilder(table),
    storage: { from: (bucket: string) => storageBucket(bucket) },
    auth: {
      getUser: vi.fn(async () => ({
        // A confirmed user unless the test says otherwise, the common prod case
        // (as getUserById below): a gated function refuses an unconfirmed one (Q837).
        data: {
          user: scenario.authUser ? { email_confirmed_at: "2026-01-01T00:00:00.000Z", ...scenario.authUser } : null,
        },
        error: scenario.authError,
      })),
      admin: {
        getUserById: vi.fn(async (id: string) => {
          const entry = scenario.adminUsers?.[id];
          if (entry && "error" in entry) {
            return { data: { user: null }, error: entry.error };
          }
          // Default (unconfigured id): a confirmed user — the common prod case.
          const user = entry ?? { email_confirmed_at: new Date().toISOString() };
          return { data: { user }, error: null };
        }),
      },
    },
    rpc: vi.fn(async (name: string, args?: unknown) => {
      // `client` is the index into scenario.clients — i.e. WHICH client this
      // RPC ran on. Without it, "the RPC was called" and "the RPC was called as
      // the right identity" are the same assertion, and they are not.
      scenario.rpcCalls?.push({ name, args, client: clientIndex });
      const err = scenario.rpcErrors?.[name];
      if (err) return { data: null, error: err };
      // A function value is called with the arguments, so one scenario can
      // answer the SAME rpc differently per call — `restore_gift_card_for_job`
      // is asked to value a gift (p_dry_run: true) and then to mint it
      // (p_dry_run: false), and a single frozen value cannot be both.
      const configured = scenario.rpc[name];
      const data = typeof configured === "function"
        ? (configured as (a?: unknown) => unknown)(args)
        : configured;
      // A function value may answer one call with an error: { __rpcError: { message, code } } (e.g. PGRST202 for an
      // argument the database does not know yet, while other calls to the same rpc succeed).
      if (data && typeof data === "object" && "__rpcError" in (data as Record<string, unknown>)) {
        return { data: null, error: (data as { __rpcError: { message: string; code?: string } }).__rpcError };
      }
      return { data, error: null };
    }),
  };
}
