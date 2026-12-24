import { thicknesses, type Layer } from './geology'

const INK = '#15191c'

/** A box from the Explanation: tint, pattern and unit code. */
export function Swatch({ layer, w = 54, h = 34 }: { layer: Layer; w?: number; h?: number }) {
  const inner = layer.inner
  const at = thicknesses(inner.map((l) => l.weight), 1, 0.08).t
  let y = 0
  const lens = `M4 ${h / 2}Q${w / 2} ${-h * 0.22} ${w - 4} ${h / 2}Q${w / 2} ${h * 1.22} 4 ${h / 2}Z`
  const id = `lens-${layer.key.slice(2, 12)}`
  return (
    <svg className="swatch" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      <rect width={w} height={h} fill={layer.tint} />
      <rect width={w} height={h} fill={`url(#s-${layer.pattern})`} />
      {inner.length > 0 && (
        <>
          <clipPath id={id}><path d={lens} /></clipPath>
          <g clipPath={`url(#${id})`}>
            {inner.map((l, i) => {
              const top = 4 + y * (h - 8)
              y += at[i]!
              return <rect key={l.key} y={top} width={w} height={at[i]! * (h - 8) + 1} fill={l.tint} />
            })}
          </g>
          <path d={lens} fill="none" stroke={INK} strokeWidth="1" />
        </>
      )}
      <text x={w / 2} y={h / 2 + 4.6} textAnchor="middle" className="code-swatch" stroke={inner.length ? '#f8faf9' : layer.tint}>{layer.code}</text>
      <rect x="0.5" y="0.5" width={w - 1} height={h - 1} fill="none" stroke={INK} />
    </svg>
  )
}

/** The recipe laid on its side: as wide as each token's share of the value. */
export function Core({ layers, w = 168, h = 18 }: { layers: Layer[]; w?: number; h?: number }) {
  const { t } = thicknesses(layers.map((l) => l.weight), w, 2.5)
  let x = 0
  const at = t.map((v) => (x += v) - v)
  const words = layers.map((l) => `${l.symbol}${l.weight === null ? '' : ` ${Math.round(l.weight * 100)}%`}`).join(', ')
  return (
    <svg className="core" viewBox={`0 0 ${w} ${h}`} width={w} height={h} preserveAspectRatio="none" role="img" aria-label={words}>
      <title>{words}</title>
      {layers.map((l, i) => (
        <g key={l.key}>
          <rect x={at[i]} width={t[i]} height={h} fill={l.tint} />
          {t[i]! > 6 && !l.inner.length && <rect x={at[i]} width={t[i]} height={h} fill={`url(#s-${l.pattern})`} />}
          {l.inner.length > 0 && <Inside layers={l.inner} x={at[i]!} w={t[i]!} h={h} />}
          {i > 0 && <path d={`M${at[i]} 0v${h}`} stroke={INK} strokeWidth="0.9" />}
        </g>
      ))}
      <rect x="0.5" y="0.5" width={w - 1} height={h - 1} fill="none" stroke={INK} />
    </svg>
  )
}

function Inside({ layers, x, w, h }: { layers: Layer[]; x: number; w: number; h: number }) {
  const { t } = thicknesses(layers.map((l) => l.weight), h - 5, 1.5)
  let y = 2.5
  const at = t.map((v) => (y += v) - v)
  return (
    <g>
      {layers.map((l, i) => <rect key={l.key} x={x + 2.5} width={Math.max(0, w - 5)} y={at[i]} height={t[i]} fill={l.tint} />)}
      <rect x={x + 2.5} width={Math.max(0, w - 5)} y={2.5} height={h - 5} fill="none" stroke={INK} strokeWidth="0.7" />
    </g>
  )
}
