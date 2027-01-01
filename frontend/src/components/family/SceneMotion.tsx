import { Component, createRef, type ReactNode } from "react"

/** Line from the bottom of one tile (data-out) to the top of a portrait or label (data-pid / data-anchor). */
export interface Branch {
  from: string
  to: string
  weight: number
  sideways?: boolean
}

interface Props {
  /** Who the scene is about. Changing it plays the move. */
  focusId: string
  branches: Branch[]
  children: ReactNode
}

interface State {
  paths: { d: string; weight: number }[]
}

const GLIDE = { duration: 650, easing: "cubic-bezier(.3,.7,.2,1)" }

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false

/** Layout box relative to `root`. Unlike getBoundingClientRect it ignores running animations. */
function boxWithin(el: HTMLElement, root: HTMLElement) {
  let x = 0
  let y = 0
  for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft
    y += at.offsetTop
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight }
}

/**
 * Lets the scene be ordinary responsive layout while still feeling like a
 * place: when the focus changes, everyone who stays on screen glides from where
 * they were to where they are now, newcomers fade in, and the branches grow.
 *
 * A class because getSnapshotBeforeUpdate is the one hook-free way to read the
 * old positions after React decides to update but before the DOM changes.
 */
export class SceneMotion extends Component<Props, State, Map<string, DOMRect> | null> {
  state: State = { paths: [] }
  private root = createRef<HTMLDivElement>()
  private svg = createRef<SVGSVGElement>()
  private observer?: ResizeObserver

  componentDidMount() {
    this.bringFocusIntoView()
    this.drawBranches()
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(this.drawBranches)
      this.observer.observe(this.root.current!)
    }
  }

  componentWillUnmount() {
    this.observer?.disconnect()
  }

  getSnapshotBeforeUpdate(prev: Props) {
    if (prev.focusId === this.props.focusId) return null
    return new Map(this.portraits().map((el) => [el.dataset.pid!, el.getBoundingClientRect()]))
  }

  componentDidUpdate(prev: Props, _state: State, before: Map<string, DOMRect> | null) {
    if (prev.focusId !== this.props.focusId || prev.branches !== this.props.branches) this.drawBranches()
    if (!before) return
    this.bringFocusIntoView()
    // The tile they activated is gone; hand keyboard and screen reader users the new heading.
    if (document.activeElement === document.body) {
      this.root.current!.querySelector<HTMLElement>("[data-focus] h1")?.focus({ preventScroll: true })
    }
    if (calm()) return

    for (const el of this.portraits()) {
      const from = before.get(el.dataset.pid!)
      if (!from) {
        el.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], { ...GLIDE, delay: 120, fill: "backwards" })
        continue
      }
      const to = el.getBoundingClientRect()
      const dx = from.left + from.width / 2 - (to.left + to.width / 2)
      const dy = from.top + from.height / 2 - (to.top + to.height / 2)
      el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width})` }, { transform: "none" }], GLIDE)
    }
    for (const el of this.root.current!.querySelectorAll(".scene-text")) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, delay: 350, fill: "backwards" })
    }
    this.svg.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 450, fill: "backwards" })
  }

  private portraits() {
    return [...this.root.current!.querySelectorAll<HTMLElement>("[data-pid]")]
  }

  private bringFocusIntoView() {
    const root = this.root.current!
    const focus = root.querySelector<HTMLElement>("[data-focus]")
    const scroller = root.closest<HTMLElement>("[data-scroller]")
    if (!focus || !scroller) return
    // Scroll only as far as needed to show the whole card (and a hint of what's
    // below it), so as many of the older generations as possible stay in view.
    const top = focus.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    const toFit = top + focus.offsetHeight + Math.min(96, scroller.clientHeight / 12) - scroller.clientHeight
    scroller.scrollTop = Math.max(0, Math.min(toFit, top - 24))
  }

  private drawBranches = () => {
    const root = this.root.current
    if (!root) return
    const find = (selector: string) => root.querySelector<HTMLElement>(selector)

    const paths = this.props.branches.flatMap(({ from, to, weight, sideways }) => {
      const a = find(`[data-out="${from}"]`)
      const b = find(`[data-pid="${to}"]`) ?? find(`[data-anchor="${to}"]`)
      if (!a || !b) return []
      const s = boxWithin(a, root)
      const t = boxWithin(b, root)
      // Partners wrapped underneath on narrow screens need no sideways line.
      if (sideways) {
        if (t.x < s.x + s.w) return []
        const y = s.y + s.h / 2
        const y2 = t.y + t.h / 2
        const mid = (s.x + s.w + t.x) / 2
        return [{ d: `M${s.x + s.w} ${y}C${mid} ${y} ${mid} ${y2} ${t.x} ${y2}`, weight }]
      }
      const x1 = s.x + s.w / 2
      const y1 = s.y + s.h
      const x2 = t.x + t.w / 2
      const y2 = t.y
      // Stacked on a phone, other relatives sit in between: don't draw through them.
      if (y2 - y1 > 160) return []
      const bend = (y2 - y1) * 0.55
      return [{ d: `M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`, weight }]
    })
    if (JSON.stringify(paths) !== JSON.stringify(this.state.paths)) this.setState({ paths })
  }

  render() {
    return (
      <div ref={this.root} className="relative">
        <svg ref={this.svg} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {this.state.paths.map(({ d, weight }, i) => (
            <path key={i} d={d} fill="none" strokeWidth={weight} strokeLinecap="round" className="stroke-[#7a6a50]/45 dark:stroke-[#9dbba8]/35" />
          ))}
        </svg>
        <div className="relative">{this.props.children}</div>
      </div>
    )
  }
}
