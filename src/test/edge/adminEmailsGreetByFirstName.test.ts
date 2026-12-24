/**
 * FTU-1676: admin-user-actions greeted members by full name ("Hey Jane Marie Smith,") while admin-support-reply and
 * send-account-status-email used the first name. All three member-email senders now share _shared/greetingName.ts.
 * @mutate supabase/functions/admin-user-actions/index.ts | const greetingName = getGreetingName(profile.full_name) | const greetingName = profile.full_name
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const GREETING_PATH = "../../../supabase/functions/_shared/greetingName.ts";
const { getGreetingName } = (await import(/* @vite-ignore */ GREETING_PATH)) as {
  getGreetingName(fullName?: string | null): string;
};
const actions = readFileSync(resolve(__dirname, "../../../supabase/functions/admin-user-actions/index.ts"), "utf8");

describe("FTU-1676: admin emails greet by first name", () => {
  it("first name, or 'there'", () => {
    expect(getGreetingName("Jane Marie Smith")).toBe("Jane");
    expect(getGreetingName("")).toBe("there");
    expect(getGreetingName(null)).toBe("there");
    expect(getGreetingName("Helpr Team")).toBe("there");
    expect(getGreetingName("J")).toBe("there");
  });

  it("admin-user-actions never greets with the full name", () => {
    expect(actions).not.toMatch(/greetingName:\s*fullName/);
    expect(actions).toContain("const greetingName = getGreetingName(profile.full_name)");
  });
});
