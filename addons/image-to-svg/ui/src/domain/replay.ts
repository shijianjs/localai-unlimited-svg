// Incremental SVG rendering + replay frame derivation.
//
// Streaming SVG cannot be re-parsed from scratch on every token: at 30000
// tokens the growing source is hundreds of KB and a full parse per chunk is
// O(total) each time. Instead LiveSvg maintains a live element stack and only
// consumes complete tags from newly arrived bytes — O(new bytes) per chunk,
// adapted from the official unlimited-svg demo's SAX-style builder.
//
// Replay reuses the same builder: derive a sequence of growing prefixes of the
// final SVG (cut on tag boundaries) and feed them to a fresh LiveSvg on a timer,
// reproducing the drawing process without storing a single extra frame.

const SVG_NS = 'http://www.w3.org/2000/svg'
const TAG_SRC = '<(\\/)?([a-zA-Z][\\w:-]*)((?:"[^"]*"|\'[^\']*\'|[^"\'>])*)>'
const ATTR_SRC = '([:\\w.-]+)\\s*=\\s*("([^"]*)"|\'([^\']*)\'|[^\\s"\'=<>`]+)'

function decodeEntities(s: string): string {
  if (s.indexOf('&') === -1) return s
  const el = document.createElement('div')
  el.innerHTML = s
  return el.textContent || s
}

function setAttrs(el: Element, attrs: string): void {
  const re = new RegExp(ATTR_SRC, 'g')
  let m
  while ((m = re.exec(attrs)) !== null) {
    const name = m[1]
    const value = decodeEntities(
      m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5])
    )
    try {
      el.setAttribute(name, value)
    } catch (_e) {
      // Invalid attribute name in a still-partial tag — skip.
    }
  }
}

export class LiveSvg {
  host: HTMLElement
  cut!: number
  svg!: SVGSVGElement | null
  parent!: Element | null
  stack!: Element[]
  complete!: boolean

  constructor(host: HTMLElement) {
    this.host = host
    this.reset()
  }

  reset() {
    this.cut = -1
    this.svg = null
    this.parent = null
    this.stack = []
    this.complete = false
    if (this.host) this.host.replaceChildren()
  }

  ensureRoot(raw: string): boolean {
    const start = raw.indexOf('<svg')
    if (start === -1) return false
    const gt = raw.indexOf('>', start)
    if (gt === -1) return false
    const rootSrc = raw.slice(start, gt + 1)
    const holder = document.createElement('div')
    holder.innerHTML = rootSrc + '</svg>'
    const root = holder.firstElementChild
    if (!root || root.tagName.toLowerCase() !== 'svg') return false
    root.setAttribute('width', '100%')
    root.setAttribute('height', '100%')
    root.setAttribute('preserveAspectRatio', root.getAttribute('preserveAspectRatio') || 'xMidYMid meet')
    this.host.replaceChildren(root)
    this.svg = root as SVGSVGElement
    this.parent = root
    this.stack = []
    this.cut = gt + 1
    return true
  }

  // Feed all text received so far (not just the delta). Returns true once the
  // closing </svg> has been consumed.
  feed(raw: string): boolean {
    if (typeof raw !== 'string' || !raw) return false
    if (this.complete) return true
    if (raw.indexOf('<svg') === -1) return false
    if (this.cut === -1 && !this.ensureRoot(raw)) return false

    const lastGt = raw.lastIndexOf('>')
    if (lastGt < this.cut) return false
    const delta = raw.slice(this.cut, lastGt + 1)
    const re = new RegExp(TAG_SRC, 'g')
    let m
    let textFrom = 0
    let consumed = 0
    while ((m = re.exec(delta)) !== null) {
      const isClose = !!m[1]
      const name = m[2]
      const attrs = m[3] || ''
      const between = delta.slice(textFrom, m.index)
      if (between.trim()) {
        this.parent?.appendChild(document.createTextNode(decodeEntities(between)))
      }
      textFrom = re.lastIndex
      if (!isClose) {
        const el = document.createElementNS(SVG_NS, name)
        setAttrs(el, attrs)
        this.parent?.appendChild(el)
        if (!/\/\s*$/.test(attrs)) {
          if (this.parent) this.stack.push(this.parent)
          this.parent = el
        }
      } else {
        if (this.stack.length) this.parent = this.stack.pop() ?? null
      }
      consumed = re.lastIndex
      if (name.toLowerCase() === 'svg' && isClose) {
        this.complete = true
        break
      }
    }
    this.cut += consumed
    return this.complete
  }
}

// Non-rendering containers: gradients, stops, clip paths and metadata. Their
// tags carry no visible pixels, so cutting frames on them would produce dozens
// of blank white frames at the start of a replay (Unlimited-SVG emits the whole
// <defs> block before the first <path>).
// Tags that actually paint pixels (as opposed to grouping containers like <g>).
// Cutting on these guarantees the very first frame already shows a shape.
const DRAW_TAGS = new Set([
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'image', 'use', 'textpath', 'feimage',
])

const DEFS_TAGS = new Set([
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask',
  'pattern', 'filter', 'style', 'metadata', 'title', 'desc', 'symbol',
  'marker', 'colormap', 'color-profile', 'font', 'font-face',
])

// Derive evenly spaced growing prefixes of a complete SVG, cut at boundaries
// of *visible* elements so every frame advances the picture. The leading
// <defs> block is folded into the first frame so gradients/clips are already
// defined when shapes start referencing them.
export function replayPrefixes(svg: string, maxFrames = 120): string[] {
  if (typeof svg !== 'string' || !svg) return []
  const start = svg.indexOf('<svg')
  if (start === -1) return []
  const body = svg.slice(start)
  const cuts: number[] = []
  const re = new RegExp(TAG_SRC, 'g')
  let inDefs = false
  let m
  while ((m = re.exec(body)) !== null) {
    const isClose = !!m[1]
    const name = m[2].toLowerCase()
    if (name === 'defs') {
      inDefs = !isClose
      continue
    }
    // The root <svg> tag has no visible pixels; skip it as a cut point.
    if (name === 'svg' && !isClose) continue
    if (isClose && name === 'svg') break
    if (!inDefs && !isClose && DRAW_TAGS.has(name)) {
      cuts.push(re.lastIndex)
    }
  }
  // Unlimited-SVG's first painted element is usually a full-canvas white
  // background (<path fill="#fff">), which is invisible on the white stage.
  // Fold it into frame 0 together with the first coloured shape so the replay
  // shows something from the very first frame.
  if (cuts.length > 2) cuts.shift()
  // Fallback if the SVG had no visible tags at all.
  if (!cuts.length) {
    const all = [0]
    const r2 = new RegExp(TAG_SRC, 'g')
    let mm
    while ((mm = r2.exec(body)) !== null) {
      all.push(r2.lastIndex)
      if (mm[1] && mm[2].toLowerCase() === 'svg') break
    }
    cuts.push(...all)
  }
  if (cuts[cuts.length - 1] !== body.length) cuts.push(body.length)
  const unique = cuts.filter((c, i) => i === 0 || c !== cuts[i - 1])
  const count = unique.length
  if (count <= maxFrames) return unique.map((c) => body.slice(0, c))
  const out: string[] = []
  for (let i = 0; i < maxFrames; i++) {
    const idx = Math.round((i * (count - 1)) / (maxFrames - 1))
    const prefix = body.slice(0, unique[idx])
    if (!out.length || prefix !== out[out.length - 1]) out.push(prefix)
  }
  if (out[out.length - 1] !== body) out.push(body)
  return out
}
