import { useId, useMemo, useState } from "react"
import { Search } from "lucide-react"
import { cn } from "../../lib/utils"
import { formatYears, searchPeople, type FamilyGraph } from "../../lib/family"
import { Portrait } from "./PersonTile"

interface FindPersonProps {
  graph: FamilyGraph
  onSelect: (personId: string) => void
  relationTo?: (id: string) => string | null
  placeholder?: string
  autoFocus?: boolean
  /** Sits between the logo and the account button, so the list needs to be wider than the box */
  inHeader?: boolean
}

/** Beside the logo on a phone or tablet, where a row of its own would take room from the page. */
const IN_HEADER = "max-lg:absolute max-lg:left-29 max-lg:right-27 max-lg:top-2 max-lg:z-50 max-lg:mx-auto max-lg:w-auto max-lg:max-w-md sm:max-lg:left-58 sm:max-lg:right-30"

/** Type a few letters of anyone's name and go straight to them. */
export function FindPerson({ graph, onSelect, relationTo, placeholder = "Find anyone in the family", autoFocus, inHeader }: FindPersonProps) {
  const listId = useId()
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const results = useMemo(() => searchPeople(graph, query), [graph, query])
  const showing = open && query.trim().length > 0

  const choose = (id: string) => {
    setQuery("")
    setOpen(false)
    onSelect(id)
  }

  return (
    <div className={cn("relative w-full", inHeader && IN_HEADER)}>
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-earth-800 dark:text-sage-200" />
      <input
        type="text"
        role="combobox"
        aria-label={placeholder}
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && results[active] ? `${listId}-${active}` : undefined}
        autoFocus={autoFocus}
        autoComplete="off"
        value={query}
        placeholder={placeholder}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault()
            setActive((i) => Math.min(i + 1, results.length - 1))
          } else if (e.key === "ArrowUp") {
            e.preventDefault()
            setActive((i) => Math.max(i - 1, 0))
          } else if (e.key === "Enter" && results[active]) {
            e.preventDefault()
            choose(results[active].id)
            e.currentTarget.blur()
          } else if (e.key === "Escape") {
            setOpen(false)
          }
        }}
        className="h-12 w-full text-ellipsis rounded-full border border-black/5 bg-white/95 pl-11 pr-3 sm:pl-12 sm:pr-4 text-base text-earth-900 shadow-md outline-none placeholder:text-earth-800/80 focus:ring-2 focus:ring-primary-dark dark:border-white/10 dark:bg-dark-card dark:text-white dark:placeholder:text-sage-200/80 dark:focus:ring-primary"
      />
      {showing && (
        <ul
          id={listId}
          role="listbox"
          className={cn(
            "absolute inset-x-0 top-14 z-50 max-h-[45dvh] overflow-y-auto rounded-2xl border border-black/5 bg-white p-1.5 text-left shadow-2xl sm:max-h-[60dvh] dark:border-white/10 dark:bg-dark-card",
            inHeader && "max-sm:-left-26 max-sm:right-auto max-sm:w-[calc(100vw-1.5rem)]",
          )}
        >
          {results.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, so it wins over the input's blur
              onMouseDown={(e) => {
                e.preventDefault()
                choose(p.id)
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-3 rounded-xl p-2", i === active && "bg-sage-100 dark:bg-white/10")}
            >
              <Portrait person={p} size="xs" />
              <span className="min-w-0">
                <span className="block truncate font-medium text-earth-900 dark:text-white">
                  {p.fullName}
                  {p.maidenName && <span className="font-normal"> (née {p.maidenName})</span>}
                </span>
                <span className="block truncate text-sm text-earth-800 dark:text-sage-200">
                  {[formatYears(p), relationTo?.(p.id)].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
          {results.length === 0 && (
            <li className="p-4 text-earth-800 dark:text-sage-200">Nobody by that name yet. Try fewer letters, or just a first name.</li>
          )}
        </ul>
      )}
    </div>
  )
}
