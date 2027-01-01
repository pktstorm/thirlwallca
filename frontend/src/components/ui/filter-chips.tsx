import { cn } from "../../lib/utils"

interface FilterChipsProps {
  /** What is being chosen, for screen readers */
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}

/** Pick one of a few filters. One joined bar with a mouse, separate chips that wrap neatly on a phone. */
export function FilterChips({ label, options, value, onChange }: FilterChipsProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-2 sm:gap-1 sm:rounded-xl sm:border sm:border-sage-200 sm:bg-white/80 sm:p-1 dark:sm:border-dark-border dark:sm:bg-dark-card/80"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors max-sm:border sm:text-xs",
            option.value === value
              ? "bg-primary/10 text-primary-dark max-sm:border-primary-dark dark:text-primary dark:max-sm:border-primary"
              : "text-sage-400 hover:text-earth-900 max-sm:border-sage-200 max-sm:bg-white dark:hover:text-dark-text dark:max-sm:border-dark-border dark:max-sm:bg-dark-card",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
