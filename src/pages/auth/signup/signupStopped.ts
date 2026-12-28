import { AhaEvent, track } from "@/lib/analytics";
import { ppoTrackingProps } from "@/lib/ppoAttribution";

/** What stopped "Create account". Names only: never what was typed, never the server's own words. */
export type SignupStop =
  | "firstName" | "lastName" | "email" | "emailTypo" | "password" | "terms" | "age"
  /** The password was refused after the tap: known from a leak, or by the server's own rule. */
  | "passwordLeaked" | "passwordRefused"
  /** Tapped again inside the minute after a try ("please wait"). */
  | "wait"
  /** Anything else the server or the connection refused. */
  | "server";

/**
 * GRO-07: not one form error was recorded from Nov 9 to Dec 27, because the form's own checks stop the tap before the
 * code that records. Every stop goes through here now, so we can see which field people give up on.
 */
export function noteSignupStopped(fields: SignupStop[]): void {
  if (fields.length > 0) track(AhaEvent.SignupStepValidationFailed, { step: 1, error_fields: fields, ...ppoTrackingProps() });
}
