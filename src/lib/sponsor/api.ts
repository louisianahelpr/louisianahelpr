/**
 * 25 Days of Louisiana Giveaways: the page's and the admin's data layer.
 *
 * Every read and write goes through a server function; no sponsor table is
 * readable or writable by a browser (migration 20261109*_sponsor_25days):
 *   sponsor_public_state(p_ref)      anyone: on/off, the greeting brand for a
 *                                    matching ref, per-day COUNTS, the wall,
 *                                    approved testimonials, stats.
 *   sponsor_log_visit(...)           anyone: insert-only, rate limited.
 *   sponsor-25days (edge function)   anyone: the sign-up (validated, honeypot,
 *                                    rate limit, per-day cap) + the emails; and
 *                                    GET ?logo=<id> / ?photo=founder images.
 *   sponsor_admin_*                  admins only: src/pages/admin/sponsors/sponsorAdminApi.ts.
 *
 * DEV ONLY: `?demo=1` on a local dev server answers every call from made-up
 * sample data (sponsorDemoBackend.ts) so the page can be screenshotted before
 * its tables exist. `import.meta.env.DEV` is false in every built bundle, so
 * the demo module is never in a production build and no real visitor can
 * reach it.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import type { SponsorPublicState, SponsorSignupPayload, SponsorSubmitResult } from "./types";
import { loadModule, untilReload } from "@/lib/loadModule";

export interface SponsorBackend {
  publicState(ref: string | null): Promise<SponsorPublicState>;
  logVisit(ref: string | null, referrer: string | null, device: string): Promise<void>;
  submit(payload: SponsorSignupPayload, logo: File | null): Promise<SponsorSubmitResult>;
  logoUrl(signupId: string): string;
  founderPhotoUrl(): string;
  /** Where the "How to enter" button goes: sponsor_settings.entry_url (20261119200128), or null when not set yet. */
  entryUrl(): Promise<string | null>;
}

const FUNCTION = "sponsor-25days";
export const functionsBase = `${String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "")}/functions/v1/${FUNCTION}`;

function asState(data: unknown): SponsorPublicState {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const counts: Record<number, number> = {};
  const rawCounts = (d.day_counts && typeof d.day_counts === "object" ? d.day_counts : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(rawCounts)) {
    const day = Number(k);
    if (Number.isInteger(day) && typeof v === "number") counts[day] = v;
  }
  const stats = (d.stats && typeof d.stats === "object" ? d.stats : {}) as SponsorPublicState["stats"];
  return {
    on: d.on === true,
    greetingBrand: typeof d.greeting_brand === "string" && d.greeting_brand ? d.greeting_brand : null,
    dayCounts: counts,
    maxPerDay: typeof d.max_per_day === "number" ? d.max_per_day : null,
    wall: Array.isArray(d.wall) ? (d.wall as SponsorPublicState["wall"]) : [],
    testimonials: Array.isArray(d.testimonials) ? (d.testimonials as SponsorPublicState["testimonials"]) : [],
    stats,
    hasFounderPhoto: d.has_founder_photo === true,
  };
}

type LooseRpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
// A loose rpc signature: the sponsor_* arguments are nullable where the generated types mark them required. Every
// call below names its function as a literal so src/test/rpcErrorCopyCoverage.test.ts can read it.
const sb = supabase as unknown as LooseRpc;
const ok = <T,>(res: { data: unknown; error: unknown }): T => unwrap(res as Parameters<typeof unwrap>[0]) as T;

/** Only a real https link is used; anything else falls back to the Facebook Page. */
export function safeEntryUrl(v: unknown): string | null {
  return typeof v === "string" && /^https:\/\/\S+$/.test(v) ? v : null;
}

const realBackend: SponsorBackend = {
  async publicState(ref) {
    return asState(ok(await sb.rpc("sponsor_public_state", { p_ref: ref })));
  },
  async entryUrl() {
    const v = ok<unknown>(await sb.rpc("giveaway_entry_url"));
    return safeEntryUrl(v);
  },
  async logVisit(ref, referrer, device) {
    ok(await sb.rpc("sponsor_log_visit", { p_ref: ref, p_referrer: referrer, p_device: device }));
  },
  async submit(payload, logo) {
    const form = new FormData();
    form.append("payload", JSON.stringify(payload));
    if (logo) form.append("logo", logo, logo.name);
    const { data, error } = await supabase.functions.invoke(FUNCTION, { body: form });
    if (!error && data && (data as { ok?: boolean }).ok === true) {
      const d = data as { days?: number[]; any_day?: boolean };
      return { ok: true, days: Array.isArray(d.days) ? d.days : payload.days, anyDay: d.any_day === true };
    }
    // A FunctionsHttpError carries the response: read our own error shape from it.
    let body: Record<string, unknown> | null = null;
    const ctx = (error as { context?: Response } | null)?.context;
    if (ctx && typeof ctx.json === "function") {
      body = await ctx.json().catch(() => null);
    }
    const status = ctx?.status ?? 0;
    if (status === 429) return { ok: false, kind: "rateLimited" };
    if (body?.error === "full" && Array.isArray(body.full_days)) return { ok: false, kind: "full", fullDays: body.full_days as number[] };
    if (body?.error === "day_closed" && Array.isArray(body.closed_days)) return { ok: false, kind: "closed", closedDays: body.closed_days as number[] };
    if (body?.error === "invalid" && body.fields && typeof body.fields === "object") {
      return { ok: false, kind: "invalid", errors: body.fields as Record<string, never> };
    }
    return { ok: false, kind: "error" };
  },
  logoUrl(signupId) {
    return `${functionsBase}?logo=${encodeURIComponent(signupId)}`;
  },
  founderPhotoUrl() {
    return `${functionsBase}?photo=founder`;
  },

};

// The sample backend loads only on the local dev server with ?demo (B65: the import stays alone in its loader).
const sponsorDemoModule = () => loadModule(() => import("./sponsorDemoBackend"));
let demoPromise: Promise<SponsorBackend> | null = null;

/** The backend for this page load: the real one, or (local dev server + ?demo=1 only) the sample one. */
export async function sponsorBackend(): Promise<SponsorBackend> {
  if (import.meta.env.DEV && typeof window !== "undefined" && new URLSearchParams(window.location.search).has("demo")) {
    demoPromise ??= sponsorDemoModule().then((m) => m ?? untilReload()).then((m) => m.createDemoBackend());
    return demoPromise;
  }
  return realBackend;
}

/** Coarse device type only (no fingerprinting): phone, tablet or desktop. */
export function coarseDevice(ua: string): "phone" | "tablet" | "desktop" {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return "phone";
  return "desktop";
}

/** The referring site's origin only (no path or query, which can carry personal data). */
export function coarseReferrer(referrer: string): string | null {
  if (!referrer) return null;
  try {
    const u = new URL(referrer);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin.slice(0, 200);
  } catch {
    // Unparseable referrer: record none rather than a raw string.
    return null;
  }
}
