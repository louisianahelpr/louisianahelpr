import { useRecordAppOpen } from "@/lib/appSignIns";

/**
 * App sign-ins (owner 2026-11-20), in their own chunk (home trim, 2026-12-01).
 *
 * useRecordAppOpen is a no-op on the web (record_app_open is the native app's), yet appSignIns.ts sat in main.tsx's
 * static closure, so every page downloaded it before first paint. SessionManager now mounts this component only in
 * the native app, beside NativePushSetup, where the chunk is read from the app bundle.
 */
export default function AppOpenRecorder({ userId }: { userId: string | undefined }) {
  useRecordAppOpen(userId);
  return null;
}
