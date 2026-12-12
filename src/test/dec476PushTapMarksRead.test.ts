/**
 * DEC-476: tapping a push never marked its notice read. The fan-out sent no notification id, so the tap handler
 * (src/lib/nativePush.ts) could only navigate, and the bell and app icon kept counting the notice.
 * The chain, every layer: the NEWEST fan_out_push_on_notification sends 'notification_id', NEW.id;
 * send-push-notification carries it into the APNs payload; the tap (not a swipe-away) marks that row read.
 * Backend proof: src/test/pglite/pushCarriesNotificationId.pglite.mjs (red with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261212174946_push_carries_notification_id.sql |       'notification_id', NEW.id |       'notification_ref', NEW.id
 * @mutate supabase/functions/send-push-notification/index.ts |     ...(payload.notification_id ? { notification_id: payload.notification_id } : {}), |
 * @mutate src/lib/nativePush.ts |           void markPushNoticeRead(action.notification?.data?.notification_id); |
 * @mutate src/lib/nativePush.ts |   const { error } = await supabase.from("notifications").update({ read: true }).eq("id", id).select("id"); |   const { error } = await supabase.from("notifications").select("id").eq("id", id);
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const REPO = resolve(__dirname, "..", "..");
const read = (p: string) => readFileSync(resolve(REPO, p), "utf8");

describe("DEC-476: a push tap marks its notice read", () => {
  it("the newest fan-out sends the notice's id in the push body", () => {
    const fn = effectiveDefs(resolve(REPO, "supabase", "migrations")).get("fan_out_push_on_notification");
    expect(fn).toBeTruthy();
    const body = blankSqlComments(fn!.stmt);
    expect(body.length).toBeGreaterThan(3000);
    const post = body.slice(body.indexOf("net.http_post"));
    expect(post).toMatch(/body := jsonb_build_object\([\s\S]*'thread_id', NEW\.type,\s*'notification_id', NEW\.id\s*\)/);
  });

  it("send-push-notification carries it into the APNs payload", () => {
    const src = blankComments(read("supabase/functions/send-push-notification/index.ts"));
    expect(src).toMatch(/interface PushPayload \{[\s\S]*notification_id\?: string[\s\S]*?\}/);
    const aps = src.slice(src.indexOf("const apsBody = {"), src.indexOf("const res = await fetch(`https://${apnsHost}"));
    expect(aps.length).toBeGreaterThan(200);
    expect(aps).toContain("...(payload.notification_id ? { notification_id: payload.notification_id } : {}),");
    // The device payload is the caller's payload plus translated text, so the id survives into it.
    expect(src).toContain("const devicePayload: PushPayload = { ...payload, ...deviceText }");
  });

  it("the tap (not a swipe-away) marks that row read", () => {
    const src = blankComments(read("src/lib/nativePush.ts"));
    const tap = src.slice(src.indexOf('"pushNotificationActionPerformed"'));
    const dismiss = tap.indexOf('if (actionId === "dismiss") return;');
    const mark = tap.indexOf("void markPushNoticeRead(action.notification?.data?.notification_id);");
    expect(dismiss).toBeGreaterThan(0);
    expect(mark).toBeGreaterThan(dismiss);
    expect(mark).toBeLessThan(tap.indexOf("navigate("));
    const helper = src.slice(src.indexOf("export async function markPushNoticeRead"), src.indexOf("export async function markPushNoticeRead") + 600);
    expect(helper).toContain('supabase.from("notifications").update({ read: true }).eq("id", id).select("id")');
    expect(helper).toMatch(/if \(error\) report\(error/);
  });
});
