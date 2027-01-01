interface MasonryGridProps {
  children: React.ReactNode
}

export function MasonryGrid({ children }: MasonryGridProps) {
  return (
    <div className="columns-2 gap-3 sm:gap-4 lg:columns-3 xl:columns-4">
      {children}
    </div>
  )
}
