/** PayoutSetupForm's loading bars while the payout status is read (the status card and its action row). */
export function PayoutStatusBones() {
  return (
    <>
      <div
        className="h-16 rounded-ds-md motion-safe:animate-pulse"
        style={{
          background: "var(--surface-premium)",
          border: "0.5px solid hsl(var(--olivewood) / 0.10)",
          boxShadow: "var(--elev-inset-gloss)",
        }}
      />
      <div
        className="h-10 rounded-ds-md motion-safe:animate-pulse"
        style={{
          background: "var(--surface-premium)",
          border: "0.5px solid hsl(var(--olivewood) / 0.08)",
        }}
        />
    </>
  );
}
