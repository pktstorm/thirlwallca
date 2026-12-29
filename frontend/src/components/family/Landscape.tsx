import type { Era } from "./era"

const BLEND = "transition-[fill,stop-color] duration-1000 motion-reduce:transition-none"

/**
 * Backdrop of border hills with the wall running over them. Colours follow the
 * era, and the hills rise as you climb to older generations.
 */
export function Landscape({ era, generation }: { era: Era; generation: number }) {
  const rise = Math.max(-2, Math.min(generation, 8))
  const shift = (depth: number) => ({ transform: `translateY(${-rise * depth}px)` })
  const layer = "transition-transform duration-1000 ease-out motion-reduce:transition-none"
  const [far, middle, near] = era.hills

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="era-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={era.sky[0]} className={BLEND} />
            <stop offset="1" stopColor={era.sky[1]} className={BLEND} />
          </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#era-sky)" />
      </svg>
      <svg
        className="absolute inset-x-0 -bottom-12 h-[46%] min-h-72 w-full opacity-45 dark:opacity-70"
        viewBox="0 0 1440 420"
        preserveAspectRatio="xMidYMax slice"
      >
        <g className={layer} style={shift(5)}>
          <path fill={far} className={BLEND} d="M0 190C160 120 300 150 450 118S760 60 930 112s330 20 510 44V700H0Z" />
        </g>
        <g className={layer} style={shift(9)}>
          {/* The wall climbs the ridge to a ruined tower */}
          <path fill={middle} className={BLEND} d="M0 262C190 226 330 196 520 214s300 62 480 26 300-70 440-52V700H0Z" />
          <path
            fill="none"
            stroke={near}
            strokeOpacity=".55"
            strokeWidth="9"
            strokeDasharray="15 2.5"
            d="M0 257C190 221 330 191 520 209s300 62 480 26 300-70 440-52"
          />
          <path fill={near} className={BLEND} d="M1118 214v-74h9v-11h9v11h9v-17h11v17h8v-8h10v24h13v-10h9v14h8v48Z" />
        </g>
        <g className={layer} style={shift(14)}>
          <path fill={near} className={BLEND} d="M0 330c210-44 390-20 590-4s380 26 560-8 220-30 290-22V700H0Z" />
        </g>
      </svg>
      {/* Night: the same colours, dimmed */}
      <div className="absolute inset-0 hidden bg-[#0b1710]/85 dark:block" />
    </div>
  )
}
