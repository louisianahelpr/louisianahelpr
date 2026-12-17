import { useEffect, useState } from "react";
import { getBiometryLabel } from "@/lib/biometricGate";

/**
 * FTU-0612: what THIS phone asks for (Face ID, Touch ID, a fingerprint), as the lock screen does (AppLockGate); null
 * (no biometry, or not read yet) reads neutral words, never "Face ID" on an Android phone. Moved out of SecurityTab
 * (2026-12-16, size ratchet).
 */
export function useBiometryLabel(): string | null {
  const [biometryLabel, setBiometryLabel] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getBiometryLabel().then((label) => { if (!cancelled) setBiometryLabel(label); });
    return () => { cancelled = true; };
  }, []);
  return biometryLabel;
}
