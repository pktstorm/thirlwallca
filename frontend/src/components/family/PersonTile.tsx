import { Link } from "@tanstack/react-router"
import { cn } from "../../lib/utils"
import { formatYears, type FamilyPerson } from "../../lib/family"

const SIZES = {
  xs: "h-10 w-10 text-sm",
  sm: "h-14 w-14 text-lg sm:h-16 sm:w-16",
  md: "h-20 w-20 text-2xl",
  xl: "h-24 w-24 text-3xl sm:text-4xl sm:h-32 sm:w-32",
}

// Muted tints, one per surname, so branches of the family read as families.
const TINTS = [
  "bg-[#dfe8df] text-[#33513f] dark:bg-[#2c4636] dark:text-[#cfe3d6]",
  "bg-[#e9dfcd] text-[#5b4a2e] dark:bg-[#4a3f2b] dark:text-[#ecdfc6]",
  "bg-[#dbe4ea] text-[#33505f] dark:bg-[#2b414c] dark:text-[#cde0ea]",
  "bg-[#eadbd3] text-[#6a4434] dark:bg-[#50382e] dark:text-[#efd9cd]",
  "bg-[#e4e4cf] text-[#525429] dark:bg-[#424428] dark:text-[#e5e6c5]",
  "bg-[#e3dce7] text-[#55416a] dark:bg-[#3f344b] dark:text-[#e3d6ee]",
]

function tintFor(surname: string): string {
  let hash = 0
  for (const char of surname) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return TINTS[hash % TINTS.length]!
}

/** Round photo, or initials. `scenePid` marks it as something the scene can glide around. */
export function Portrait({
  person,
  size,
  scenePid,
  className,
}: {
  person: FamilyPerson
  size: keyof typeof SIZES
  scenePid?: string
  className?: string
}) {
  const shared = cn("block shrink-0 rounded-full border-[3px] border-white shadow-md dark:border-[#33503f]", SIZES[size], className)
  if (person.photoUrl) {
    return <img src={person.photoUrl} alt="" data-pid={scenePid} className={cn(shared, "bg-sage-100 object-cover")} />
  }
  return (
    <span
      aria-hidden
      data-pid={scenePid}
      className={cn(shared, "flex! items-center justify-center font-serif font-medium", tintFor(person.lastName))}
    >
      {person.firstName.charAt(0)}
      {person.lastName.charAt(0)}
    </span>
  )
}

/** A relative in the scene. The whole tile is a real link: tap to step to them. */
export function PersonTile({
  person,
  size = "sm",
  relation,
  hint,
  inScene = true,
  tight = false,
}: {
  person: FamilyPerson
  size?: "sm" | "md"
  relation?: string | null
  hint?: string | null
  inScene?: boolean
  /** Four to a row on a phone, where a long surname only just fits */
  tight?: boolean
}) {
  return (
    <Link
      to="/tree/$personId"
      params={{ personId: person.id }}
      data-out={inScene ? person.id : undefined}
      className={cn(
        "group flex flex-col items-center rounded-2xl px-1 py-2 text-center sm:px-2 outline-none transition-colors",
        "hover:bg-white/60 focus-visible:bg-white/80 focus-visible:ring-2 focus-visible:ring-primary-dark dark:hover:bg-white/10 dark:focus-visible:bg-white/15 dark:focus-visible:ring-primary",
        size === "md" ? "w-36" : tight ? "w-[5.4rem] sm:w-28" : "w-26 sm:w-28",
      )}
    >
      <Portrait
        person={person}
        size={size}
        scenePid={inScene ? person.id : undefined}
        className="transition-shadow group-hover:shadow-lg group-hover:ring-4 group-hover:ring-primary/50"
      />
      <span className="scene-text mt-2 w-full">
        <span className={cn("block break-words font-medium leading-tight text-earth-900 dark:text-white", size === "md" ? "text-base" : tight ? "text-xs sm:text-sm" : "text-sm")}>
          {person.firstName} {person.lastName}
        </span>
        <span className="mt-0.5 block text-xs text-earth-800 dark:text-sage-200">{formatYears(person)}</span>
        {relation && <span className="mt-0.5 block text-xs font-medium text-primary-dark dark:text-primary">{relation}</span>}
        {hint && <span className="mt-0.5 block text-xs text-earth-800/90 dark:text-sage-200/90">{hint}</span>}
      </span>
    </Link>
  )
}
