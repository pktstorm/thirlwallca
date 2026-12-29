/** The look of the landscape behind the tree changes with the time you are visiting. */
export interface Era {
  name: string
  sky: [top: string, bottom: string]
  hills: [far: string, middle: string, near: string]
}

const ERAS: (Era & { until: number })[] = [
  { until: 1714, name: "Border country", sky: ["#e3dccf", "#cbb993"], hills: ["#a79d7e", "#847c5f", "#5f5a44"] },
  { until: 1800, name: "The Georgian age", sky: ["#ece2cd", "#d9c093"], hills: ["#b0a579", "#8d8659", "#666341"] },
  { until: 1837, name: "The Regency years", sky: ["#ece6d6", "#d8c9a0"], hills: ["#a5a77d", "#80875c", "#5a6342"] },
  { until: 1901, name: "The Victorian age", sky: ["#f0e4d9", "#dcb99d"], hills: ["#b39c83", "#8f7a63", "#665747"] },
  { until: 1914, name: "The Edwardian years", sky: ["#f3e9da", "#e6c79b"], hills: ["#a9ab83", "#838a60", "#5e6746"] },
  { until: 1946, name: "The World War years", sky: ["#e4e8ea", "#b9c6cc"], hills: ["#94a4a6", "#6f8184", "#4f6063"] },
  { until: 1980, name: "The post-war years", sky: ["#eef2dd", "#d3dba2"], hills: ["#a3b77d", "#7b965a", "#567042"] },
  { until: Infinity, name: "Modern times", sky: ["#e6f3ee", "#b5dccb"], hills: ["#86b89c", "#5a9473", "#386b4f"] },
]

export function eraFor(year: number | null): Era {
  if (year === null) return { ...ERAS[ERAS.length - 1]!, name: "Birth year unknown" }
  return ERAS.find((era) => year < era.until)!
}
