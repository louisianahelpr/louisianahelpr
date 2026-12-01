import { isNativePlatform } from "@/lib/nativeInit";

/**
 * Owner 11-21 ("needs a back button to the left of browse jobs"), restored 12-01 (audit 11-30 round 2): the signed-out
 * Jobs board's back arrow to Home. The web has a Home to go back to (the landing); the app does not: Index.tsx sends a
 * native guest from "/" straight back to /browse (NativeRedirect), so an arrow there would loop. A capability, not a
 * look: the bar itself is the same AppTopBar on phone web and in the app (Q2836). Its own module (not
 * guestPublicFrame.ts, which rides in the boot chunk) so only the guest /browse chunk carries it: the /home critical
 * path sat 32 bytes under its budget (Q178). Guard: src/test/browsePhoneBackArrow1201.test.tsx.
 */
export const guestHasLandingPage = (): boolean => !isNativePlatform;
