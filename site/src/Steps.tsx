/** How a trade runs, in four small sections that share one ground. */
import { TINTS } from './geology'

const INK = '#15191c'
const BLUE = '#0057b8'
const PAPER = '#f8faf9'
const [W, H] = [320, 208]
const [X, S] = [160, 26]
const CUT = [104, 136, 164, 200]
const MID = [120, 150, 182]
const T = [7, 4.5, 8]
const ROCK = [[TINTS.lemon, 'shale'], [TINTS.mint, 'volcanic'], [TINTS.rose, 'granite']] as const

const GROUND = `M0 46H52C76 46 76 88 104 88H216C244 88 244 46 268 46H${W}`
const TOP = 74

function Figure({ n }: { n: 1 | 2 | 3 | 4 }) {
  const l = X - S / 2
  let slot = X - 19.5 / 2
  const streams = MID.map((y, i) => {
    const a = slot
    slot += T[i]!
    const h = T[i]! / 2
    return {
      y, h,
      up: `M${l - 1} ${y - h}H${a - 4 > l ? a - 4 : l}Q${a} ${y - h} ${a} ${y - h - 4}V${TOP}H${a + T[i]!}V${y + h - 7}Q${a + T[i]!} ${y + h} ${a + T[i]! - 7} ${y + h}H${l - 1}Z`,
      seep: `M${l} ${y - h}L${l - 44} ${y - 1}L${l - 74} ${y}L${l - 44} ${y + 1}L${l} ${y + h}Z`,
      roots: `M${l - 28} ${y}q-16 0 -30 -8M${l - 44} ${y}q-14 0 -26 7M${l - 60} ${y}q-12 -1 -22 -6`,
    }
  })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <path d={`${GROUND}V104H0Z`} fill="#f0f1ea" />
      <path d={`${GROUND}V104H0Z`} fill="url(#r-soil)" />
      {ROCK.map(([tint, pattern], i) => (
        <g key={pattern}>
          <rect y={CUT[i]} width={W} height={CUT[i + 1]! - CUT[i]!} fill={tint} />
          <rect y={CUT[i]} width={W} height={CUT[i + 1]! - CUT[i]!} fill={`url(#r-${pattern})`} />
        </g>
      ))}
      <path d={CUT.map((y) => `M0 ${y}H${W}`).join('')} stroke={INK} strokeWidth="0.9" />
      <path d={GROUND} fill="none" stroke={INK} strokeWidth="1.6" />
      <path d="M66 52H254" stroke={INK} strokeWidth="0.9" strokeDasharray="8 5" strokeOpacity="0.8" />
      <path d={`M${l} ${TOP}V192H${l + S}V${TOP}Z`} fill={PAPER} />
      {n === 1 && (
        <g fill="none" stroke={BLUE} strokeWidth="5">
          <path d={`M${X} 34V146`} />
          <path d={`M${X - 8} 140l8 12l8 -12Z`} fill={BLUE} strokeWidth="1" />
        </g>
      )}
      {n === 2 && streams.map((s) => <g key={s.y} fill={BLUE}><path d={s.seep} /><path d={s.roots} fill="none" stroke={BLUE} strokeLinecap="round" /><path d={s.up} fillOpacity="0.3" /></g>)}
      {n === 3 && (
        <g fill={BLUE}>
          {streams.map((s) => <path key={s.y} d={s.up} />)}
          {MID.map((y) => [0, 1, 2, 3, 4].map((j) => <circle key={`${y}${j}`} cx={l + S + 12 + j * 11 + (j % 2) * 3} cy={y + (j % 2 ? 4.5 : -4) + (j % 3)} r="1.8" />))}
        </g>
      )}
      <path d={`M${l} ${TOP}V192H${l + S}V${TOP}`} fill="none" stroke={INK} strokeWidth="2.2" />
      <path d={`M${l - 7} ${TOP}H${l + S + 7}`} stroke={INK} strokeWidth="2.8" />
      {n === 1 && <text x={X} y="24" textAnchor="middle" className="fig-water">HYPE</text>}
      {n === 3 && <text textAnchor="end" className="fig-land" stroke={TINTS.mint}><tspan x={l - 9} y="148">0.1%</tspan><tspan x={l - 9} y="161">stays</tspan></text>}
      {n === 4 && (
        <>
          <text x={X} y="24" textAnchor="middle" className="fig-water">shares</text>
          <text x={X + 27} y="85" className="fig-zero">0</text>
        </>
      )}
    </svg>
  )
}

const STEPS: [string, string][] = [
  ['You pay HYPE.', 'You swap in a Uniswap v4 pool that has nothing in it. The hook behind the pool takes the whole swap, so the empty pool is never touched.'],
  ['The hook buys each token.', 'Each in its own pool, where it already trades, in the proportions of the recipe. A composite inside is minted the same way.'],
  ['It mints your shares.', "It hands the tokens to Montra’s contract and gets shares. One part in a thousand of each token stays in the basket, so every share holds a little more."],
  ['You have the shares.', 'The pool is as empty as before. If any step fails, all of it does, and nothing moves. A sale is the same four steps, backwards.'],
]

export function Steps() {
  return (
    <section className="steps" id="how" aria-labelledby="how-h">
      <div className="top">
        <h2 id="how-h">How a trade runs</h2>
        <p>
          An artesian well has no pump: the water rises on its own pressure, from rock far below. This pool has no liquidity: its depth comes up
          from the pools of the tokens inside. Montra has a primary market, where shares are minted and redeemed, and a secondary one, where they
          change hands in pools. This is both at once. Every trade in the pool mints or redeems.
        </p>
      </div>
      <ol>
        {STEPS.map(([head, text], i) => (
          <li key={head}>
            <Figure n={(i + 1) as 1 | 2 | 3 | 4} />
            <h3>{head}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
