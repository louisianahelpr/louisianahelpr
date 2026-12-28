/**
 * Stripe Embedded Checkout on the WEBSITE (owner 2026-11-27: "checkout should never leave the app/site, like
 * Vinted/Depop"; plan ~/.lh-shots/in-app-pay-plan-1127.md, phase W).
 *
 * Every flow keeps its Checkout Session: the same line items, metadata, expiry, tax, wallet customer and webhook
 * (`checkout.session.completed` fires the same for an embedded session). The only differences are how the page is
 * shown and how it hands back:
 *
 *   hosted   (today, and ALWAYS for the native app and old builds): `success_url` + `cancel_url`, answered `{ url }`.
 *   embedded (the website, behind the `embedded_checkout` switch):  `ui_mode: "embedded"` + `return_url`, answered
 *            `{ client_secret, publishable_key }`; the page mounts Stripe's form inside our own sheet.
 *
 * Old app builds only understand `{ url }`, so a request gets an embedded page only when it ASKS for one
 * (`embedded: true`, sent by the new web client only), is not native, the switch is on for the verified caller,
 * and a publishable key exists for the Stripe mode the session is made in. Any other request is answered exactly as
 * before. A failed switch read is "off" (featureEnabledForUser fails closed), so a failure here can only ever fall
 * back to the hosted page, never refuse a payment.
 */
import { isNativeRequest } from "./appUrl.ts";
import { featureEnabledForUser, type FeatureSwitchClient, type VerifiedUser } from "./featureSwitch.ts";
import { sessionIdMode, type StripeMode } from "./stripeMode.ts";

export type CheckoutSurface = "hosted" | "embedded";

/** The hidden switch (src/config/featureSwitches.ts; created 'testers' by its migration). */
const EMBEDDED_CHECKOUT_SWITCH = "embedded_checkout";

/**
 * The TEST-mode publishable key of the Helpr Stripe account (acct_1RQbAfKp2H4b7tEC). A publishable key is public by
 * design (Stripe.js ships it to every browser); it can only create tokens, never read or move money. Read from the
 * apiKey Stripe itself embeds in a test Checkout page, 2026-11-27. STRIPE_TEST_PUBLISHABLE_KEY overrides it.
 */
const TEST_PUBLISHABLE_KEY = "pk_test_51RQbAfKp2H4b7tECIl2pb9vmX7zyykkOuv8vDNvUFqT0IJfHb0LWRdZCVznH60rbZstlOK8W1vhLCSH9hKTNpZFM008UyHetLA";

/**
 * The publishable key for one Stripe mode, or null when none is configured (or it is not a key of THAT mode: a
 * test key on a live session would show Stripe's test form against a live payment). LIVE has no committed default:
 * it comes from the STRIPE_PUBLISHABLE_KEY secret, and until that is set every live request stays on the hosted page.
 */
function publishableKeyFor(mode: StripeMode): string | null {
  const raw = (mode === "live"
    ? Deno.env.get("STRIPE_PUBLISHABLE_KEY")
    : Deno.env.get("STRIPE_TEST_PUBLISHABLE_KEY") ?? TEST_PUBLISHABLE_KEY)?.trim();
  return raw && new RegExp(`^pk_${mode}_[A-Za-z0-9]+$`).test(raw) ? raw : null;
}

/** The new web client asks with `embedded: true`; a native request never gets one, whatever it sends. */
function asksForEmbedded(body: unknown): boolean {
  return typeof body === "object" && body !== null && (body as { embedded?: unknown }).embedded === true
    && !isNativeRequest(body);
}

/** Which page this request gets. "hosted" unless every condition in the header holds. */
export async function checkoutSurface(
  client: FeatureSwitchClient,
  user: VerifiedUser,
  body: unknown,
  mode: StripeMode,
): Promise<CheckoutSurface> {
  if (!asksForEmbedded(body)) return "hosted";
  if (!publishableKeyFor(mode)) return "hosted";
  return (await featureEnabledForUser(client, EMBEDDED_CHECKOUT_SWITCH, user)) ? "embedded" : "hosted";
}

/**
 * Whether this caller could also have an EMBEDDED page open for the same payment, for a flow that must close the other
 * kind before making its own. Always for an embedded request; for a hosted one (the app, the sheet's "Pay on Stripe's
 * page") only while the switch covers the caller and a key exists. False means the flow runs exactly as it did before
 * embedded pages existed.
 */
export async function mayHaveBothKinds(
  client: FeatureSwitchClient,
  user: VerifiedUser,
  mode: StripeMode,
  surface: CheckoutSurface,
): Promise<boolean> {
  if (surface === "embedded") return true;
  return publishableKeyFor(mode) !== null && (await featureEnabledForUser(client, EMBEDDED_CHECKOUT_SWITCH, user));
}

/**
 * The redirect half of `checkout.sessions.create`'s params. Embedded: Stripe sends the buyer's tab to `return_url`
 * (our own page, never tagged native: only the website mounts it) once paid; there is no cancel page, the sheet's
 * own close button is the way back. Hosted: exactly today's pair.
 *
 * The caller builds every URL with buildRedirectUrl on a LITERAL path (src/test/deepLinkOneRouter.test.ts proves each
 * one is a route the app serves), so this only picks: `hosted` is today's {success_url, cancel_url} as built,
 * `returnUrl` the embedded return page (built with native = false).
 */
export function surfaceRedirects(
  surface: CheckoutSurface,
  hosted: { success_url: string; cancel_url: string },
  returnUrl: string,
): { ui_mode: "embedded"; return_url: string } | { success_url: string; cancel_url: string } {
  return surface === "embedded" ? { ui_mode: "embedded", return_url: returnUrl } : hosted;
}

/** Suffix for an idempotency key, so two taps in one second asking for different surfaces never share a key. */
export function surfaceKeySuffix(surface: CheckoutSurface): string {
  return surface === "embedded" ? ":embedded" : "";
}

type SessionLike = {
  id?: string | null; status?: string | null; ui_mode?: string | null; url?: string | null; client_secret?: string | null;
  metadata?: Record<string, string> | null;
};

/**
 * True when an existing OPEN session can be handed to this request as it is: an embedded session (with its client
 * secret) to an embedded request, a hosted session (with its url) to anyone else. A session of the other kind is
 * not reusable: the caller closes it first, then makes a new one, exactly as for a page that changed.
 */
export function pageServes(session: SessionLike, surface: CheckoutSurface): boolean {
  if (session.status !== "open") return false;
  return surface === "embedded"
    ? session.ui_mode === "embedded" && typeof session.client_secret === "string" && session.client_secret.length > 0
    : session.ui_mode !== "embedded" && typeof session.url === "string" && session.url.length > 0;
}

/**
 * The answer for a page `pageServes` accepted (or one just made for this surface). The publishable key is the one of
 * the mode the SESSION is in (read from its id), so the form and the session can never disagree on mode.
 */
export function pageAnswer(session: SessionLike, surface: CheckoutSurface): { url: string } | { client_secret: string; publishable_key: string } | null {
  if (surface === "hosted") return typeof session.url === "string" && session.url ? { url: session.url } : null;
  const mode = sessionIdMode(session.id ?? null);
  const key = mode ? publishableKeyFor(mode) : null;
  return key && typeof session.client_secret === "string" && session.client_secret
    ? { client_secret: session.client_secret, publishable_key: key }
    : null;
}

/**
 * True when an open page is of the OTHER kind than this request's surface. Decided on `ui_mode` alone, never on the
 * client secret (lh-money-escrow review 11-27: a retrieve is not relied on to carry it), so an embedded page is never
 * taken for a hosted one.
 */
function isOtherKind(session: SessionLike, surface: CheckoutSurface): boolean {
  return (session.ui_mode === "embedded") !== (surface === "embedded");
}

/** The two Checkout Session calls the page helpers below make (the caller's Stripe client, in the caller's mode). */
type SessionsApi = {
  retrieve(id: string): Promise<SessionLike>;
  expire(id: string): Promise<unknown>;
};

/**
 * One payable page per payment, for a flow whose idempotency key is per intent but which keeps no page pointer on a row
 * (the job tip). The two kinds of page carry different keys (surfaceKeySuffix), so the same intent opened on the
 * website after the app could leave two open pages, each able to charge. Each candidate (`ids`: the pages the flow has
 * recorded for this same intent) that is OPEN and of the OTHER kind is closed before the caller makes its page. A page
 * of another Stripe mode is skipped unread (this client could not read it, and the mode is fixed per payer).
 *
 *   "go"        nothing payable of the other kind is left;
 *   "paid"      Stripe refused to close one and a re-read says it is complete: that payment went through;
 *   "try_again" Stripe refused to close one and the re-read says it is still open (a 5xx, a dropped connection).
 *
 * `alsoClose` (optional) names an OPEN page of the SAME kind that must close too: one made for this intent with other
 * details (the gift's note or card design), which the caller's new idempotency key will not reuse.
 *
 * `paidCounts` (optional, the job tip): a page already paid, its row not told yet, answers "paid" at once, so the same
 * payment asked for again is never a second page.
 *
 * A failed read throws (the caller's 500): never "paid", never a page.
 */
export async function closeOtherKindOpenPages(
  sessions: SessionsApi,
  ids: Array<string | null | undefined>,
  mode: StripeMode,
  surface: CheckoutSurface,
  event: string,
  alsoClose?: (page: SessionLike) => boolean,
  paidCounts = false,
): Promise<"go" | "paid" | "try_again"> {
  for (const id of new Set(ids)) {
    if (!id || sessionIdMode(id) !== mode) continue;
    const page = await sessions.retrieve(id);
    if (paidCounts && page.status === "complete") return "paid";
    if (page.status !== "open" || !(isOtherKind(page, surface) || alsoClose?.(page) === true)) continue;
    try {
      await sessions.expire(id);
      // A donor whose first link stopped working can be traced to the close (lh-silent-failure review of Q2860 #4).
      console.log(JSON.stringify({ event: `${event}_closed`, session: id, why: isOtherKind(page, surface) ? "other_kind" : "details_changed" }));
    } catch (e) {
      console.error(JSON.stringify({ event: `${event}_expire_refused`, session: id, detail: String(e).slice(0, 200) }));
      const again = await sessions.retrieve(id);
      if (again.status === "complete") return "paid";
      // Closed meanwhile (another request, or it ran out): nothing payable is left.
      if (again.status === "expired") continue;
      return "try_again";
    }
  }
  return "go";
}

/**
 * Was one of these pages already paid? A payment is recorded when Stripe's notice reaches us, seconds after it is made;
 * until then its row still says "pending", and a payer asking again (a new attempt id: the screen was drawn again)
 * would be given a second page for what they just paid. Stripe itself knows at once. A failed read throws: no new page
 * is opened on a guess.
 */
export async function anyPagePaid(sessions: SessionsApi, ids: Array<string | null | undefined>, mode: StripeMode): Promise<boolean> {
  for (const id of new Set(ids)) {
    if (!id || sessionIdMode(id) !== mode) continue;
    if ((await sessions.retrieve(id)).status === "complete") return true;
  }
  return false;
}

/** How many pages one request may make while Stripe keeps replaying closed ones (each a deterministic `:after:` key). */
const MAX_PAGES_PER_REQUEST = 8;

/**
 * Makes the caller's page and decides on its LIVE status. A repeated idempotency key makes Stripe answer with the
 * SAVED body of the first create, which still says "open" (with its url / client secret) after that page was closed
 * or paid, so the page is read again after every create:
 *   open     -> { kind: "open", session } (the create's own body, which carries the url / client secret);
 *   complete -> { kind: "paid" }: that payment went through, never shown again;
 *   expired  -> a new page keyed on the closed one (`:after:<id>`, deterministic, so a double tap still collapses onto
 *               one page), at most MAX_PAGES_PER_REQUEST pages in all, then { kind: "try_again" }.
 * A failed create or read throws (the caller's 500).
 */
export async function openLivePage<S extends SessionLike & { id: string }>(
  sessions: SessionsApi,
  open: (keyExtra: string) => Promise<S>,
  event: string,
): Promise<{ kind: "open"; session: S } | { kind: "paid" } | { kind: "try_again" }> {
  let session = await open("");
  for (let made = 1; ; made++) {
    const live = await sessions.retrieve(session.id);
    if (live.status === "complete") return { kind: "paid" };
    if (live.status !== "expired") return { kind: "open", session };
    console.log(JSON.stringify({ event: `${event}_replayed_closed`, session: session.id, made }));
    if (made >= MAX_PAGES_PER_REQUEST) return { kind: "try_again" };
    session = await open(`:after:${session.id}`);
  }
}
