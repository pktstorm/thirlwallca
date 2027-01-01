import { cn } from "../../lib/utils"

interface GrowingInputProps {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}

/** A one-line box that wraps, so a long title can be read on a phone while it's typed. */
export function GrowingInput({ label, value, onChange, placeholder, className }: GrowingInputProps) {
  return (
    <div className="grid">
      {/* The same words, unseen, make the box tall enough */}
      <div aria-hidden className={cn("invisible col-start-1 row-start-1 whitespace-pre-wrap [overflow-wrap:anywhere]", className)}>
        {value || placeholder}{" "}
      </div>
      <textarea
        aria-label={label}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault()
        }}
        placeholder={placeholder}
        className={cn("col-start-1 row-start-1 resize-none overflow-hidden [overflow-wrap:anywhere]", className)}
      />
    </div>
  )
}
