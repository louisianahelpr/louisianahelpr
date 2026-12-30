import { Button } from "@/components/ui/button";

/** JWO-21: on the job page, the Tip right under the line about tips. The size of that page's bar buttons (jobStepMenu.tsx). */
export function TipUnderLineButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="wrap" className="w-full rounded-full px-4 text-ds-15" data-tip-under-line="" onClick={onClick}>
      {label}
    </Button>
  );
}
