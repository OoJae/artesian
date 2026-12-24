/** Lithology, drawn in thin ink. Each tile is irregular but repeats without a seam. */
import { rng, type Pattern } from './geology'

const f = (x: number) => x.toFixed(1)
const dot = (x: number, y: number) => `M${f(x)} ${f(y)}h.01`

interface Tile {
  w: number
  h: number
  /** Thin lines. */
  line?: string
  /** Stipple: zero-length strokes with round caps. */
  dots?: string
}

/** Points on a loose grid, kept `inset` away from the tile's edge. */
function scatter(seed: string, w: number, h: number, nx: number, ny: number, inset: number, loose = 0.8): [number, number, number][] {
  const r = rng(seed)
  const out: [number, number, number][] = []
  const cw = (w - 2 * inset) / nx
  const ch = (h - 2 * inset) / ny
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      out.push([
        inset + cw * (i + 0.5 + (j % 2 ? 0.25 : -0.25) + (r() - 0.5) * loose * 0.6),
        inset + ch * (j + 0.5 + (r() - 0.5) * loose),
        r(),
      ])
  return out
}

function bricks(w: number, course: number, rows: number, long: number, slant = 0, joint = 1): string {
  let d = ''
  for (let j = 0; j < rows; j++) {
    const y = j * course + 0.5
    d += `M0 ${f(y)}H${w}`
    const shift = j % 2 ? long / 2 : 0
    for (let x = shift + long / 4; x < w; x += long) d += `M${f(x + slant)} ${f(y)}L${f(x)} ${f(y + course * joint)}`
  }
  return d
}

function dashes(seed: string, w: number, rows: number, gap: number, lo: number, hi: number, space: number): string {
  const r = rng(seed)
  let d = ''
  for (let j = 0; j < rows; j++) {
    const y = gap * (j + 0.5)
    let x = r() * 9
    while (x < w - lo) {
      const long = Math.min(lo + r() * (hi - lo), w - x - 1)
      d += `M${f(x)} ${f(y + (r() - 0.5) * 0.7)}h${f(long)}`
      x += long + space * (0.7 + r() * 0.7)
    }
  }
  return d
}

const at = (seed: string, w: number, h: number, nx: number, ny: number, inset: number, draw: (x: number, y: number, r: number) => string, loose?: number) =>
  scatter(seed, w, h, nx, ny, inset, loose).map(([x, y, r]) => draw(x, y, r)).join('')

const TILES: Record<Pattern, Tile> = {
  sand: { w: 72, h: 60, dots: at('sand', 72, 60, 11, 9, 0.5, dot, 1.1) },
  gravel: {
    w: 84, h: 56,
    line: at('gravel', 84, 56, 6, 4, 1, (x, y, r) => {
      const a = 2 + r * 2.6
      const b = a * (0.68 + ((r * 7) % 1) * 0.3)
      return `M${f(x - a)} ${f(y)}a${f(a)} ${f(b)} 0 1 0 ${f(2 * a)} 0a${f(a)} ${f(b)} 0 1 0 ${f(-2 * a)} 0`
    }),
  },
  brick: { w: 56, h: 22, line: bricks(56, 11, 2, 28) },
  dolomite: { w: 60, h: 22, line: bricks(60, 11, 2, 30, 5) },
  chalk: { w: 68, h: 28, line: bricks(68, 14, 2, 34), dots: at('chalk', 68, 28, 4, 2, 3, dot, 0.5) },
  marl: { w: 72, h: 32, line: `${bricks(72, 16, 2, 36)}${[8.5, 24.5].map((y, j) => [4, 16, 40, 52].map((x) => `M${x + j * 14} ${y}h8`).join('')).join('')}` },
  shale: { w: 104, h: 39, line: dashes('shale', 104, 6, 6.5, 9, 21, 6) },
  silt: {
    w: 96, h: 36,
    line: dashes('silt', 96, 4, 9, 7, 13, 15),
    dots: at('silt', 96, 36, 8, 4, 0.5, dot, 0.35),
  },
  volcanic: { w: 66, h: 54, line: at('volcanic', 66, 54, 4, 4, 1, (x, y, r) => `M${f(x - 3)} ${f(y - 3)}l3 ${f(5 + r * 1.2)}l3 ${f(-5 - r * 1.2)}`) },
  tuff: {
    w: 72, h: 54,
    line: at('tuff', 72, 54, 4, 3, 2, (x, y, r) => `M${f(x - 3.2)} ${f(y + 2.6)}h6.4l-3.2 ${f(-5 - r)}Z`),
    dots: at('tuff-dots', 72, 54, 6, 5, 1, dot),
  },
  breccia: {
    w: 78, h: 60,
    line: at('breccia', 78, 60, 5, 4, 3, (x, y, r) => {
      const s = 3 + r * 2.6
      return `M${f(x - s)} ${f(y + s * 0.5)}L${f(x - s * 0.3)} ${f(y - s * 0.9)}L${f(x + s)} ${f(y - s * 0.2)}L${f(x + s * 0.4)} ${f(y + s * 0.8)}Z`
    }, 0.6),
  },
  lava: { w: 72, h: 50, line: at('lava', 72, 50, 4, 4, 1, (x, y, r) => `M${f(x - 3.4)} ${f(y + 2.4)}l3.4 ${f(-4.6 - r)}l3.4 ${f(4.6 + r)}`), dots: '' },
  granite: {
    w: 70, h: 56,
    line: at('granite', 70, 56, 6, 5, 2.5, (x, y, r) => {
      const a = r * Math.PI
      const c = Math.cos(a) * 2.9
      const s = Math.sin(a) * 2.9
      return `M${f(x - c)} ${f(y - s)}L${f(x + c)} ${f(y + s)}${r > 0.62 ? `M${f(x - s * 0.8)} ${f(y + c * 0.8)}L${f(x + s * 0.8)} ${f(y - c * 0.8)}` : ''}`
    }),
  },
  schist: { w: 64, h: 40, line: at('schist', 64, 40, 3, 5, 0.5, (x, y) => `M${f(x - 7)} ${f(y)}q3.5 -4 7 0t7 0`, 0.5) },
  chert: {
    w: 80, h: 48,
    line: at('chert', 80, 48, 4, 4, 1, (x, y, r) => `M${f(x - 5 - r * 2)} ${f(y)}q${f(5 + r * 2)} -5 ${f(10 + r * 4)} 0q${f(-5 - r * 2)} 5 ${f(-10 - r * 4)} 0`, 0.5),
  },
  host: { w: 96, h: 30, dots: at('host', 96, 30, 5, 3, 1, dot, 1) },
}

function Tiles({ prefix, scale }: { prefix: string; scale: number }) {
  return (Object.entries(TILES) as [Pattern, Tile][]).map(([id, t]) => (
    <pattern
      key={id} id={`${prefix}${id}`} width={t.w} height={t.h} patternUnits="userSpaceOnUse"
      patternTransform={scale === 1 ? undefined : `scale(${scale})`}
    >
      {t.line && <path d={t.line} fill="none" stroke="#15191c" strokeWidth={0.7 / Math.sqrt(scale)} strokeLinejoin="round" strokeOpacity={0.62} />}
      {t.dots && <path d={t.dots} fill="none" stroke="#15191c" strokeWidth={1.25} strokeLinecap="round" strokeOpacity={0.72} />}
    </pattern>
  ))
}

/** Once per page. Every drawing refers to these by id: r-brick at full size, s-brick for small swatches. */
export function Patterns() {
  return (
    <svg className="defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <Tiles prefix="r-" scale={1} />
        <Tiles prefix="s-" scale={0.62} />
        <pattern id="r-soil" width="110" height="34" patternUnits="userSpaceOnUse">
          <path d={at('soil', 110, 34, 9, 4, 1, dot, 1.1)} fill="none" stroke="#15191c" strokeWidth="1" strokeLinecap="round" strokeOpacity="0.42" />
        </pattern>
      </defs>
    </svg>
  )
}
