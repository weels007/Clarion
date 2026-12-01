import { useEffect, useState } from "react";

/**
 * A button that asks twice. The first press arms it, the second sends, and
 * arming lapses after six seconds so a stray press cannot sit there armed.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled = false,
  busy = false,
  danger = false,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  busy?: boolean;
  danger?: boolean;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) {
      return;
    }
    const timer = window.setTimeout(() => setArmed(false), 6_000);
    return () => window.clearTimeout(timer);
  }, [armed]);

  const className = danger ? "button button--danger" : "button button--quiet";

  return (
    <button
      type="button"
      className={className}
      disabled={disabled || busy}
      aria-live="polite"
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {busy ? "Sending…" : armed ? confirmLabel : label}
    </button>
  );
}
