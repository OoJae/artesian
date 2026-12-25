/**
 * The cross-section. Everything in it is measured from the composite: one layer per token, as thick at the well as its
 * share of the value; one seep per layer, as wide as the HYPE it costs; one basin, holding what the pool holds.
 */
import { useEffect, useId, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { amount, apart, num, share, whole } from './format'
import { along, between, fold, rng, spread, thicknesses, type Curve, type Layer } from './geology'
import { easeInOut, easeOut, still, useSize, useTween } from './hooks'
import type { Kept } from './lib/types'

export interface Water {
  side: 'buy' | 'sell'
  /** HYPE for each layer, in order. */
  costs: number[]
}

export interface Run {
  phase: 'idle' | 'pending' | 'done'
  side: 'buy' | 'sell'
  /** What went in at the top on a sale. */
  gave: string
  /** What came out at the surface. */
  got: string
}

export const AT_REST: Run = { phase: 'idle', side: 'buy', gave: '', got: '' }

interface Props {
  layers: Layer[] | null
  seed: string
  symbol: string
  water: Water | null
  /** A newer quote is on its way, so the one shown is old. */
  stale?: boolean
  run?: Run
  liquidity: bigint | null
  block: bigint | null
  /** The pool is not there yet, so there is no block to read it at. */
  soon?: boolean
  /** What one share held before the last trade and holds now, layer by layer. */
  kept?: Kept[] | null
  /** Sits in the sky. The ground is drawn just under it. */
  head?: ReactNode
  /** Width kept clear on the right for the panel, when it is set into the drawing. */
  inset?: number
  small?: boolean
  /** Printed across the rock instead of the seeps. */
  notice?: string | null
}

const INK = '#15191c'
const PAPER = '#f8faf9'
const BLUE = '#0057b8'

const p1 = (x: number) => x.toFixed(1)

/** A seep: wide where it meets the well, gone a little way into the rock, fed by hairline cracks. */
function seep(x: number, y: number, long: number, t: number, room: number, lean: Curve, seed: string): { body: string; roots: string } {
  const r = rng(seed)
  const n = 12
  const mid = (s: number) => y + lean(s)
  const top: string[] = []
  const low: string[] = []
  for (let i = 0; i <= n; i++) {
    const s = i / n
    const h = (t / 2) * (1 - s) ** 0.8
    top.push(`${p1(x - s * long)} ${p1(mid(s) - h)}`)
    low.unshift(`${p1(x - s * long)} ${p1(mid(s) + h)}`)
  }
  let roots = ''
  const reach = Math.max(0, Math.min(room, 17))
  ;[0.22, 0.4, 0.55, 0.7, 0.84].forEach((s, i) => {
    const up = i % 2 ? 1 : -1
    const x0 = x - s * long
    const y0 = mid(s)
    const dx = long * (0.2 + r() * 0.24)
    const dy = up * reach * (0.45 + r() * 0.55)
    const end = Math.min(1.25, s + dx / long)
    roots += `M${p1(x0)} ${p1(y0)}Q${p1(x0 - dx * 0.55)} ${p1(y0 + dy * 0.25)} ${p1(x0 - dx)} ${p1(mid(end) + dy)}`
  })
  return { body: `M${top.join('L')}L${low.join('L')}Z`, roots }
}

/** Sizes that depend on how wide the drawing is. */
function plan(W: number, inset: number, small: boolean) {
  if (small && W >= 560) return { pad: 14, label: Math.min(400, W * 0.5), gap: 74, shaft: 34, radius: Math.min(190, W * 0.24), depth: 52, zero: 40, row: 20 }
  if (W >= 1160 && inset) {
    const label = Math.min(540, Math.max(400, (W - inset) * 0.47))
    return { pad: 26, label, gap: 128, shaft: 54, radius: Math.min(330, (W - inset) * 0.32), depth: 86, zero: 84, row: 21 }
  }
  if (W >= 820) return { pad: 18, label: 262, gap: 84, shaft: 42, radius: 214, depth: 72, zero: 62, row: 20 }
  if (W >= 560) return { pad: 18, label: W * 0.48, gap: 74, shaft: 42, radius: 200, depth: 70, zero: 60, row: 20 }
  return { pad: 8, label: W * 0.475, gap: 40, shaft: 32, radius: Math.min(150, W * 0.385), depth: 66, zero: 56, row: 20 }
}

export function Section(props: Props) {
  const { layers, seed, symbol, water, stale, run = AT_REST, liquidity, block, kept, head, inset = 0, small = false, soon = small, notice } = props
  const [box, size] = useSize<HTMLDivElement>()
  const [sky, skySize] = useSize<HTMLDivElement>()
  const uid = useId().replace(/[^a-z0-9]/gi, '')
  const W = size.w
  const H = size.h
  const narrow = W < 560
  const headed = !!head
  const brief = small || W < 1160
  // Two long numbers need a wide label. On smaller sheets the list under the drawing has them.
  const gift = W > 1200 ? kept : null

  const g = useMemo(() => {
    if (!W || !H) return null
    const k = plan(W, inset, small)
    const xs = Math.round(k.pad + k.label + k.gap + k.shaft / 2)
    const ground = headed ? skySize.h + (narrow ? 40 : 42) : small ? 44 : 60
    const floor = ground + k.depth
    const y0 = floor + (small ? 18 : 24)
    const base = H - (small ? 14 : 34)
    const bend = fold(seed, xs, W * 1.05, small ? 12 : narrow ? 14 : 24)
    const r = rng(`${seed}land`)
    const [a, b] = [r() * 6, r() * 6]
    const land: Curve = (x) => ground + Math.sin(x / 170 + a) * 2 + Math.sin(x / 61 + b) * 1
    const surface: Curve = (x) => {
      const u = Math.min(1, Math.abs((x - xs) / k.radius))
      const bowl = (1 - u ** 5) ** 1.3
      return land(x) * (1 - bowl) + (floor + Math.sin(x / 23 + b) * 0.8) * bowl
    }
    const weights = layers ? layers.map((l) => l.weight) : [0.3, 0.22, 0.28, 0.2]
    const least = Math.min(small ? 5 : 8, (base - y0) / weights.length / 1.5)
    const { t, perUnit, raised } = thicknesses(weights, base - y0, least)
    const own = rng(`${seed}own`)
    const cuts: Curve[] = []
    let y = y0
    for (let i = 0; i <= t.length; i++) {
      const slack = Math.min(t[i - 1] ?? 30, t[i] ?? 30) * 0.13
      const s = Math.min(2.6, slack)
      const ph = own() * 6.3
      const len = 48 + own() * 60
      const zero = Math.sin(xs / len + ph)
      const at = y
      cuts.push((x) => at + bend(x) + (Math.sin(x / len + ph) - zero) * s)
      y += t[i] ?? 0
    }
    const mids = t.map((_, i): Curve => (x) => (cuts[i]!(x) + cuts[i + 1]!(x)) / 2)
    const labelMid = k.pad + k.label * 0.5
    const costX = xs + k.shaft / 2 + (narrow ? 13 : 16)
    const lo = y0 + k.row / 2 + bend(labelMid)
    const labels = spread(mids.map((m) => m(labelMid)), k.row, lo + 1, base - k.row / 2 - 2)
    const costs = spread(mids.map((m) => m(costX + 26)), k.row - 1, y0 + k.row / 2 + 1, base - k.row / 2 - 1)
    // A label that does not fit inside its layer is a tag: it has an edge, and a line to the layer it names.
    const tags = labels.map((y, i) => t[i]! < 15 || Math.abs(y - mids[i]!(labelMid)) > Math.max(1.5, t[i]! / 2 - 8))
    const bottom = cuts.at(-2)!(xs) + Math.max(10, t.at(-1)! / 2 + Math.min(20, t.at(-1)! / 3))
    return { k, xs, ground, floor, y0, base, land, surface, t, perUnit, raised, cuts, mids, labels, costs, tags, costX, bottom, mouth: floor - 17 }
  }, [W, H, skySize.h, layers, seed, inset, small, narrow, headed])

  const total = water ? water.costs.reduce((a, b) => a + b, 0) : 0
  const full = g ? g.k.shaft - 5 : 0
  const wide = total > 0 ? full * (total / (total + 0.35)) : 0
  const target = (layers ?? []).map((_, i) => (water && total > 0 ? Math.max(0.6, (water.costs[i]! / total) * wide) : 0))
  const flow = useTween(target, 420)
  const priced = !!layers && layers.every((l) => l.weight !== null)
  // On a phone there is room for fewer figures. The unit goes beside the first cost that leaves room for it.
  const costs = water?.costs.map((x) => num(x, narrow && x < 0.1 ? 2 : 3, true)) ?? []
  const room = g ? W - inset - g.costX - (narrow ? 0 : 14) : 0
  const fits = costs.findIndex((t) => t.length * 9 + 38 < room)
  const unit = narrow ? fits : Math.max(0, fits)

  return (
    <div ref={box} className={`section${small ? ' small' : ''}${layers ? '' : ' blank'}`}>
      {g && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
          <defs>
            <clipPath id={`${uid}front`}>
              <rect className="js-front" x={g.xs - g.k.gap - g.k.shaft} y={g.bottom} width={g.k.gap + g.k.shaft * 2} height="0" />
            </clipPath>
            <clipPath id={`${uid}pond`}>
              <path d={`${along(g.surface, g.xs - g.k.radius, g.xs + g.k.radius, 6)}L${g.xs + g.k.radius} ${g.ground - 6}H${g.xs - g.k.radius}Z`} />
            </clipPath>
          </defs>
          <Rock g={g} layers={layers} W={W} seed={seed} small={small} inset={inset} clear={notice ? 96 : 0} />
          <Basin g={g} seed={seed} W={W} />
          <g clipPath={`url(#${uid}pond)`}>
            <rect className="js-pond" x={g.xs - g.k.radius} y={g.floor + 4} width={g.k.radius * 2} height="90" fill={BLUE} fillOpacity="0.88" />
          </g>
          <Well g={g} flow={flow} uid={uid} seed={seed} side={water?.side ?? run.side} stale={!!stale} pending={run.phase === 'pending'} />
          {layers && <Leaders g={g} layers={layers} hasCosts={!!water} />}
          <Scale g={g} W={W} small={small} priced={priced} show={!!layers} />
          <g className="js-label basin-label">
            <text x={g.xs - g.k.shaft / 2 - (W < 330 ? 12 : 22)} y={g.floor - (narrow ? 20 : brief ? 28 : 31)} textAnchor="end" className="basin-name">
              {brief ? 'Liquidity' : 'Liquidity in this pool'}
            </text>
            {!narrow && (
              <text x={g.xs - g.k.shaft / 2 - 22} y={g.floor - 13} textAnchor="end" className="basin-block">
                {soon ? 'when it opens' : block === null ? 'reading the chain' : `${brief ? '' : 'read at '}block ${whole(block)}`}
              </text>
            )}
            <text x={g.xs + g.k.shaft / 2 + 22} y={g.floor - 10} className="basin-zero" fontSize={g.k.zero}>
              {liquidity === null ? '' : whole(liquidity)}
            </text>
          </g>
          <text className="js-out out" x={narrow ? W - 14 : g.xs} y={g.ground - 12} textAnchor={narrow ? 'end' : 'middle'} opacity="0" />
          <Runner g={g} run={run} box={box} room={narrow ? W - 28 : 2 * Math.min(g.xs, W - inset - g.xs) - 28} />
        </svg>
      )}
      {head && (
        <div ref={sky} className="sky">
          {head}
        </div>
      )}
      {liquidity !== null && !soon && (
        <p className="hide">Liquidity in this pool: {whole(liquidity)}{block !== null && `, read at block ${whole(block)}`}.</p>
      )}
      {g && layers && (
        <>
          <p className="caption" style={{ left: g.k.pad, width: g.k.label, top: Math.min(g.cuts[0]!(g.k.pad), g.cuts[0]!(g.k.pad + 240)) - 21 }}>
            {narrow ? `One ${symbol.length > 5 ? 'share' : symbol || 'share'}${priced ? ', by value' : ''}` : small ? 'One share will hold'
              : gift ? <>One share of {symbol} held before your trade, <em>and holds now</em></> : `One share of ${symbol} holds`}{priced && !brief && !gift && ', and its part of the value'}
          </p>
          <ol className="units" aria-label="Tokens inside, from the top layer down">
            {layers.map((l, i) => (
              <li key={l.key}>
                <span className={`unit${g.tags[i] ? ' tag' : ''}`} style={{ left: g.k.pad, width: g.k.label, top: g.labels[i]! - 10, background: l.tint }}>
                  <b className="code">{l.code}</b>
                  <span className="sym">{l.symbol}</span>
                  <Held layer={l} kept={gift?.[i]} />
                  <span className="part">{share(l.weight)}</span>
                </span>
                {water && (
                  <span className={`cost${stale ? ' stale' : ''}`} style={{ left: g.costX, top: g.costs[i]! - 11, background: l.tint }}>
                    {costs[i]}
                    {i === unit && <small> HYPE</small>}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {notice && (
            <p className="notice" style={{ left: g.costX, top: g.y0 + 14, maxWidth: Math.max(96, W - inset - g.costX - 24) }}>
              {notice}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** What one share holds of a token. Just after a trade, what it held before as well, and in blue the part that changed. */
function Held({ layer: l, kept }: { layer: Layer; kept?: Kept }) {
  const more = kept && apart(kept.before, kept.after, l.decimals)
  if (more) return <span className="gift">{more.same}{more.from} › {more.same}<em>{more.to}</em></span>
  return (
    <>
      <span className="full" title={l.name ?? undefined}>{l.isComposite ? 'a composite, itself' : l.name && l.name !== l.symbol ? l.name : ''}</span>
      <span className="held">{l.perShare > 0n && amount(l.perShare, l.decimals, 4, true)}</span>
    </>
  )
}

type Ground = {
  k: ReturnType<typeof plan>
  xs: number
  ground: number
  floor: number
  y0: number
  base: number
  land: Curve
  surface: Curve
  t: number[]
  perUnit: number
  raised: boolean[]
  cuts: Curve[]
  mids: Curve[]
  labels: number[]
  costs: number[]
  tags: boolean[]
  costX: number
  bottom: number
  mouth: number
}

function Rock({ g, layers, W, seed, small, inset, clear }: { g: Ground; layers: Layer[] | null; W: number; seed: string; small: boolean; inset: number; clear: number }) {
  // Each unit is named once more out on the rock, as on any map. Not in the top `clear` pixels, where a notice is.
  const from = g.costX + 86
  const to = W - inset - 24
  const codes = to - from < 90 ? [] : (layers ?? []).flatMap((l, i) => {
    const x = from + (to - from) * [0.72, 0.5, 0.86, 0.62][i % 4]!
    const y = g.mids[i]!(x)
    return g.t[i]! > 19 && !l.isComposite && (!clear || y > g.y0 + clear) ? [{ l, x, y }] : []
  })
  return (
    <>
      <path d={between(g.surface, g.cuts[0]!, 0, W, 6)} fill="#f0f1ea" />
      <path d={between(g.surface, g.cuts[0]!, 0, W, 6)} fill="url(#r-soil)" />
      {layers?.map((l, i) => {
        const d = between(g.cuts[i]!, g.cuts[i + 1]!, 0, W)
        return (
          <g key={l.key}>
            <path d={d} fill={l.tint} />
            <path d={d} fill={`url(#r-${l.pattern})`} />
            {l.inner.length > 0 && g.t[i]! > 7 && <Lens g={g} i={i} layer={l} W={W} />}
          </g>
        )
      })}
      {codes.map(({ l, x, y }) => <text key={l.key} x={p1(x)} y={p1(y + 4.5)} textAnchor="middle" className="code-map" stroke={l.tint}>{l.code}</text>)}
      {g.cuts.map((c, i) => (
        <path key={i} d={along(c, 0, W)} fill="none" stroke={INK} strokeWidth={i === 0 || i === g.cuts.length - 1 ? 1.3 : 0.9} />
      ))}
      <path d={along(g.surface, 0, W, 5)} fill="none" stroke={INK} strokeWidth={small ? 1.4 : 1.8} />
      <path d={turf(g, W, seed)} fill="none" stroke={INK} strokeWidth="0.9" strokeOpacity="0.75" />
    </>
  )
}

/** Short strokes on the ground, where there is ground. */
function turf(g: Ground, W: number, seed: string): string {
  const r = rng(`${seed}turf`)
  let d = ''
  for (let x = 8 + r() * 20; x < W; x += 16 + r() * 60) {
    if (Math.abs(x + 4 - g.xs) < g.k.radius + 8) continue
    const y = g.surface(x)
    const n = 2 + Math.floor(r() * 3)
    for (let i = 0; i < n; i++) d += `M${p1(x + i * 3)} ${p1(y)}l${p1((i - n / 2) * 0.9)} ${p1(-3.4 - r() * 2.4)}`
  }
  return d
}

/** A composite inside a composite: a pocket in the rock with its own thin strata. */
function Lens({ g, i, layer, W }: { g: Ground; i: number; layer: Layer; W: number }) {
  const half = Math.min(g.xs - 16, W - g.xs - 16, W * 0.36)
  const mid = g.mids[i]!
  const h = g.t[i]! / 2 - 2.5
  const body: Curve = (x) => h * Math.max(0, 1 - ((x - g.xs) / half) ** 2) ** 0.7
  const { t } = thicknesses(layer.inner.map((l) => l.weight), 1, Math.min(0.16, 2.6 / (h * 2)))
  let at = 0
  const cuts = [0, ...t.map((x) => (at += x))].map((f): Curve => (x) => mid(x) - body(x) + f * 2 * body(x))
  const [x0, x1] = [g.xs - half, g.xs + half]
  const codeX = g.xs + Math.min(half * 0.5, 214)
  return (
    <>
      {layer.inner.map((l, j) => {
        const d = between(cuts[j]!, cuts[j + 1]!, x0, x1, 6)
        return (
          <g key={l.key}>
            <path d={d} fill={l.tint} />
            <path d={d} fill={`url(#s-${l.pattern})`} />
          </g>
        )
      })}
      {cuts.slice(1, -1).map((c, j) => (
        <path key={j} d={along(c, x0, x1, 6)} fill="none" stroke={INK} strokeWidth="0.6" />
      ))}
      {layer.inner.map((l, j) => {
        const x = codeX + (j % 2) * 34
        const [a, b] = [cuts[j]!(x), cuts[j + 1]!(x)]
        return b - a > 9.5 && <text key={l.key} x={p1(x)} y={p1((a + b) / 2 + 3.6)} textAnchor="middle" className="code-small" stroke={l.tint}>{l.code}</text>
      })}
      <path d={`${between(cuts[0]!, cuts.at(-1)!, x0, x1, 6)}`} fill="none" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
    </>
  )
}

/** The pool: a dry lake bed with the line where water would stand. */
function Basin({ g, seed, W }: { g: Ground; seed: string; W: number }) {
  const { cracks } = useMemo(() => {
    const r = rng(`${seed}mud`)
    let cracks = ''
    const reach = g.k.radius * 0.8
    for (let x = g.xs - reach; x < g.xs + reach; x += 9 + r() * 13) {
      if (Math.abs(x - g.xs) < g.k.shaft / 2 + 8) continue
      const y = g.surface(x) + 0.5
      const long = 4 + r() * 5
      const bend = (r() - 0.5) * 5
      cracks += `M${p1(x)} ${p1(y)}l${p1(bend)} ${p1(long)}`
      if (r() > 0.4) cracks += `m0 0l${p1(4 + r() * 4)} ${p1(1.2 + r() * 1.6)}`
      if (r() > 0.55) cracks += `M${p1(x + bend)} ${p1(y + long)}l${p1(-3 - r() * 3)} ${p1(1.5 + r())}`
    }
    return { cracks }
  }, [g, seed])
  const brim = g.ground + 9
  const u = (1 - (9 / g.k.depth) ** (1 / 1.3)) ** (1 / 5) * g.k.radius
  return (
    <>
      <path d={cracks} fill="none" stroke={INK} strokeWidth="0.9" strokeLinejoin="round" />
      <path d={`M${p1(Math.max(4, g.xs - u + 3))} ${brim}H${p1(Math.min(W - 4, g.xs + u - 3))}`} stroke={INK} strokeWidth="0.9" strokeDasharray="9 5" strokeOpacity="0.8" />
    </>
  )
}

interface WellProps {
  g: Ground
  flow: number[]
  uid: string
  seed: string
  side: 'buy' | 'sell'
  stale: boolean
  pending: boolean
}

function Well({ g, flow, uid, seed, side, stale, pending }: WellProps) {
  const { xs, k } = g
  const l = xs - k.shaft / 2
  const r = xs + k.shaft / 2
  const sum = flow.reduce((a, b) => a + b, 0)
  let slot = xs - sum / 2
  const lines = flow.map((t, i) => {
    const y = g.mids[i]!(xs)
    const a = slot
    slot += t
    const bend = Math.min(7, k.shaft / 4)
    const inner = a - l > bend ? bend : Math.max(0.1, a - l)
    const up =
      `M${p1(l - 2)} ${p1(y - t / 2)}H${p1(a - inner)}Q${p1(a)} ${p1(y - t / 2)} ${p1(a)} ${p1(y - t / 2 - inner)}V${p1(g.mouth)}` +
      `H${p1(a + t)}V${p1(y + t / 2 - Math.min(bend + t, a + t - l))}Q${p1(a + t)} ${p1(y + t / 2)} ${p1(Math.max(l, a + t - bend - t))} ${p1(y + t / 2)}H${p1(l - 2)}Z`
    const lean: Curve = (s) => g.mids[i]!(l - s * k.gap * 0.86) - y
    const { body, roots } = seep(l, y, k.gap * 0.86, t, g.t[i]! / 2 - 3, lean, seed + i)
    return { up, body, roots, t, y, a }
  })
  const on = sum > 0.01
  return (
    <>
      <path d={`M${l} ${g.mouth}V${p1(g.bottom)}H${r}V${g.mouth}Z`} fill={PAPER} />
      {on && (
        <g className={`flow${stale ? ' stale' : ''}${pending ? ' pending' : ''}`}>
          <g fill={BLUE} fillOpacity="0.3" className="quoted">
            {lines.map((x, i) => <path key={i} d={x.up} />)}
          </g>
          <g clipPath={`url(#${uid}front)`} fill={BLUE} className="moved">
            {lines.map((x, i) => <path key={i} d={x.up} />)}
          </g>
          <g stroke={PAPER} strokeWidth="0.8">
            {lines.slice(1).map((x, i) => x.t > 1.4 && lines[i]!.t > 1.4 && <path key={i} d={`M${p1(x.a)} ${g.mouth}V${p1(lines[i]!.y - lines[i]!.t / 2)}`} />)}
          </g>
          <g fill={BLUE}>
            {lines.map((x, i) => <path key={i} d={x.body} />)}
          </g>
          <g fill="none" stroke={BLUE} strokeLinecap="round" className="roots">
            {lines.map((x, i) => <path key={i} d={x.roots} strokeWidth={Math.min(1.5, Math.max(0.7, x.t * 0.16))} />)}
          </g>
          <g fill="none" stroke={PAPER} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            {lines.map((x, i) => {
              if (x.t < 5.5) return null
              const h = Math.min(3.4, x.t * 0.26)
              const d = side === 'buy' ? h : -h
              return <path key={i} d={`M${p1(l - 15 - d / 2)} ${p1(x.y - h)}l${p1(d)} ${p1(h)}l${p1(-d)} ${p1(h)}`} />
            })}
          </g>
        </g>
      )}
      <path d={`M${l} ${g.mouth}V${p1(g.bottom)}M${r} ${g.mouth}V${p1(g.bottom)}`} stroke={INK} strokeWidth="2.6" />
      <path d={`M${l - 1.3} ${p1(g.bottom)}H${r + 1.3}`} stroke={INK} strokeWidth="2.6" />
      {g.mids.map((m, i) => {
        const y = m(xs)
        const h = Math.max(2.4, lines[i]?.t ?? 0)
        return (
          <g key={i} stroke={on ? BLUE : PAPER} strokeWidth="3.2">
            <path d={`M${l} ${p1(y - h / 2)}V${p1(y + h / 2)}`} strokeOpacity={stale ? 0.4 : 1} />
          </g>
        )
      })}
      <path d={`M${l - 9} ${g.mouth}H${r + 9}`} stroke={INK} strokeWidth="3.4" />
      <path d={`M${l - 6} ${g.floor - 5}H${l}M${r} ${g.floor - 5}H${r + 6}`} stroke={INK} strokeWidth="2.2" />
    </>
  )
}

/** Lines from a label to the layer it names, when the layer is too thin to hold it. */
function Leaders({ g, layers, hasCosts }: { g: Ground; layers: Layer[]; hasCosts: boolean }) {
  const x = g.k.pad + g.k.label
  const to = Math.min(20, g.k.gap * 0.2)
  let d = ''
  const dots: [number, number][] = []
  layers.forEach((_, i) => {
    const y = g.labels[i]!
    const at = g.mids[i]!(x + to)
    if (g.tags[i]) {
      d += `M${p1(x)} ${p1(y)}h3L${p1(x + to)} ${p1(at)}`
      dots.push([x + to, at])
    }
  })
  return (
    <>
      <path d={d} fill="none" stroke={INK} strokeWidth="0.8" />
      {dots.map(([cx, cy], i) => <circle key={i} cx={p1(cx)} cy={p1(cy)} r="1.7" fill={INK} />)}
      {hasCosts && (
        <path
          d={layers.map((_, i) => {
            const y = g.mids[i]!(g.xs)
            const r = g.xs + g.k.shaft / 2 + 2
            return Math.abs(g.costs[i]! - y) > 3 ? `M${p1(r)} ${p1(y)}L${p1(g.costX - 2)} ${p1(g.costs[i]!)}` : `M${p1(r)} ${p1(y)}H${p1(g.costX - 2)}`
          }).join('')}
          fill="none" stroke={BLUE} strokeWidth="0.9"
        />
      )}
    </>
  )
}

/** What the thickness means, as on any section. */
function Scale({ g, W, small, priced, show }: { g: Ground; W: number; small: boolean; priced: boolean; show: boolean }) {
  if (small || !show) return null
  const step = [0.2, 0.1, 0.05, 0.02, 0.01].find((s) => s * g.perUnit <= 24) ?? 0.01
  const h = step * g.perUnit
  const x = g.k.pad
  const y = g.base + 27
  const thin = g.raised.some(Boolean)
  const narrow = W < 560
  if (!priced) return <text x={x} y={y - 6} className="scale">One of these tokens has no price, so the layers are drawn equal.</text>
  return (
    <g>
      <path d={`M${x} ${p1(y)}h7M${x} ${p1(y - h)}h7M${x + 3.5} ${p1(y)}V${p1(y - h)}`} stroke={INK} strokeWidth="1.1" fill="none" />
      <text x={x + 14} y={p1(y - h / 2 + 4)} className="scale">
        {`${step * 100}% of value, at the well.`}
        {thin && (narrow ? ' Thinner is not to scale.' : ' The thinnest layers are drawn thicker than they are, so you can see them.')}
      </text>
    </g>
  )
}

/** The one thing that moves: water in the shaft, when a trade goes through. What came of it has `room` pixels to be written in. */
function Runner({ g, run, box, room }: { g: Ground; run: Run; box: RefObject<HTMLDivElement | null>; room: number }) {
  const level = useRef(0)
  const { phase, side, gave, got } = run
  // The list of composites is read again right after a trade. That moves the rock a little, and must not start this over.
  const now = useRef(g)
  now.current = g
  const space = useRef(room)
  space.current = room
  const again = useRef(() => {})
  useEffect(() => again.current(), [g])
  useEffect(() => {
    const root = box.current
    if (!root) return
    const front = root.querySelector('.js-front')!
    const pond = root.querySelector('.js-pond')!
    const out = root.querySelector<SVGTextElement>('.js-out')!
    const label = root.querySelector('.js-label')!
    /** Water fills the shaft from `lo` to `hi`, 0 at the bottom and 1 at the mouth. */
    const shaft = (lo: number, hi: number) => {
      const g = now.current
      const tall = g.bottom - g.mouth
      front.setAttribute('y', String(g.bottom - hi * tall))
      front.setAttribute('height', String(Math.max(0, hi - lo) * tall))
    }
    const basin = (v: number) => pond.setAttribute('y', String(now.current.floor + 4 - v * now.current.k.depth))
    const text = (words: string, seen: number, rise: number) => {
      if (out.textContent !== words) {
        out.textContent = words
        // About six tenths of its height is the width of a letter.
        out.style.fontSize = `${Math.min(34, space.current / (0.6 * Math.max(1, words.length))).toFixed(1)}px`
      }
      out.setAttribute('opacity', seen.toFixed(3))
      out.setAttribute('y', String(now.current.ground + 9 + (1 - rise) * (now.current.k.depth * 0.55)))
    }
    const name = (v: number) => label.setAttribute('opacity', v.toFixed(3))
    const rest = () => {
      shaft(0, 0)
      basin(0)
      text('', 0, 0)
      name(1)
    }
    again.current = rest
    if (phase === 'idle') {
      level.current = 0
      rest()
      return
    }
    const { ground, k } = now.current
    const at = root.getBoundingClientRect().top + ground - 60
    if (at < -40 || at + k.depth + 260 > innerHeight) scrollBy({ top: at, behavior: still() ? 'instant' : 'smooth' })
    if (still()) {
      again.current = () => {
        shaft(0, phase === 'done' ? 1 : 0)
        text(phase === 'done' ? got : '', 1, 1)
      }
      again.current()
      return
    }
    let frame = 0
    const t0 = performance.now()
    const part = (t: number, from: number, long: number) => Math.min(1, Math.max(0, (t - from) / long))
    const first = level.current
    const paint = (t: number) => {
      if (phase === 'pending') {
        level.current = 0.2 * (1 - Math.exp(-t / 2600))
        if (side === 'buy') shaft(0, level.current)
        else {
          shaft(1 - level.current, 1)
          basin(0.42 * easeOut(part(t, 0, 500)))
          text(gave, 1 - part(t, 0, 420), 1 - easeInOut(part(t, 0, 480)))
          name(1 - part(t, 0, 260))
        }
      } else if (side === 'buy') {
        const up = first + (1 - first) * easeInOut(part(t, 0, 1500))
        const gone = easeInOut(part(t, 3100, 1100))
        shaft(gone, up)
        basin(0.66 * easeOut(part(t, 1420, 520)) * (1 - easeInOut(part(t, 2950, 950))))
        text(got, part(t, 1500, 360), easeOut(part(t, 1500, 1300)))
        name(1 - part(t, 1250, 250) + part(t, 3600, 400))
      } else {
        const lead = first + (1 - first) * easeInOut(part(t, 0, 1300))
        const tail = easeInOut(part(t, 700, 1500))
        shaft(1 - lead, 1 - tail)
        basin(0.42 * (1 - easeInOut(part(t, 0, 800))))
        text(got, part(t, 1700, 360), easeOut(part(t, 1700, 900)))
        name(part(t, 600, 400))
      }
    }
    const step = (now: number) => {
      paint(now - t0)
      if (phase === 'pending' || now - t0 < 4300) frame = requestAnimationFrame(step)
    }
    again.current = () => paint(performance.now() - t0)
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [phase, side, gave, got, box])
  return null
}
