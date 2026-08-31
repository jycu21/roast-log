import { useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useQuickEntryIntent } from "./quick-entry-intent";

/**
 * The one action that sits in every masthead.
 *
 * Quick entry is state rather than a route (see quick-entry-intent), and the
 * overlay itself belongs to the roasts feature, so a page that is not the roast
 * log cannot render it. This raises the intent and navigates to the page that
 * owns the form — which is why one button works from all four sections.
 */
export function QuickEntryButton({
  label = "Quick entry",
  ariaLabel,
  className = "",
}: {
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const quickEntry = useQuickEntryIntent();
  const navigate = useNavigate();

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => {
        quickEntry.request();
        void navigate({ to: "/roasts" });
      }}
      className={`flex cursor-pointer items-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark ${className}`}
    >
      <Plus size={15} aria-hidden />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}
