import { supabase } from "@/integrations/supabase/client";

/**
 * Give the 6-digit code from the member's authenticator app (SEC-05). Null when it was right: the session is then fully
 * signed in, and its sign-in time is now, which is what deleting an account asks for
 * (supabase/functions/_shared/recentSignIn.ts). Otherwise the error.
 */
export async function giveTwoStepCode(code: string): Promise<Error | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return error;
  const factor = data?.totp.find((f) => f.status === "verified");
  if (!factor) return new Error("no verified authenticator app");
  return (await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })).error;
}
