/// <reference types="node" />
/**
 * Edge-function test harness.
 *
 * Supabase edge functions run under Deno: they import from `https://deno.land`,
 * `https://esm.sh`, and `npm:` specifiers, use the `Deno` global, and call
 * `serve(handler)` at module scope. None of that runs under vitest/jsdom
 * directly.
 *
 * This harness makes them testable WITHOUT modifying production source
 * (the test task is strictly additive):
 *
 *   1. Read the function's `index.ts` from `supabase/functions/<name>/`, then
 *      follow its LOCAL relative imports (`./context.ts`, `../constants.ts`,
 *      `./handlers/*.ts`) breadth-first so a multi-file function is bundled in
 *      full — not just its entry point.
 *   2. For each module, rewrite its Deno/npm/esm imports to point at the local
 *      mock modules in `./mocks/`, rewrite `_shared/*` imports likewise (at any
 *      `../` depth), and rewrite each intra-function local specifier to the
 *      flat `.gen.ts` sibling that module was emitted as.
 *   3. Write every rewritten module to a temp `.gen.ts` file in GEN_DIR (a
 *      git-ignored dot-dir at the repo root, outside every source walker) so
 *      vitest's own TypeScript transform compiles it; `./mocks/*` and REAL
 *      `_shared` specifiers are absolutised so they resolve from there.
 *   4. Dynamically `import()` the ENTRY temp module (its static imports pull in
 *      the rest of the graph). A mock `serve()` (injected via the rewrite)
 *      captures the request handler.
 *   5. Hand the test a `fetch`-style callable plus the env + mocks.
 *
 * The function's REAL branching logic (auth checks, ownership checks, charge /
 * release / revision / refund branches, signature handling) runs unchanged —
 * only its external dependencies are swapped for inspectable doubles.
 */
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { EDGE_GEN_DIR_NAME } from "./evictGenModules";

/** This file's own directory — `import.meta.url` is portable under vitest. */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../..");
/**
 * Where the rewritten modules are written. NOT this directory: ~25 registry
 * tests walk `src/` with readdir+readFile, and a `.gen.ts` that exists for
 * the few ms between write and `rmSync` is listed by one of them and gone by
 * the time it is read — ENOENT, and a red CI on whichever walker lost the
 * race that run (three different ones in one night). Nothing walks the repo
 * root, so a git-ignored dot-dir there is outside every scanner. Every
 * specifier the rewrite emits is absolutised in `absolutiseSpecifiers`, so
 * the files resolve `./mocks/*` and the REAL `_shared` modules from anywhere.
 */
const GEN_DIR = join(REPO_ROOT, EDGE_GEN_DIR_NAME);
const FUNCTIONS_DIR = join(REPO_ROOT, "supabase", "functions");

/** Mock-module specifiers, resolved relative to a `.gen.ts` in THIS dir. */
const MOCK = {
  stripe: "./mocks/stripe.ts",
  supabase: "./mocks/supabase.ts",
  shared: "./mocks/shared.ts",
  deno: "./mocks/deno-runtime.ts",
  email: "./mocks/email.ts",
};

/**
 * Rewrites an edge-function module's EXTERNAL imports (Deno/npm/esm/`_shared`)
 * to the test doubles. Intra-function local imports are handled separately by
 * the bundler in `loadEdgeFunction`. `type`-only variants (`import type Stripe`,
 * `import type { SupabaseClient }`) are matched too — they're erased by the TS
 * transform, but rewriting keeps their specifiers resolvable and consistent.
 */
function rewriteExternalImports(src: string): string {
  let out = src;

  // Stripe: `import Stripe from "https://esm.sh/stripe@..."`
  // (also the `import type Stripe from ...` form used by context + handlers).
  out = out.replace(
    /import\s+(type\s+)?Stripe\s+from\s+["']https:\/\/esm\.sh\/stripe@[^"']+["'];?/g,
    `import $1Stripe from "${MOCK.stripe}";`,
  );

  // supabase-js: `import { createClient } from "npm:@supabase/supabase-js@2"`
  // (also `import type { SupabaseClient } from ...`).
  out = out.replace(
    /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']npm:@supabase\/supabase-js@[^"']+["'];?/g,
    `import $1{$2} from "${MOCK.supabase}";`,
  );

  // supabase-js via esm.sh: `import { createClient } from
  // "https://esm.sh/@supabase/supabase-js@2"` (also `@2.99.0`). Functions are
  // split roughly half and half between this form and the `npm:` form above —
  // verification-webhook uses esm.sh (daily-match-digest did, until Q1657) — and without this
  // rule their `createClient` resolved to the REAL library, which then tried to
  // reach the network instead of the in-memory table store.
  out = out.replace(
    /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']https:\/\/esm\.sh\/@supabase\/supabase-js@[^"']+["'];?/g,
    `import $1{$2} from "${MOCK.supabase}";`,
  );

  // serve: `import { serve } from "https://deno.land/std@.../http/server.ts"`
  // Drop the import entirely — `serve` is provided as a harness global below.
  out = out.replace(
    /import\s+\{\s*serve\s*\}\s+from\s+["']https:\/\/deno\.land\/[^"']+["'];?/g,
    "",
  );

  // serve (BR-024): every function now imports `serve` from
  // `_shared/buildStamp.ts`, which wraps Deno.serve to answer the deploy build
  // probe before the handler. Drop it the same way: the handler under test is
  // the function's own, and the wrapper is tested in edgeBuildStamp.test.ts.
  out = out.replace(
    /import\s+\{\s*serve\s*\}\s+from\s+["'](?:\.\.\/)+_shared\/buildStamp\.ts["'];?/g,
    "",
  );

  // Shared helpers: `_shared/rate-limit.ts`, `_shared/slack-alerts.ts`,
  // `_shared/cors.ts`, `_shared/appUrl.ts`, `_shared/giftCardEmail.ts` — at ANY
  // `../` depth (index.ts uses `../_shared/...`; nested handlers use
  // `../../_shared/...`). giftCardEmail does network I/O (Resend), so it's
  // mocked network-free like slack-alerts rather than pointed at the real file.
  // opsAlertLedger (the ops alert ledger RPC) is mocked the same way.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(rate-limit|slack-alerts|cors|appUrl|giftCardEmail|opsAlertLedger|under13)\.ts["'];?/g,
    `import {$1} from "${MOCK.shared}";`,
  );
  // Q1803: `_shared/under13Age.ts` has ZERO imports (the ruling's sentence and
  // the under-13 test), so it points at the REAL module; `_shared/under13.ts`
  // (the deletion, through accountPurge) is mocked above in mocks/shared.ts.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/under13Age\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/under13Age.ts";`,
  );

  // Tiered fee resolver: `_shared/helperFees.ts` is pure TypeScript (it takes
  // the Supabase client as a param and has no Deno/remote imports), so point
  // the generated file at the REAL module — relative to a `.gen.ts` in THIS
  // dir (src/test/edge) — instead of a mock. The live ladder logic stays under
  // test; with no subscription row in the mocked client it falls back to the
  // caller's prior fee, so existing fee assertions hold unchanged. Matched at
  // any `../` depth for parity with the block above.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/helperFees\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/helperFees.ts";`,
  );

  // Confirm links (admin-resend-verification, owner 2026-10-27): `_shared/confirmLink.ts`
  // has ZERO imports, so point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/confirmLink\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/confirmLink.ts";`,
  );

  // SEC-05: `_shared/twoStepUser.ts` (who is calling, and did they give their two-step code) imports only the pure
  // recentSignIn.ts by relative path and reads through the client it is handed, so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/twoStepUser\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/twoStepUser.ts";`,
  );

  // Q2079: `_shared/rpcNotDeployed.ts` has ZERO imports (one predicate), so
  // point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/rpcNotDeployed\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/rpcNotDeployed.ts";`,
  );

  // GRO-19: `_shared/emailLinkSource.ts` has ZERO imports (it adds the email's name to our own links), so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/emailLinkSource\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/emailLinkSource.ts";`,
  );

  // FTU-1663: `_shared/disputeDecisionNotice.ts` has ZERO imports (the decision link and sentence), so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/disputeDecisionNotice\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/disputeDecisionNotice.ts";`,
  );

  // F260q: `_shared/noticeEs.ts` has ZERO imports (the Spanish notice shapes), so
  // point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/noticeEs\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/noticeEs.ts";`,
  );

  // Messages audit (12-27): `_shared/messageAlert.ts` has ZERO imports (whose words an alert carries), so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/messageAlert\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/messageAlert.ts";`,
  );

  // JOB-379: `_shared/tipLeftToSend.ts` has only a type import (it reads through the Stripe client it is handed),
  // so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/tipLeftToSend\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/tipLeftToSend.ts";`,
  );
  // FTU-0747: `_shared/idCheckDoneNext.ts` has ZERO imports (it reads through the
  // supabase client it is handed), so point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/idCheckDoneNext\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/idCheckDoneNext.ts";`,
  );

  // F466/F502: `_shared/strikeRule.ts` has ZERO imports (one wording constant), so
  // point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/strikeRule\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/strikeRule.ts";`,
  );

  // FTU-1649: `_shared/accountReopenedNotice.ts` has ZERO imports (the one "account open again" notice's words), so
  // point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/accountReopenedNotice\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/accountReopenedNotice.ts";`,
  );

  // Q1918 + Q2148 (2): `_shared/salesTaxAdjustment.ts` imports only
  // `./caughtMessage.ts` (the caller passes its ops-alert poster), so the REAL
  // ledger writer runs against the mocked client.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/salesTaxAdjustment\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/salesTaxAdjustment.ts";`,
  );

  // 12-27: `_shared/stripeCustomerEmail.ts` imports only caughtMessage and the pure
  // stripeRefusal; the database and Stripe are passed in, so the REAL module runs.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeCustomerEmail\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeCustomerEmail.ts";`,
  );
  // Q2089: `_shared/signupRepeat.ts` imports only `./caughtMessage.ts` (no
  // network at import), so the REAL repeat reads run against the mocked client.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/signupRepeat\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/signupRepeat.ts";`,
  );

  // Guest support tickets: `_shared/supportGuest.ts` has ZERO imports, so point
  // at the REAL module and the writer and reader stay under test together.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/supportGuest\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/supportGuest.ts";`,
  );

  // CMP-4 instant book: `_shared/instantBookSweep.ts` has only a type import
  // (its database, capture, pager and refund are injected), so point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/instantBookSweep\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/instantBookSweep.ts";`,
  );
  // CMP-4 instant book refund: `_shared/instantBookRefund.ts` imports only the
  // pure stripeRefusal.ts by `./` (Stripe, the database and the pager are
  // injected), so the REAL module serves cardHold.ts's refundInstantBookingWith.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/instantBookRefund\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/instantBookRefund.ts";`,
  );

  // 25 Days sponsor sign-up (owner 2026-11-09): `_shared/sponsorSignup.ts` imports only the pure giveawayClock.ts by
  // `./` (the one validator the page and the function share), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/sponsorSignup\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/sponsorSignup.ts";`,
  );

  // "First L." (Q2292): `_shared/memberDisplayName.ts` has ZERO imports, so
  // point at the REAL module and the name rule stays under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/memberDisplayName\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/memberDisplayName.ts";`,
  );

  // FTU-0442: `_shared/reviewNagCopy.ts` (the review reminders' words) has ZERO imports: the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/reviewNagCopy\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/reviewNagCopy.ts";`,
  );

  // PayPal (Q2525): `_shared/payments/{paypalClient,registry,paypalWebhookVerify}.ts`
  // import only their siblings and `../caughtMessage.ts` (no network at import),
  // so point at the REAL modules; a test stubs global fetch for PayPal's API.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payments\/(paypalClient|registry|paypalWebhookVerify)\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payments/$2.ts";`,
  );

  // Jobs flat fee (roadmap F3): `_shared/helprFlatFee.ts` has ZERO imports
  // (constants and pure functions), so the generated file points at the REAL
  // module and the flat-fee arithmetic stays under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/helprFlatFee\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/helprFlatFee.ts";`,
  );

  // Q2116: `_shared/quoteJobPayable.ts` imports only `./cancellationFee.ts` (no Deno imports), so the generated
  // file points at the REAL module and create-payment's quote-checkout refusal stays under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/quoteJobPayable\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/quoteJobPayable.ts";`,
  );

  // Jobs poster fee (owner 2026-10-18): `_shared/posterJobFee.ts` has ZERO
  // imports, so the generated file points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/posterJobFee\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/posterJobFee.ts";`,
  );

  // Job checkout payment methods + fee-model decision (owner 2026-10-18):
  // `_shared/jobCheckout.ts` has ZERO imports, so point at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/jobCheckout\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/jobCheckout.ts";`,
  );

  // Client-safe errors: `_shared/publicError.ts` has ZERO imports (a class and
  // a pure function). Point at the real module so the tests exercise the real
  // PublicError / publicErrorMessage split (create-payment, 2026-09-23).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/publicError\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/publicError.ts";`,
  );

  // Claude caller (owner 2026-10-22): `_shared/claudeMessages.ts` has ZERO
  // imports and calls the global fetch, which the tests stub. Point at the
  // real module so the tests see the real request it sends.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/claudeMessages\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/claudeMessages.ts";`,
  );

  // Support AI (B70, train 7): `_shared/helpKnowledge.ts` (one generated string constant) and `_shared/supportAi.ts`
  // (prompts, schemas, sanitizers) have ZERO imports, so point at the real modules.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(helpKnowledge|supportAi)\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/$2.ts";`,
  );

  // Confirmed-email gate (Q837): `_shared/requireConfirmedEmail.ts` has ZERO
  // imports. Point at the real module so every gated function's tests run the
  // real refusal rule against the mock's user.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/requireConfirmedEmail\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/requireConfirmedEmail.ts";`,
  );

  // Current-Terms gate (owner 2026-11-08): `_shared/requireCurrentTerms.ts` has
  // ZERO imports. The real module, so gated functions run the real refusal
  // against the mock's `terms_accepted_is_current` answer (true by default).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/requireCurrentTerms\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/requireCurrentTerms.ts";`,
  );

  // Hidden feature switch (Declutter): `_shared/featureSwitch.ts` imports only
  // caughtMessage, so the REAL fail-closed gate serves; the decision itself is
  // the `feature_enabled_for_user` rpc the scenario answers.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/featureSwitch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/featureSwitch.ts";`,
  );

  // Payout setup pause (owner 2026-10-23): `_shared/payoutSetupPause.ts`
  // imports only featureSwitch.ts (real, above), so the REAL refusal serves; the
  // decision is the `feature_enabled_for_user` rpc the scenario answers.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutSetupPause\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutSetupPause.ts";`,
  );

  // FTU-0585: `_shared/supportReceipt.ts` has ZERO imports (the receipt's fixed words), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/supportReceipt\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/supportReceipt.ts";`,
  );

  // FTU-0575: `_shared/greetingFirstName.ts` has ZERO imports (first word of a name), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/greetingFirstName\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/greetingFirstName.ts";`,
  );

  // FTU-1676: `_shared/greetingName.ts` has ZERO imports (the email greeting's first name), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/greetingName\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/greetingName.ts";`,
  );

  // Payout setup reminders (owner 2026-10-25): `_shared/payoutSetupReminder.ts`
  // has ZERO imports (the words), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutSetupReminder\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutSetupReminder.ts";`,
  );

  // Payout setup only after a hire (owner 2026-10-25): `_shared/payoutSetupHire.ts`
  // imports only caughtMessage, so the REAL fail-closed refusal serves; the decision is
  // the `payout_setup_hire_allowed` rpc the scenario answers.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutSetupHire\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutSetupHire.ts";`,
  );

  // geocode-address (2026-10-30): the REAL lookup; it imports only ./addressMatch.ts, which has no imports.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/geocodeAddressPoint\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/geocodeAddressPoint.ts";`,
  );
  // Drop-off geocoder (Declutter slice 5): `_shared/geocodeDropoff.ts` has ZERO
  // imports and calls the global `fetch` at call time, so the REAL module serves
  // and each test stubs fetch (Nominatim is never reached).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/geocodeDropoff\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/geocodeDropoff.ts";`,
  );
  // FTU-1761: `_shared/paidCheckoutLines.ts` has no imports, so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/paidCheckoutLines\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/paidCheckoutLines.ts";`,
  );
  // Apple routes (Q1930): `_shared/appleRoutes.ts` imports only a TYPE (erased) and calls the `fetch` it is handed,
  // so the REAL module serves; with no MapKit key in tests it never asks Apple.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/appleRoutes\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/appleRoutes.ts";`,
  );

  // MapKit signer (Q2413): `_shared/mapkitJwt.ts` has ZERO imports (WebCrypto only), so the REAL
  // signer serves mapkit-token and the delivery quote's Apple Maps lookup.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/mapkitJwt\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/mapkitJwt.ts";`,
  );

  // Q2440: `_shared/heldReason.ts` has ZERO imports (the client is a parameter), so the REAL
  // conditional write serves void-cancelled-payments and the walked crewBlockFees.ts.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/heldReason\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/heldReason.ts";`,
  );

  // One wallet: `_shared/stripeCustomer.ts` has ZERO imports (it takes the
  // service-role client and the Stripe client as arguments), so the REAL
  // resolver runs against the supabase and Stripe doubles.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeCustomer\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeCustomer.ts";`,
  );

  // JOB-108: `_shared/walletCards.ts` imports only a TYPE, so the REAL card choice runs against the doubles.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/walletCards\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/walletCards.ts";`,
  );

  // Q1816: `_shared/savedCardLimit.ts` has ZERO imports (the payment-method
  // limit retry and its 409), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/savedCardLimit\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/savedCardLimit.ts";`,
  );

  // A raised delivery's payout parts (Q1929): `_shared/helprPayoutParts.ts` has
  // ZERO imports (pure arithmetic), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/helprPayoutParts\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/helprPayoutParts.ts";`,
  );

  // Function-to-function fetch: `_shared/functionFetch.ts` has ZERO imports and
  // calls the global `fetch` at call time, so the real module still hits each
  // test's stubbed fetch while its trace-limit retry stays exercised.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/functionFetch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/functionFetch.ts";`,
  );

  // Cron result envelope: `_shared/cron-result.ts` is a pure shape helper (no
  // Deno, no network) that decides a cron's HTTP status from its defect count.
  // Point at the REAL module — whether a failed run answers non-2xx is exactly
  // the thing the silent-cron watcher depends on, and several crons were
  // answering 200 on failure until recently.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/cron-result\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/cron-result.ts";`,
  );

  // One email, one send-log row: `_shared/emailSendLog.ts` has ZERO imports (the
  // client is a parameter) and decides which email_send_log row a queued email's
  // outcome lands on, so the REAL module serves process-email-queue's tests.
  out = out.replace(
    // emailSendFailure.ts (BDQ-05, what a failed send means) has ZERO imports too.
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(emailSendLog|emailSendFailure)\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/$2.ts";`,
  );

  // Bounded cron reads (Q592): `_shared/boundedFetch.ts` has ZERO imports and
  // only wraps the fetch handed to createClient; the mock client never calls
  // it, so the REAL module is fine here.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/boundedFetch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/boundedFetch.ts";`,
  );

  // Confirmation deadline: `_shared/confirmDeadline.ts` is pure date maths
  // (it only pulls `jobLocalMidnightMs` from cancellationFee.ts). Point at the
  // REAL module — the whole point of that file is that the sweep and the card
  // compute the identical instant, so a mock here would test nothing.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/confirmDeadline\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/confirmDeadline.ts";`,
  );

  // Payout claim protocol: `_shared/payoutClaim.ts` has ZERO imports — it takes
  // the Supabase client as a parameter — so the generated file points at the
  // REAL module rather than a mock. This is deliberate: the claim protocol is
  // what stands between two concurrent payout paths and a double transfer
  // (INSERT the ledger row BEFORE Stripe, unique index arbitrates, the loser
  // gets 23505 and never reaches transfers.create). Mocking it would mean the
  // one guard against paying a helper twice is the one thing not under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutClaim\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutClaim.ts";`,
  );

  // Payout hold (Q764): `_shared/payoutHold.ts` has ZERO imports (it takes the
  // Supabase client as a parameter), so the generated file points at the REAL
  // module. Whether a held Helpr is refused, and whether an unreadable hold
  // fails closed, is the behaviour under test; a mock would put it outside the
  // tests that pin it.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutHold\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutHold.ts";`,
  );

  // Admin audit writer (Q76): `_shared/adminAuditLog.ts` has ZERO imports (the
  // caller passes its Slack alert function in), so the generated file points at
  // the REAL module — the audit row it writes lands in the scenario's writes
  // like any other insert, where a test can assert it.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/adminAuditLog\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/adminAuditLog.ts";`,
  );

  // Notification writer (Q358): `_shared/insertNotifications.ts` has ZERO
  // imports (the caller passes its client), so the REAL module runs and its
  // insert lands in the scenario's writes exactly as the inline insert did.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/insertNotifications\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/insertNotifications.ts";`,
  );
  // Card hold (Q2399): `_shared/cardHoldCopy.ts` and `_shared/listedPaymentStatus.ts`
  // have ZERO imports, and `_shared/cardHoldPlan.ts` imports only pure modules (cancellationFee, salesTax, threeDSecure) by `./`,
  // so the REAL modules serve (cardHold.ts itself is walked: SHARED_WALKED, it
  // imports slack-alerts).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(cardHoldCopy|listedPaymentStatus|cardHoldPlan|lastPickReminder)\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/$2.ts";`,
  );
  // JOB-106: `_shared/boostEligibility.ts` imports only pure modules (cancellationFee, listedPaymentStatus,
  // productPrices) by `./`, so the REAL module serves (the boost refusal is the thing under test).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/boostEligibility\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/boostEligibility.ts";`,
  );
  // Deep audit 1122 #4: `_shared/exactDollars.ts` has ZERO imports (the exact-cents money words a gift's notice,
  // email and Stripe line use), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/exactDollars\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/exactDollars.ts";`,
  );
  // `_shared/cardHoldPlan.ts` imports only pure siblings (cancellationFee,
  // salesTax, threeDSecure), so the REAL module serves; cardHold.ts both
  // imports from it and re-exports it (`export {...} from`).
  out = out.replace(
    /(import|export)\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/cardHoldPlan\.ts["'];?/g,
    `$1 $2{$3} from "../../../supabase/functions/_shared/cardHoldPlan.ts";`,
  );

  // Shops digital downloads (20261108182917): `_shared/digitalFileCheck.ts` has ZERO imports (pure byte checks), so the
  // REAL module serves shop-digital.
  out = out.replace(
    /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/digitalFileCheck\.ts["'];?/g,
    `import $1{$2} from "../../../supabase/functions/_shared/digitalFileCheck.ts";`,
  );

  // SEC-03: `_shared/photoMetadata.ts` has ZERO imports and `_shared/cleanStoredPhoto.ts` imports only it (its bucket is
  // a parameter), so the REAL modules serve: what they take out of a photo is the behaviour under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(photoMetadata|cleanStoredPhoto)\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/$2.ts";`,
  );

  // Refund notice (Q1714): `_shared/refundNotice.ts` imports only zero-import
  // modules (caughtMessage, functionFetch; the email goes through the global
  // `fetch` at call time), so
  // the REAL module runs: its claim, notification and email are the behaviour
  // under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/refundNotice\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/refundNotice.ts";`,
  );

  // Abandoned-checkout nudge (lead 2026-10-25): `_shared/checkoutNudge.ts`
  // imports only caughtMessage, functionFetch and featureSwitch (all real here;
  // the email goes through the global `fetch`), so the REAL module runs: its
  // switch, claim, notice and email are the behaviour under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/checkoutNudge\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/checkoutNudge.ts";`,
  );

  // Post-transfer release flip: `_shared/releaseFlip.ts` has ZERO imports (it
  // takes the Supabase client as a parameter), so the generated file points at
  // the REAL module — same reasoning as payoutClaim above, and for the same
  // reason it must not be mocked: it is the write that decides whether a job
  // whose helper has ALREADY been paid says so, and its retry policy (transient
  // codes only; a zero-row match alarms immediately) is exactly what TC-008
  // turned on. A mock would put the guard outside the tests that exist to
  // check it.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/releaseFlip\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/releaseFlip.ts";`,
  );

  // Unsettled-dispute gate: `_shared/unsettledDispute.ts` has ZERO imports (it
  // takes the Supabase client as a parameter), so the generated file points at
  // the REAL module — same reasoning as releaseFlip above. It is the ONLY thing
  // that can tell a decided dispute whose split has executed from one whose has
  // not: `rpc_decide_dispute` sets jobs.status='completed' and
  // dispute_status='resolved' at DECISION time, so both markers release-payout
  // otherwise reads already say "closed, pay it" while the escrow is untouched.
  // Mocking it would put the guard against a full payout on a half-awarded job
  // outside the tests that exist to check it — and its FAIL-CLOSED behaviour on
  // an unreadable answer is precisely the part a mock would paper over.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/unsettledDispute\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/unsettledDispute.ts";`,
  );

  // Lockout definition (Q197): `_shared/banStatus.ts` has ZERO imports, so the
  // generated file points at the REAL module. complete-signup's refusal of a
  // locked-out account before any upload is the behaviour under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/banStatus\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/banStatus.ts";`,
  );

  // Dispute payout stamp (Q153): `_shared/disputePayoutStamp.ts` has ZERO
  // imports (it takes the client as a parameter), so the generated file points
  // at the REAL module. Its never-overwrite predicate is the behaviour under
  // test; a mock would put it outside the tests that pin it.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/disputePayoutStamp\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/disputePayoutStamp.ts";`,
  );

  // Q223: `_shared/notification-templates.ts` has ZERO imports, so the
  // generated file points at the REAL module. The server-built copy IS the
  // behaviour under test in create-notification.test.ts; a mock would put the
  // words a non-admin can cause outside the guard that pins them.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/notification-templates\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/notification-templates.ts";`,
  );

  // Q255: the auth-401 class guard loads EVERY function that verifies a JWT,
  // and some of them could not load at all. `_shared/accountPurge.ts` imports
  // only `./jobMedia.ts`, which has none, so it points at the REAL module.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/accountPurge\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/accountPurge.ts";`,
  );
  // SET-09: send-push-notification runs with its REAL APNs token, log and web push helpers, and the real Spanish words.
  out = out.replace(/from\s+["'](?:\.\.\/)+_shared\/(jwt|notificationLog|webPush|noticeEs)\.ts["']/g, 'from "../../../supabase/functions/_shared/$1.ts"');
  // SET-01: what a deleted account loses; no imports, so the REAL module (both delete functions).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/accountHoldings\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/accountHoldings.ts";`,
  );
  // Sign in with Apple (Q1791): `_shared/appleSignIn.ts` imports only `./jwt.ts`, which has
  // none, so apple-token-store runs the REAL exchange and identity check (fetch is stubbed).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/appleSignIn\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/appleSignIn.ts";`,
  );
  // A3-I5 (delete-own-account's reauth check): `_shared/recentSignIn.ts` imports only `./caughtMessage.ts`,
  // which has none, so it points at the REAL module and the 10-minute window stays under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/recentSignIn\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/recentSignIn.ts";`,
  );
  // Q290: export-my-data imports IDENTITY_BUCKETS from `_shared/purgeBuckets.ts`
  // directly; it has ZERO imports, so it points at the REAL module too.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/purgeBuckets\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/purgeBuckets.ts";`,
  );

  // Q202: the job price cap and the 3D Secure rule have ZERO imports, so the
  // generated file points at the REAL modules. They are the behaviour under
  // test (jobBudgetCapIsOneConstant / threeDSecureOnLargeCharges).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/jobBudgetLimits\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/jobBudgetLimits.ts";`,
  );
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/threeDSecure\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/threeDSecure.ts";`,
  );
  // Shops tax codes (Shops M1, owner O1): `_shared/shopTaxCodes.ts` imports only
  // `./salesTax.ts` (itself pure apart from ./posterJobFee.ts; both run as real
  // modules), so the REAL table runs.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/shopTaxCodes\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/shopTaxCodes.ts";`,
  );

  // Captured-escrow resolver: `_shared/capturedEscrow.ts` has ZERO imports (it
  // is structurally typed over the PaymentIntent), so the generated file points
  // at the REAL module — same reasoning as payoutClaim above. It is the single
  // place that decides how many cents Stripe actually took, which is the ceiling
  // both payout paths cap their transfer against. Mocking it would mean the
  // guard against paying out more than was ever collected is the one thing not
  // under test, and its whole point is that a MISSING amount must not read as
  // zero captured and silently refuse every payout on the platform.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/capturedEscrow\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/capturedEscrow.ts";`,
  );

  // Unverified-delivery refusal: `_shared/stripeWebhookReject.ts` has ZERO
  // imports, so the generated file points at the REAL module. It decides the
  // HTTP status Stripe sees when a delivery cannot be verified, and that status
  // is the whole difference between Stripe retrying a genuine event and Stripe
  // dropping it for good (docs/OPEN.md Q156). A mock would put exactly that
  // number outside the tests that pin it.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeWebhookReject\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeWebhookReject.ts";`,
  );

  // Subscription period resolver: `_shared/stripeSubscriptionPeriod.ts` has
  // ZERO imports (it is structurally typed over the Stripe payload), so the
  // generated file points at the REAL module rather than a mock — same
  // reasoning as payoutClaim above. This helper is the ONLY thing standing
  // between a paid recurring membership and a `RangeError: Invalid time value`
  // that 500s the whole webhook: `subscription.current_period_end` was removed
  // from the Subscription object in Stripe API version 2025-03-31.basil and
  // these functions pin 2025-08-27.basil. Mocking it would mean the fix for a
  // "customer charged, entitlement never granted" bug is the one thing not
  // under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeSubscriptionPeriod\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeSubscriptionPeriod.ts";`,
  );

  // Seed boundary (Q139): `_shared/seedBoundary.ts` has ZERO imports and only
  // calls the client it is handed, so the generated file points at the REAL
  // module. The questions it asks (rpc notification_crosses_seed_boundary,
  // profiles.is_seed) reach the test's own Supabase mock, which is what lets a
  // test decide whether a zero-row insert was the boundary's drop.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/seedBoundary\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/seedBoundary.ts";`,
  );

  // Louisiana calendar day (Q1203): `_shared/louisianaDate.ts` imports only the
  // zone constant from cancellationFee.ts, so the generated file runs the REAL
  // helper. A mock would put "which day is it in Louisiana" outside the tests
  // that pin the clock to a Chicago evening.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/louisianaDate\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/louisianaDate.ts";`,
  );

  // Bounded pool: `_shared/forEachBounded.ts` has ZERO imports, so the
  // generated file runs the daily sweeps through the REAL pool.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/forEachBounded\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/forEachBounded.ts";`,
  );

  // Reserved recipients: `_shared/reservedRecipient.ts` has ZERO imports.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/reservedRecipient\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/reservedRecipient.ts";`,
  );

  // Notification type table (audit E2-12): `_shared/notificationTypes.ts` has
  // ZERO imports (the type -> email switch + log category table), so the REAL
  // module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/notificationTypes\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/notificationTypes.ts";`,
  );

  // Test recipients (Q840): `_shared/testRecipient.ts` imports only the
  // zero-import reservedRecipient.ts, so the generated file runs the REAL
  // predicate. Its is_seed lookup reaches the test's own Supabase mock.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/testRecipient\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/testRecipient.ts";`,
  );

  // Come-back emails: `_shared/comeBackEmail.ts` has ZERO imports (the copy
  // and its template names), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/comeBackEmail\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/comeBackEmail.ts";`,
  );

  // Welcome emails (owner 11-14): `_shared/welcomeEmail.ts` has ZERO imports
  // (the copy, template names and price words), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/welcomeEmail\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/welcomeEmail.ts";`,
  );

  // Tier display names: `_shared/tierNames.ts` has ZERO imports and is a plain
  // lookup table, so the generated file points at the REAL module. It is what
  // stops a lapse notification telling a member "Your pro pass ended" with the
  // raw column id in it, which is a user-visible string worth having under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/tierNames\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/tierNames.ts";`,
  );

  // JOB-222: `_shared/boostable.ts` imports only cancellationFee and listedPaymentStatus (both import-free), so the
  // REAL refusal serves: these tests hold which jobs a boost may be bought for.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/boostable\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/boostable.ts";`,
  );

  // Tier PERKS: `_shared/tierPerks.ts` has ZERO imports and is a plain truth
  // table plus its resolvers, so the generated file points at the REAL module.
  // Pointing a MOCK at it would defeat the purpose — the entitlement gates in
  // create-boost-payment are exactly
  // what these tests exist to hold, and they are only meaningful against the
  // same matrix the app renders from (CC-019).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/tierPerks\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/tierPerks.ts";`,
  );

  // Stripe->profile linkage projection: `_shared/subscriptionLinkage.ts` has
  // ZERO imports and is a pure function of the Stripe payload, so — same
  // reasoning as stripeSubscriptionPeriod above — the generated file points at
  // the REAL module. It decides the customer id, subscription id, billing cycle
  // and cancel-at-period-end that get written onto `profiles`, which is what
  // makes a membership reconcilable against Stripe at all and what decides
  // whether the Membership card says "Renews", "Ends" or "Expires". Mocking it
  // would leave exactly that untested.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/subscriptionLinkage\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/subscriptionLinkage.ts";`,
  );

  // Stripe product -> membership tier: `_shared/productTiers.ts` is a plain
  // constant map (no Deno/remote imports), so the generated file points at the
  // REAL module. Matched for BOTH forms, because stripe-webhook/constants.ts
  // RE-EXPORTS it (`export { PRODUCT_TO_TIER } from ...`) rather than importing
  // it — a re-export the import-only rules above would have missed, leaving an
  // unresolvable `../_shared/...` specifier in the emitted sibling.
  out = out.replace(
    /(import|export)\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/productTiers\.ts["'];?/g,
    `$1 {$2} from "../../../supabase/functions/_shared/productTiers.ts";`,
  );

  // Apple IAP validation: `_shared/appleAppStore.ts` is plain TypeScript (its
  // Deno touch is a guarded `globalThis.Deno` read and its only other import is
  // dynamic), so the generated file points at the REAL module. It is the TRUST
  // BOUNDARY for Apple purchases — it decides which product maps to which tier
  // and whether a transaction still entitles anything. Mocking it would leave
  // the grant decision untested while appearing to test the grant.
  out = out.replace(
    /(import|export)\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/appleAppStore\.ts["'];?/g,
    `$1 {$2} from "../../../supabase/functions/_shared/appleAppStore.ts";`,
  );

  // Consumer subscription Price IDs: `_shared/proTiers.ts` is plain TypeScript
  // (its only Deno touch is a guarded `globalThis.Deno` read), so the generated
  // file points at the REAL module. It decides WHICH Stripe Price a membership
  // checkout charges against — mock it and the one thing worth asserting, the
  // price the member is actually billed, stops being tested. Without this rule
  // create-pro-checkout could not be loaded by the harness at all, which is
  // exactly why it had no execution test when its eligibility check shipped
  // broken on 2026-09-05.
  out = out.replace(
    /(import|export)\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/proTiers\.ts["'];?/g,
    `$1 {$2} from "../../../supabase/functions/_shared/proTiers.ts";`,
  );

  // Legal document versions: `_shared/legalVersions.ts` is a handful of string
  // constants with ZERO imports and no Deno touch, so the generated file points
  // at the REAL module. These are the versions stamped onto a signup's terms
  // acceptance — mocking them would let a test agree with itself about which
  // policy version the member consented to, which is the one fact that record
  // exists to prove.
  out = out.replace(
    /(import|export)\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/legalVersions\.ts["'];?/g,
    `$1 {$2} from "../../../supabase/functions/_shared/legalVersions.ts";`,
  );

  // Storage key derivation: `_shared/storageKeys.ts` is pure TypeScript with
  // ZERO imports — it derives avatar/document object keys and validates
  // extensions. Real module: the key layout is what keeps one member's upload
  // from landing on another's path, so a mock would retire the assertion.
  out = out.replace(
    /(import|export)\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/storageKeys\.ts["'];?/g,
    `$1 {$2} from "../../../supabase/functions/_shared/storageKeys.ts";`,
  );

  // Stripe identity verdict: `_shared/stripeIdentity.ts` is pure TypeScript
  // (its only import is a TYPE-only Stripe import, stripped on transpile), so
  // the generated file points at the REAL module. The rule deciding whether a
  // helper may display "ID verified" is a trust claim — it stays under test
  // rather than being mocked away.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeIdentity\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeIdentity.ts";`,
  );

  // Unusable-Connect-account classifier: `_shared/stripeAccountUsable.ts` is
  // pure TypeScript with no imports, so the generated file points at the REAL
  // module. Whether a Stripe error clears a payout account or 500s is behaviour
  // under test (#1582), never mocked.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeAccountUsable\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeAccountUsable.ts";`,
  );

  // Definite-refusal classifier: `_shared/stripeRefusal.ts` has no imports, so
  // the generated file points at the REAL module. Whether a refused refund
  // hands its claim back (job 2c8480ae) is behaviour under test, never mocked.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeRefusal\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeRefusal.ts";`,
  );

  // Refund ledger reason: `_shared/refundReason.ts` has no imports; the real
  // module names what a cancel refund kept (jobs 375000de / 1251173a).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/refundReason\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/refundReason.ts";`,
  );

  // Flat one-time product prices: `_shared/productPrices.ts` is a plain
  // constant module (no Deno/remote imports), so the generated file points at
  // the REAL module. These ARE the amounts Stripe charges for a boost and a
  // background check, and BOOST_DISCOUNT_PCT / BOOST_MIN_UNIT_AMOUNT_CENTS
  // decide what a subscriber actually pays — mocking them would leave the one
  // thing worth asserting (the charged cents) untested. Without this rule the
  // specifier stayed `../_shared/productPrices.ts`, unresolvable from a
  // `.gen.ts` in this directory, so create-boost-payment could not be loaded
  // by the harness at all.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/productPrices\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/productPrices.ts";`,
  );

  // Stripe processing-cost floor: `_shared/stripeFees.ts` is likewise pure
  // TypeScript (plain constants + arithmetic, no Deno/remote imports), so the
  // generated file points at the REAL module — the actual withholding math the
  // refund paths use stays under test rather than being mocked away.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeFees\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeFees.ts";`,
  );

  // Tip charge breakdown: `_shared/tipFees.ts` is pure arithmetic over
  // stripeFees, so the generated file points at the REAL module — the tip
  // amount, card fee and application fee the tip paths send stay under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/tipFees\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/tipFees.ts";`,
  );

  // VD-10 Bump receipt words: `_shared/declutterBumpReceipt.ts` has ZERO imports (pure words), so the REAL module runs.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/declutterBumpReceipt\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/declutterBumpReceipt.ts";`,
  );

  // Caught-value text: `_shared/caughtMessage.ts` has ZERO imports (a pure
  // function), so the REAL module runs — what a failed run reports in its
  // response body is exactly what the cron and admin tests assert.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/caughtMessage\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/caughtMessage.ts";`,
  );
  // Declutter Stripe line name (audit 1a #15): `_shared/declutterCheckoutName.ts` has
  // ZERO imports (a pure function), so the REAL module names the purchase line.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/declutterCheckoutName\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/declutterCheckoutName.ts";`,
  );
  // Phase W (11-27): `_shared/embeddedCheckout.ts` imports only appUrl (pure), featureSwitch and stripeMode (both
  // real here), so the REAL module decides hosted vs embedded and the switch read goes through scenario.rpc.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/embeddedCheckout\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/embeddedCheckout.ts";`,
  );

  // JPEG metadata strip (Q2212): `_shared/jpegStripMetadata.ts` has ZERO
  // imports (pure byte walking), so the REAL module runs and the listing-photo
  // tests assert on the bytes actually served.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/jpegStripMetadata\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/jpegStripMetadata.ts";`,
  );

  // Ban-evasion payment fingerprints (Q1324): `_shared/paymentFingerprint.ts`
  // imports only caughtMessage, so the REAL module runs. Which fingerprint is
  // sent, for which account, and how a failed or missing RPC is read (never as
  // "not banned") is the behaviour under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/paymentFingerprint\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/paymentFingerprint.ts";`,
  );

  // Ban settlement review freeze (Q1324): `_shared/banReview.ts` has ZERO
  // imports, so the REAL lookup and predicate run inside the money crons.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/banReview\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/banReview.ts";`,
  );

  // Refund-request hold (board 141, Q2272): `_shared/refundRequestHold.ts` has
  // ZERO imports, so the REAL liveness rule and lookup run inside the money
  // crons and the release button.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/refundRequestHold\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/refundRequestHold.ts";`,
  );

  // Continue another day (owner 2026-11-01): `_shared/continueDay.ts` has ZERO
  // imports, so the REAL hold read runs inside auto-release-payment.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/continueDay\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/continueDay.ts";`,
  );

  // The poster finishes the job (owner 11-10): `_shared/posterFinish.ts` imports only the pure cancellationFee.ts, so
  // the REAL refusal words run inside create-payment.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/posterFinish\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/posterFinish.ts";`,
  );

  // Agreed part refund's rush share (owner 2026-10-21): `_shared/refundRush.ts`
  // has ZERO imports, so the REAL rule runs inside execute-dispute-split.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/refundRush\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/refundRush.ts";`,
  );

  // Payout-hold Stripe freeze (Q1221): `_shared/payoutFreeze.ts` imports only
  // caughtMessage, so the REAL state machine runs inside
  // payout-hold-stripe-sync; only Stripe and the database are doubles.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutFreeze\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutFreeze.ts";`,
  );

  // Poster card-cost service fee: `_shared/posterFees.ts` is pure
  // TypeScript too (it only imports the Stripe cost helper), so
  // the generated file points at the REAL module — the poster fee the checkout
  // charges stays under test rather than being mocked away.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/posterFees\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/posterFees.ts";`,
  );

  // LA sales-tax classification: `_shared/salesTax.ts` is a pure lookup (a Set
  // plus arithmetic), so the generated file points at the REAL module. Which
  // Stripe `tax_code` each line gets is exactly what the checkout screen
  // mirrors, so it stays under test rather than being mocked away.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/salesTax\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/salesTax.ts";`,
  );

  // Q2083 (b): `_shared/jobTaxAddress.ts` has ZERO imports (the job-site tax
  // address and the session's tax figure), so the REAL module serves: which
  // address Stripe prices and which figure the webhook records is the rule.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/jobTaxAddress\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/jobTaxAddress.ts";`,
  );

  // Notification money formatting: `_shared/money.ts` is pure TypeScript
  // (Math.floor + toLocaleString, no Deno or remote imports), so the generated
  // file points at the REAL module. The FLOORING is the whole point of it — a
  // payout notification must never round up and promise more than lands — so
  // that behaviour belongs under test rather than mocked away.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/money\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/money.ts";`,
  );

  // Helpr-fault card fee (Q2082 (b)): `_shared/helprFaultFee.ts` has ZERO
  // imports (it takes the supabase client as an argument), so the generated
  // file points at the REAL module: the cap and the fail-closed read are the
  // money rule under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/helprFaultFee\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/helprFaultFee.ts";`,
  );

  // What an approval notice may promise (jobs audit item 6): `_shared/payoutPromise.ts`
  // imports only pure `_shared` modules and reads through the client it is given.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payoutPromise\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payoutPromise.ts";`,
  );

  // Admin-id fan-out for ops alerts: `_shared/adminIds.ts` takes the supabase
  // client as an argument and has no module-scope Deno imports, so the
  // generated file points at the REAL module. That keeps the "did we actually
  // notify an admin?" behaviour under test — the whole point of the helper is
  // that a failed lookup must be loud rather than an empty array, and mocking
  // it away would hide exactly that.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/adminIds\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/adminIds.ts";`,
  );

  // Stripe TEST-mode scope (lead 11-04): `_shared/stripeTestMode.ts` is pure (node:async_hooks only), and adminIds.ts
  // above reads the same REAL module, so one scope is shared by the webhook and its sinks.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeTestMode\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeTestMode.ts";`,
  );

  // Alert severity policy: `_shared/alertPolicy.ts` is pure (no Deno, no
  // network). REAL module, so "does a warning post to Slack?" stays under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/alertPolicy\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/alertPolicy.ts";`,
  );

  // PostgREST paging: `_shared/paginate.ts` has ZERO imports (it drives a
  // query factory the caller supplies), so the generated file points at the
  // REAL module. This is the code that reads past `db-max-rows = 1000` and
  // decides whether a scan saw everything — the previous generation of that
  // logic was `.limit(5000)` plus an alarm on `rows.length >= 5000`, which the
  // 1000-row cap made unsatisfiable, so several crons certified completeness
  // over a fifth of the data. Mocking it away would leave exactly the
  // mechanism that failed as the one thing not under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/paginate\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/paginate.ts";`,
  );

  // Cancellation ladder: `_shared/cancellationFee.ts` has ZERO imports and is
  // the module `money-reconciliation` re-derives every stored cancellation fee
  // from. Mocking it would mean the reconciler's central comparison — stored
  // column vs. what settlement would compute — is asserted against a stub.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/cancellationFee\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/cancellationFee.ts";`,
  );

  // Crew shares (Q407): `_shared/crewShares.ts` is pure TS whose only import is
  // the sibling cancellationFee.ts. It is the split and the fee pricing
  // void-cancelled-payments and money-reconciliation settle a crew with, so
  // they are tested against the real one.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/crewShares\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/crewShares.ts";`,
  );

  // Q1909: `_shared/stripeTestIdScan.ts` is pure TS with no imports: the test-id classifier money-reconciliation grades
  // every money table with, tested as the real one.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeTestIdScan\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeTestIdScan.ts";`,
  );

  // Owner 2026-10-14 (never absorb a fee): `_shared/refundAmount.ts` has ZERO
  // imports and is THE refund-amount definition every refund path uses, so the
  // real module runs and the amounts sent to Stripe stay under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/refundAmount\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/refundAmount.ts";`,
  );

  // ADM-06: `_shared/ownerWaiting.ts` has no imports: the daily email's "Needs a look" words and links.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/ownerWaiting\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/ownerWaiting.ts";`,
  );

  // ADM-01/02: `_shared/adminRefundRequest.ts` has no imports and decides which admin refund asks are refused.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/adminRefundRequest\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/adminRefundRequest.ts";`,
  );

  // Boards 66/172 slice 2: `_shared/posterCancelSplit.ts` imports only the
  // zero-import refundAmount, posterFees and seriesRefund modules, and is THE
  // split both the poster's cancel quote (create-payment) and the sweep
  // (void-cancelled-payments) use, so the real module runs in both.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/posterCancelSplit\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/posterCancelSplit.ts";`,
  );

  // Q407 (5)/(9): `_shared/seriesRefund.ts` has ZERO imports and decides when a
  // cancelled series visit is refunded in full; the real module is under test.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/seriesRefund\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/seriesRefund.ts";`,
  );

  // Money review MED-3: `_shared/seriesParent.ts` has ZERO imports and decides
  // which open rows are live series parents the expiry sweep must skip.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/seriesParent\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/seriesParent.ts";`,
  );
  // `_shared/noShowGrace.ts` has ZERO imports and decides whether a no-show job still has its 24 hours: the real one.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/noShowGrace\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/noShowGrace.ts";`,
  );

  // ── The transactional-email layer ────────────────────────────────────────
  //
  // `_shared/resend.ts` constructs a Resend client at module scope,
  // `_shared/unsubscribe.ts` signs links with a Deno-provided secret, and the
  // templates pull in `@react-email/components`. None of that is what a
  // lifecycle cron's tests are about — the decisions under test (who is
  // eligible, whose consent was read, when the run refuses to send at all) are
  // all made before a template is touched. The whole layer points at one
  // double; see `./mocks/email.ts`.
  //
  // Without these rules `engagement-automations` could not be loaded by this
  // harness at all, which is why the one function in the repo that mails
  // marketing to real people had no tests.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/(resend|unsubscribe)\.ts["'];?/g,
    `import {$1} from "${MOCK.email}";`,
  );
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/email-templates\/[A-Za-z0-9_-]+\.tsx?["'];?/g,
    `import {$1} from "${MOCK.email}";`,
  );
  // `import * as React from 'npm:react@18.3.1'` — this repo already depends on
  // React 18, so the real library serves. `React.createElement` on an inert
  // template component is exactly what the function does in production; only
  // the rendering is stubbed out.
  out = out.replace(
    /import\s+\*\s+as\s+React\s+from\s+["']npm:react@[^"']+["'];?/g,
    `import * as React from "react";`,
  );

  // Recurring calendar: `_shared/recurringSchedule.ts` has ZERO imports and is
  // the single definition of which dates a series runs. The Post-a-Task screen
  // quotes "9 visits · $450 total" from it and `charge-recurring-visits` bills
  // a saved card from it, so a stub here would mean the calendar every one of
  // those charges is derived from is the one thing not under test — and the
  // failure mode is a poster billed for a visit the app never showed them.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/recurringSchedule\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/recurringSchedule.ts";`,
  );

  // SMS alerts: `_shared/smsPolicy.ts` has ZERO imports (fixed text phrases,
  // keyword classifier, Twilio signature), so the REAL module serves: the
  // privacy rule (no notification text in an SMS) and the signature check are
  // exactly what send-sms-notification / twilio-inbound tests must exercise.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/smsPolicy\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/smsPolicy.ts";`,
  );

  // `_shared/safe-strings.ts` has ZERO imports (link sanitizing, constant-time
  // compare), so the REAL module serves: send-notification-email's service-role
  // gate is its timingSafeEqual, and a stub would be a gate nobody tested.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/safe-strings\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/safe-strings.ts";`,
  );

  // Cron authorization: `_shared/cron-auth.ts` is the ONLY thing standing
  // between a public HTTPS endpoint and a function that charges saved cards
  // off-session, so it points at the REAL module rather than a permissive
  // stub — a mocked gate is a gate nobody tested. It is otherwise pure: its
  // sole dependency is `Deno.env.get`, which the global installed in
  // `loadEdgeFunction` below satisfies (a `_shared` module is imported from
  // disk, so it cannot receive the per-function preamble the entry gets).
  //
  // Without this rule any function importing it — charge-recurring-visits,
  // cleanup-abandoned-accounts, process-email-queue — could not be loaded by
  // the harness at all: the emitted `.gen.ts` kept a `../_shared/cron-auth.ts`
  // specifier that does not resolve from this directory.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/cron-auth\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/cron-auth.ts";`,
  );

  // Crew block fees, read half (Q1390/Q1490): `_shared/crewBlockFeeRead.ts`
  // has ZERO imports (the client is a parameter). It decides whether an admin
  // full refund is refused and how much a cancelled crew's refund withholds,
  // so the REAL module serves; the paying half (crewBlockFees.ts) is walked.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/crewBlockFeeRead\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/crewBlockFeeRead.ts";`,
  );

  // Crew cancel quote (Q2557): `_shared/crewCancelQuote.ts` imports only the sibling pure modules
  // cancellationFee.ts and crewShares.ts (both served real above) and takes the client as a parameter, so the
  // REAL module serves: it is the quote's twin of poster_cancel_job's crew pricing.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/crewCancelQuote\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/crewCancelQuote.ts";`,
  );

  // Connect change record (Q2368): `_shared/connectRecord.ts` has ZERO imports and takes the client as a
  // parameter; it writes the error_logs record of a reset or a dead account's gate close, so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/connectRecord\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/connectRecord.ts";`,
  );

  // DEC-296: `_shared/connectCollection.ts` has ZERO imports and takes the client as a parameter; it picks the
  // Account Link's requirement set (seller-only members: currently_due), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/connectCollection\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/connectCollection.ts";`,
  );

  // Connect business type (M14): `_shared/connectBusinessType.ts` has ZERO imports; it decides whether a new
  // payout account is a person or a registered business, so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/connectBusinessType\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/connectBusinessType.ts";`,
  );

  // Stripe mode (owner 2026-10-12, test mode for test accounts):
  // `_shared/stripeMode.ts` has ZERO imports and decides which Stripe key a
  // payment runs on. A stub would be the one gate between a test account and
  // live money that nobody tested, so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stripeMode\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stripeMode.ts";`,
  );

  // Shipping rates (S2, ship-rates): `_shared/easypostRates.ts` has ZERO imports
  // and no Deno APIs (pure request/response shaping), so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/easypostRates\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/easypostRates.ts";`,
  );

  // Hidden feature switch (Declutter, slice 3b): `_shared/featureSwitch.ts`
  // imports only caughtMessage, so the REAL fail-closed gate serves; the
  // decision itself is the `feature_enabled_for_user` rpc the scenario answers.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/featureSwitch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/featureSwitch.ts";`,
  );

  // geocode-address (2026-10-30): the REAL lookup; it imports only ./addressMatch.ts, which has no imports.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/geocodeAddressPoint\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/geocodeAddressPoint.ts";`,
  );
  // Drop-off geocoder (Declutter slice 5): `_shared/geocodeDropoff.ts` has ZERO
  // imports and calls the global `fetch` at call time, so the REAL module serves
  // and each test stubs fetch (Nominatim is never reached).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/geocodeDropoff\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/geocodeDropoff.ts";`,
  );
  // FTU-1761: `_shared/paidCheckoutLines.ts` has no imports, so the REAL module serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/paidCheckoutLines\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/paidCheckoutLines.ts";`,
  );
  // Apple routes (Q1930): `_shared/appleRoutes.ts` imports only a TYPE (erased) and calls the `fetch` it is handed,
  // so the REAL module serves; with no MapKit key in tests it never asks Apple.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/appleRoutes\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/appleRoutes.ts";`,
  );

  // MapKit signer (Q2413): `_shared/mapkitJwt.ts` has ZERO imports (WebCrypto only), so the REAL
  // signer serves mapkit-token and the delivery quote's Apple Maps lookup.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/mapkitJwt\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/mapkitJwt.ts";`,
  );

  // Arrival rule: `_shared/arrivalRule.ts` has ZERO imports and is the one
  // predicate (GPS verified AND poster confirmed, VN-33) that create-payment's
  // helper release and the app's completion gate both read.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/arrivalRule\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/arrivalRule.ts";`,
  );

  // Escrow clock: `_shared/escrowTiming.ts` has ZERO imports and is the single
  // source of the 24-hour auto-release cutoff that user copy, the payout cron
  // and `payment-confirm-reminder`'s window all have to agree on.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/escrowTiming\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/escrowTiming.ts";`,
  );

  // Louisiana-time labels (F183, 11-09): `_shared/centralDateTime.ts` has ZERO imports; the real one serves.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/centralDateTime\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/centralDateTime.ts";`,
  );

  // A payout past its day tells the Helpr (jobs audit item 8): `_shared/payDelayNotice.ts`
  // imports only insertNotifications and writes through the client it is given.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/payDelayNotice\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/payDelayNotice.ts";`,
  );

  // Stalled-completion ladder: `_shared/stalledCompletion.ts` is pure TS whose
  // only imports are other pure `_shared` modules (cancellationFee for the
  // zone-correct anchor, arrivalNudge for the ledger type), so pointing at the
  // REAL file resolves those naturally from its own directory. It is the one
  // rule for "in_progress and nobody ever marked it done" that the sweep and
  // the job card both read, so the sweep must be tested against the real one.
  //
  // The import list is matched across NEWLINES (`[^}]*` includes them) because
  // this one is long enough to be wrapped and carries `type` members.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/stalledCompletion\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/stalledCompletion.ts";`,
  );

  // Arrival nudge ladder (JOB-255, fix queue 1203 Q1-13): `_shared/arrivalNudge.ts` has ZERO imports, so the REAL
  // module serves and arrival-confirm-reminder runs against its real stage rule.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/arrivalNudge\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/arrivalNudge.ts";`,
  );

  // Skill-to-category match (Q1832): `_shared/categorySkillMatch.ts` has ZERO
  // imports, so the REAL module serves and instant-job-match's scoring is
  // tested against the real label table.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/categorySkillMatch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/categorySkillMatch.ts";`,
  );

  // OWN-8: `_shared/bankTransferFee.ts` has ZERO imports, so the REAL rule serves
  // send-to-bank and the hourly sweep (bankTransferSend/Sweep are walked, above).
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/bankTransferFee\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/bankTransferFee.ts";`,
  );
  // Same-day matching (Q2438): `_shared/sameDayMatch.ts` imports only the pure louisianaDate.ts, so
  // the REAL module serves and instant-job-match's same-day boost is tested as is.
  out = out.replace(
    /import\s+\{([^}]*)\}\s+from\s+["'](?:\.\.\/)+_shared\/sameDayMatch\.ts["'];?/g,
    `import {$1} from "../../../supabase/functions/_shared/sameDayMatch.ts";`,
  );

  return out;
}

/**
 * The harness preamble, prepended ONLY to the entry module: a `serve` that
 * records the handler and a `Deno` global backed by a test-controlled env map.
 */
const HARNESS_PREAMBLE = `
import { __registerHandler as __hReg, __denoStub as Deno } from "${MOCK.deno}";
const serve = (h) => __hReg(h);
`;

/** True for an intra-function local module import (`./x.ts`, `../y.ts`) that is
 * NOT a `_shared/*` helper (those are mocked/aliased by external rewriting). */
/**
 * `_shared` modules that are walked like a function's own files (copied into
 * the gen graph and their imports rewritten), because they import helpers the
 * harness mocks (slack-alerts). Q1223 moved the chargeback clawback here from
 * stripe-webhook/handlers so process-scheduled-payouts can call it.
 */
const SHARED_WALKED = ["/_shared/shopReconcile.ts", "/_shared/declutterReconcile.ts", "/_shared/instantPayoutFeeReturn.ts", "/_shared/chargebackClawback.ts", "/_shared/heldTipRepay.ts", "/_shared/heldGift.ts", "/_shared/departedGiftRefunds.ts", "/_shared/connectGateSync.ts", "/_shared/payoutChecking.ts", "/_shared/crewBlockFees.ts", "/_shared/shopHolds.ts", "/_shared/connectReadiness.ts", "/_shared/shopRefunds.ts", "/_shared/shopBalance.ts", "/_shared/livePayoutGate.ts", "/_shared/cardHold.ts", "/_shared/livePayoutHold.ts", "/_shared/declutterSellerEmail.ts", "/_shared/shipLabelRun.ts", "/_shared/shopPhotoHolds.ts", "/_shared/declutterPhotoHolds.ts", "/_shared/declutterHandoverPhotoPurge.ts", "/_shared/bankTransferSend.ts", "/_shared/bankTransferSweep.ts"];

function isLocalModuleSpecifier(spec: string): boolean {
  return (
    (spec.startsWith("./") || spec.startsWith("../")) &&
    spec.endsWith(".ts") &&
    (!spec.includes("/_shared/") || SHARED_WALKED.some((s) => spec.endsWith(s)))
  );
}

export interface EdgeHarness {
  /** Invoke the function like an HTTP request. */
  fetch: (req: Request) => Promise<Response>;
  /** Build a Request with sane defaults for this function. */
  request: (init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
    url?: string;
  }) => Request;
}

/**
 * Rewrites every HERE-relative specifier (`./mocks/x.ts`, `../../../supabase/
 * functions/_shared/x.ts`) in a generated module to the absolute path it was
 * meant to name, so the module resolves from GEN_DIR. Gen siblings
 * (`./<name>.gen.ts`) are left relative on purpose.
 */
function absolutiseSpecifiers(src: string): string {
  return src.replace(
    /(from\s+)(["'])((?:\.\/mocks\/|(?:\.\.\/)+supabase\/)[^"']+)\2/g,
    (_m, from: string, q: string, spec: string) => `${from}${q}${resolve(HERE, spec)}${q}`,
  );
}

/** A module in the function's local graph, emitted as a flat `.gen.ts`. */
interface GenModule {
  /** Absolute path of the original source module. */
  absPath: string;
  /** Flat filename it's emitted as inside HERE (sibling to `./mocks/`). */
  genName: string;
}

/**
 * Handlers kept by `reuseModule` loads, per function, for the rest of this test FILE (Vitest gives every file its
 * own module registry, so this map never crosses files).
 */
const reusedHandlers = new Map<string, ReturnType<typeof import("./mocks/deno-runtime.ts").__getHandler>>();

/**
 * Load an edge function and return a harness to drive it.
 *
 * Follows the entry's LOCAL relative imports breadth-first, flattening the
 * whole module graph into sibling `.gen.ts` files so a multi-file function
 * (entry + `context.ts` + `constants.ts` + `handlers/*.ts`) is fully bundled.
 *
 * `reuseModule` (Q2811): evaluate the graph ONCE per test file and hand every later load the same handler. Only for
 * a function whose module graph holds no state of its own (no top-level `let`/`var`; every request reads env and
 * mocks at call time), which src/test/edgeHarnessReuseIsStateless.test.ts checks for each caller. Why: under
 * `--coverage` V8's precise (block-count) coverage keeps every evaluated script alive until the worker ends, and
 * src/test/edge/create-payment.test.ts loaded create-payment (452 KB of source, plus the walked `_shared` modules)
 * 214 times, one fresh copy per test. Coverage shard 4/4 died at the end of that file on every main run
 * (43746742812, 43725796197: "Worker exited unexpectedly with exit code 1"), while the plain shards, which keep no
 * script alive, ran it green.
 *
 * @param fnName  Directory name under `supabase/functions/`.
 */
export async function loadEdgeFunction(fnName: string, opts: { reuseModule?: boolean } = {}): Promise<EdgeHarness> {
  if (opts.reuseModule) {
    const kept = reusedHandlers.get(fnName);
    if (kept) {
      const deno = await import("./mocks/deno-runtime.ts");
      (globalThis as { Deno?: unknown }).Deno = deno.__denoStub;
      (await import("./mocks/shared.ts")).installNotificationEmailFetch();
      return harnessFor(kept);
    }
  }
  const entryPath = join(FUNCTIONS_DIR, fnName, "index.ts");
  const runId = randomBytes(4).toString("hex");

  // Dedupe by absolute path so a module imported by many handlers
  // (e.g. `context.ts`) is emitted exactly once and every specifier that
  // points at it rewrites to the same flat gen filename.
  const byAbs = new Map<string, GenModule>();
  let counter = 0;
  const register = (absPath: string): GenModule => {
    const existing = byAbs.get(absPath);
    if (existing) return existing;
    const base = basename(absPath).replace(/\.ts$/, "");
    const mod: GenModule = {
      absPath,
      genName: `${fnName}.${runId}.${counter++}_${base}.gen.ts`,
    };
    byAbs.set(absPath, mod);
    return mod;
  };

  const entry = register(entryPath);
  const queue: GenModule[] = [entry];
  const written: string[] = [];

  // BFS the local import graph, rewriting each module's specifiers and
  // collecting its emitted source. Nothing is written until the whole graph
  // is walked so gen filenames are stable across cross-references.
  const toWrite: Array<{ genName: string; source: string }> = [];
  while (queue.length > 0) {
    const mod = queue.shift()!;
    const dir = dirname(mod.absPath);
    let src = readFileSync(mod.absPath, "utf8");

    // Collect local specifiers from the ORIGINAL source, BEFORE external
    // rewriting introduces `./mocks/*.ts` specifiers we must not treat as
    // local graph modules.
    const localSpecs = new Set<string>();
    for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
      if (isLocalModuleSpecifier(m[1])) localSpecs.add(m[1]);
    }

    // Rewrite each local specifier to its flat gen sibling, enqueueing any
    // module we haven't seen yet.
    for (const spec of localSpecs) {
      const depAbs = resolve(dir, spec);
      const isNew = !byAbs.has(depAbs);
      const depMod = register(depAbs);
      if (isNew) queue.push(depMod);
      // `split().join()` is a target-lib-safe literal replace-all (no
      // `String.prototype.replaceAll`, which needs ES2021).
      src = src
        .split(`"${spec}"`)
        .join(`"./${depMod.genName}"`)
        .split(`'${spec}'`)
        .join(`'./${depMod.genName}'`);
    }

    src = rewriteExternalImports(src);
    // Only the entry calls `serve()` / reads `Deno` — inject the preamble there.
    if (mod === entry) src = HARNESS_PREAMBLE + src;

    toWrite.push({ genName: mod.genName, source: src });
  }

  // Write into GEN_DIR (see its doc). Sibling `./<x>.gen.ts` specifiers stay
  // relative — they are all emitted into the same directory — and every
  // `./mocks/*` or `../../../supabase/...` specifier the rewrite produced,
  // which was written relative to THIS directory, becomes absolute so it
  // still resolves from there. Vitest applies its TypeScript transform to
  // any file it imports inside the repo. All files must be on disk before
  // the entry is imported, since its static imports pull them in.
  mkdirSync(GEN_DIR, { recursive: true });
  for (const { genName, source } of toWrite) {
    const p = join(GEN_DIR, genName);
    writeFileSync(p, absolutiseSpecifiers(source), "utf8");
    written.push(p);
  }

  // Reset the captured handler before importing so each load is isolated.
  const deno = await import("./mocks/deno-runtime.ts");
  deno.__clearHandler();

  // A `Deno` GLOBAL, in addition to the per-function preamble binding.
  //
  // The preamble gives the function's own modules a local `Deno`, but a
  // `_shared` helper pointed at its real path is imported from disk and never
  // rewritten, so it can only see a global. `_shared/cron-auth.ts` is exactly
  // that: real source, under test, reading `Deno.env.get`. The stub is backed
  // by the same map `setEnv()` writes, so a test configures both the same way.
  //
  // The preamble's local binding SHADOWS this inside every rewritten module, so
  // nothing that worked before changes behaviour.
  (globalThis as { Deno?: unknown }).Deno = deno.__denoStub;

  // Q1714: the refund notice's email (a fetch to send-notification-email) is
  // recorded in mocks/shared.ts `notificationEmails`, never sent.
  (await import("./mocks/shared.ts")).installNotificationEmailFetch();

  const entryGenPath = join(GEN_DIR, entry.genName);
  try {
    // `?t=` cache-bust so repeated loads in one process re-evaluate the module.
    await import(/* @vite-ignore */ `${entryGenPath}?t=${Date.now()}`);
  } finally {
    // The graph has been evaluated + cached by vite; the temp files are no
    // longer needed on disk.
    for (const p of written) rmSync(p, { force: true });
  }

  const handler = deno.__getHandler();
  if (!handler) {
    throw new Error(
      `Edge function "${fnName}" did not call serve() — no handler captured`,
    );
  }
  if (opts.reuseModule) reusedHandlers.set(fnName, handler);
  return harnessFor(handler);
}

function harnessFor(handler: NonNullable<ReturnType<typeof import("./mocks/deno-runtime.ts").__getHandler>>): EdgeHarness {
  return {
    fetch: (req: Request) => Promise.resolve(handler(req)),
    request: (init = {}) => {
      const headers = new Headers(init.headers ?? {});
      let body: string | undefined;
      if (init.rawBody !== undefined) {
        body = init.rawBody;
      } else if (init.body !== undefined) {
        body = JSON.stringify(init.body);
        if (!headers.has("content-type")) {
          headers.set("content-type", "application/json");
        }
      }
      return new Request(init.url ?? "https://edge.test/fn", {
        method: init.method ?? "POST",
        headers,
        body,
      });
    },
  };
}
