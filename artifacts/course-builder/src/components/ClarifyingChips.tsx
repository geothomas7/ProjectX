import { Button } from "@/components/ui/button";

interface Props {
  options: string[] | null | undefined;
  onPick: (option: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  testIdPrefix?: string;
  className?: string;
}

/**
 * Renders the standard "answer chips" surface for any clarifying question
 * the AI emits. Used by Plan (chat thread + banner), Generate (mid-gen
 * banner), and the Editor's per-block "Improve with AI" popover.
 *
 * Renders nothing when `options` is empty/null so the freeform input
 * stays the only path forward.
 */
export function ClarifyingChips({ options, onPick, disabled, ariaLabel, testIdPrefix = "chip-clarifying", className }: Props) {
  if (!options || options.length === 0) return null;
  return (
    <div
      className={`flex flex-wrap gap-1.5 ${className ?? ""}`}
      role="group"
      aria-label={ariaLabel ?? "Suggested answers"}
      data-testid={`${testIdPrefix}-group`}
    >
      {options.map((opt, i) => (
        <Button
          key={`${i}-${opt}`}
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs rounded-full"
          disabled={disabled}
          onClick={() => onPick(opt)}
          data-testid={`${testIdPrefix}-${i}`}
        >
          {opt}
        </Button>
      ))}
    </div>
  );
}
