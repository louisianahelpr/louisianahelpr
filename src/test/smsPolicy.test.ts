/**
 * SMS alerts: the pure policy (supabase/functions/_shared/smsPolicy.ts).
 * The privacy rule: a text is only ever a fixed phrase plus our own link.
 */
// @mutate supabase/functions/_shared/smsPolicy.ts | if (typeof jobId === "string" && UUID_RE.test(jobId)) return | if (typeof jobId === "string") return
// @mutate supabase/functions/_shared/smsPolicy.ts |   parts.push(spanish ? SMS_STOP_LINE_ES : SMS_STOP_LINE);\n  return parts.join(" "); |   return parts.join(" ");
// @mutate supabase/functions/_shared/smsPolicy.ts |   const spanish = input.language === "es"; |   const spanish = false;
import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import {
  buildSmsBody,
  classifyInboundKeyword,
  parseConfirmCode,
  smsLinkPath,
  twilioConfig,
  twilioSignature,
  twiml,
  SMS_HELP_REPLY,
  SMS_CONFIRM_HINT,
  SMS_OPTED_IN_REPLY,
  type SmsKind,
  SMS_KIND_PHRASES,
  SMS_KIND_PHRASES_ES,
} from "../../supabase/functions/_shared/smsPolicy";

// Every kind smsPolicy.ts can text (the list sms_kind_for returns, src/test/smsAlerts.test.ts), plus the opt-in.
const KINDS = Object.keys(SMS_KIND_PHRASES) as SmsKind[];
const JOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const APP = "https://www.louisianahelpr.com";

describe("buildSmsBody", () => {
  it("every kind fits one GSM-7 segment (<=160 chars, ASCII only) even on the first text", () => {
    expect(KINDS.length).toBeGreaterThan(9);
    for (const kind of KINDS) {
      const body = buildSmsBody({ kind, jobId: JOB, firstText: true, appUrl: APP, confirmCode: "0427" });
      expect(body.length, body).toBeLessThanOrEqual(160);
      expect(/^[\x20-\x7e]*$/.test(body), body).toBe(true);
      expect(body.startsWith("Louisiana Helpr: ")).toBe(true);
    }
  });

  // F499 (audit 11-10): every text ends with the one opt-out line, in one wording.
  // F498/F501: each fits one 160-character segment even with a job link.
  it("every text ends with 'Reply STOP to opt out.', in one wording, in one segment", () => {
    for (const kind of KINDS) {
      for (const firstText of [true, false]) {
        const body = buildSmsBody({ kind, jobId: JOB, firstText, appUrl: APP, confirmCode: "0427" });
        expect(body, body).toMatch(/ Reply STOP to opt out\.$/);
        expect(body, body).not.toMatch(/to cancel|STOP to stop|Msg&data/);
        expect(body.length, body).toBeLessThanOrEqual(160);
      }
    }
    for (const t of [SMS_HELP_REPLY, SMS_OPTED_IN_REPLY, SMS_CONFIRM_HINT]) expect(t, t).toMatch(/ Reply STOP to opt out\.$/);
  });

  it("MNO-14: a Spanish reader's text is Spanish whole, plain letters, one segment", () => {
    const said = Object.keys(SMS_KIND_PHRASES_ES) as SmsKind[];
    expect(said.sort()).toEqual(KINDS.filter((k) => k !== "confirm").sort());
    for (const kind of said) {
      const body = buildSmsBody({ kind, jobId: JOB, firstText: false, appUrl: APP, language: "es" });
      expect(body, body).toMatch(/ Responda STOP para cancelar\.$/);
      expect(/^[\x20-\x7e]*$/.test(body), body).toBe(true);
      expect(body.length, body).toBeLessThanOrEqual(160);
      expect(body, body).not.toContain(SMS_KIND_PHRASES[kind]);
    }
    expect(buildSmsBody({ kind: "message", firstText: false, appUrl: APP, language: "en" })).toMatch(/You have a new message\..*Reply STOP to opt out\.$/);
  });

  it("only a real uuid reaches the link; anything else falls back to /jobs", () => {
    // MNO-06 (messages audit 12-27): the job's own page, for the poster and the Helpr alike.
    for (const kind of ["job_offer", "application", "job_update", "job_cancelled", "starting_soon"] as const) {
      expect(smsLinkPath(kind, JOB), kind).toBe(`/jobs/${JOB}`);
    }
    expect(smsLinkPath("job_offer", "123 Main St, Baton Rouge")).toBe("/jobs");
    expect(smsLinkPath("job_offer", `${JOB}&x=Lexi`)).toBe("/jobs");
    expect(smsLinkPath("message", JOB)).toBe("/messages");
    // MSG-10 (audit 12-25): the poster's failed payment opens the job to pay for, never Earnings.
    expect(smsLinkPath("payment_problem", JOB)).toBe(`/jobs/${JOB}`);
    expect(smsLinkPath("payment_problem", null)).toBe("/posts");
    expect(smsLinkPath("money_problem", JOB)).toBe("/profile?tab=earnings");
  });

  it("the signature takes no free text at all (title/body cannot be passed)", () => {
    // A compile-time property, checked at run time too: extra fields are ignored.
    const body = buildSmsBody({ kind: "job_update", jobId: JOB, firstText: false, appUrl: APP, ...({ title: "Lexi Lombas is on the way", message: "123 Main St" } as object) } as Parameters<typeof buildSmsBody>[0]);
    expect(body).not.toMatch(/Lexi|Main St/);
  });
});

describe("the double opt-in text", () => {
  it("asks for YES and carries the disclosures, with no link", () => {
    const t = buildSmsBody({ kind: "confirm", firstText: false, appUrl: APP, confirmCode: "0427" });
    expect(t).toMatch(/Reply YES 0427 /);
    expect(t.length).toBeLessThanOrEqual(160);
    expect(() => buildSmsBody({ kind: "confirm", firstText: false, appUrl: APP })).toThrow();
    expect(() => buildSmsBody({ kind: "confirm", firstText: false, appUrl: APP, confirmCode: "42" })).toThrow();
    expect(t).toMatch(/Msg frequency varies/);
    expect(t).toMatch(/Msg & data rates may apply\. Reply HELP for help\. Reply STOP to opt out\.$/);
    expect(t).toMatch(/HELP/);
    expect(t).toMatch(/STOP/);
    expect(t).not.toMatch(/https?:/);
    expect(classifyInboundKeyword("Yes")).toBe("start");
    expect(classifyInboundKeyword("YES 0427")).toBe("start");
    expect(parseConfirmCode("yes 0427")).toBe("0427");
    expect(parseConfirmCode(" YES  0427. ")).toBe("0427");
    expect(parseConfirmCode("YES")).toBeNull();
    expect(parseConfirmCode("YES 12345")).toBeNull();
    expect(parseConfirmCode("STOP 0427")).toBeNull();
  });
});

describe("classifyInboundKeyword", () => {
  it("matches the whole body, any case", () => {
    expect(classifyInboundKeyword(" Stop ")).toBe("stop");
    expect(classifyInboundKeyword("UNSUBSCRIBE")).toBe("stop");
    expect(classifyInboundKeyword("stop.")).toBe("stop");
    expect(classifyInboundKeyword("start")).toBe("start");
    expect(classifyInboundKeyword("help")).toBe("help");
    expect(classifyInboundKeyword("don't stop")).toBeNull();
    expect(classifyInboundKeyword(undefined)).toBeNull();
  });
});

describe("twilioConfig", () => {
  it("is null unless all three secrets are present and well-formed", () => {
    const full: Record<string, string> = {
      TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
      TWILIO_AUTH_TOKEN: "t",
      TWILIO_MESSAGING_SERVICE_SID: "MG" + "b".repeat(32),
    };
    expect(twilioConfig((k) => full[k])).not.toBeNull();
    for (const k of Object.keys(full)) {
      const partial = { ...full, [k]: "" };
      expect(twilioConfig((x) => partial[x]), k).toBeNull();
    }
    expect(twilioConfig((k) => (k === "TWILIO_ACCOUNT_SID" ? "PN123" : full[k]))).toBeNull();
  });
});

describe("twilioSignature", () => {
  it("matches Twilio's documented algorithm (independent HMAC-SHA1 in node:crypto)", async () => {
    const url = "https://example.supabase.co/functions/v1/twilio-inbound";
    const params = { To: "+18005550100", From: "+12255550123", Body: "STOP", AccountSid: "AC1" };
    const data = url + Object.keys(params).sort().map((k) => k + params[k as keyof typeof params]).join("");
    const expected = createHmac("sha1", "secret").update(data).digest("base64");
    expect(await twilioSignature("secret", url, params)).toBe(expected);
    expect(await twilioSignature("other", url, params)).not.toBe(expected);
  });
});

describe("twiml", () => {
  it("escapes the reply", () => {
    expect(twiml("a & <b>")).toContain("<Message>a &amp; &lt;b&gt;</Message>");
    expect(twiml()).toContain("<Response></Response>");
    expect(SMS_HELP_REPLY.length).toBeLessThanOrEqual(160);
    // The opt-in confirmation (Twilio A2P review, owner 2026-10-23): one GSM-7 segment, plain ASCII, the brand
    // name, frequency, rates, HELP and STOP.
    expect(SMS_OPTED_IN_REPLY.length).toBeLessThanOrEqual(160);
    expect(SMS_OPTED_IN_REPLY).toMatch(/^[\x20-\x7e]+$/);
    expect(SMS_OPTED_IN_REPLY).toMatch(/^Louisiana Helpr: /);
    expect(SMS_OPTED_IN_REPLY).toMatch(/Msg frequency varies\. Msg & data rates may apply\. Reply HELP for help\. Reply STOP to opt out\.$/);
  });
});
