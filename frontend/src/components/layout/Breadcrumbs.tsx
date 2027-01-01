import { Link } from "@tanstack/react-router"
import { ChevronRight, Home } from "lucide-react"

export interface BreadcrumbItem {
  label: string
  onClick?: () => void
  active?: boolean
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[]
}

export function Breadcrumbs({ items }: BreadcrumbsProps) {
  if (items.length === 0) return null

  return (
    <nav aria-label="Where you are" className="flex w-fit max-w-full items-center whitespace-nowrap text-xs sm:text-sm font-medium text-sage-400 dark:text-dark-text-muted bg-white dark:bg-dark-card px-3 sm:px-4 py-2 pointer-coarse:py-0.5 rounded-full border border-sage-200 dark:border-dark-border shadow-sm">
      <Link to="/home" aria-label="Home" className="flex flex-shrink-0 items-center justify-center p-1 pointer-coarse:min-w-10 pointer-coarse:-ml-2 transition-colors hover:text-primary-dark dark:hover:text-primary">
        <Home className="h-4 w-4" />
      </Link>
      {items.map((item, i) => (
        <span key={i} className={`flex items-center ${item.active ? "min-w-0" : i < items.length - 2 ? "hidden sm:flex" : "max-w-[45%] flex-shrink-0"}`}>
          <ChevronRight className="h-4 w-4 text-sage-400 dark:text-dark-text-muted mx-1 flex-shrink-0" />
          {item.active ? (
            <span className="text-earth-900 dark:text-dark-text font-bold flex items-center gap-1.5 bg-primary/10 px-2 py-0.5 rounded-md text-primary-dark min-w-0 max-w-[200px]">
              <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block animate-pulse flex-shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
          ) : (
            <button
              onClick={item.onClick}
              className="hover:text-primary-dark dark:hover:text-primary transition-colors min-w-0 max-w-[200px] truncate"
            >
              {item.label}
            </button>
          )}
        </span>
      ))}
    </nav>
  )
}
