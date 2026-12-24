/** What Montra's docs say a composite does not do yet, and what is so here. Every quotation is word for word, with its page. */
import { day } from './format'
import type { Hex, Measured } from './lib/types'
import { MONTRA } from './links'

const ROWS: { on: string; said: string; page: string; path: string; now: string; how: string; seen?: boolean }[] = [
  {
    on: 'A new composite',
    said: "The secondary market is a pool, where shares trade at the pool’s price. A new composite often has none yet, or a thin one, and that is normal.",
    page: 'How it works', path: '/how-it-works',
    now: 'Now it has one.',
    how: 'A basket made here has its pool in the same transaction. One made anywhere else has it from the first trade, once every token inside has a pool on the list, and anyone can list one. Nobody has to put anything in.',
  },
  {
    on: 'Token X, priced in a composite',
    said: "Two markets to keep deep. X’s pool, and the composite’s. A thin composite market makes X dearer to reach from HYPE; minting in kind does not depend on it.",
    page: 'Pair a token with a composite', path: '/docs/pairing',
    now: 'Now there is one.',
    how: "HYPE to the composite to X is one swap through two pools, and the first of them needs nobody’s liquidity. A launch can even be priced in a basket that has no pool at all. All nine that are priced in a composite today can be traded this way.",
    seen: true,
  },
  {
    on: 'A basket of baskets',
    said: 'Such a composite is minted and redeemed in kind; the zap does not mint the inner one on the way.',
    page: 'Questions', path: '/docs/faq',
    now: 'Now it is one swap.',
    how: "The ones inside are minted on the way, however deep it goes. Montra’s own zap can do it too, unchanged, with a pool here as its route to the one inside.",
  },
  {
    on: 'The zap, from your contract',
    said: 'It cannot be a step inside your own Uniswap v4 unlock.',
    page: 'Vaults and strategies', path: '/docs/vaults',
    now: 'A swap here can.',
    how: 'Until now your contract had to buy and approve every token and call mint itself. Here that is one more swap, with no API and no list of routes.',
  },
]

export function Revisions({ measured, launch, explorer }: {
  measured: Measured | null
  /** Our own purchase of a launch that is priced in a composite. */
  launch: Hex | null
  explorer: string
}) {
  return (
    <section className="revisions" id="revisions" aria-labelledby="revisions-h">
      <div className="top">
        <h2 id="revisions-h">What a pool adds</h2>
        <p>
          Montra’s own page already turns HYPE into most of these baskets, at the press of a button. But nothing that trades pools can press a
          button. Four lines in Montra’s docs read differently once there is a pool.
        </p>
        {measured && (
          <dl className="measured">
            <dt>{measured.deepBefore.length}</dt>
            <dd>of {measured.composites} composites had a pool of their own 1 HYPE deep.</dd>
            <dt><em>{measured.deepHere}</em></dt>
            <dd>take a trade of 1 HYPE here within 5% of what a share holds, both ways, fees included. Measured on {day(Date.parse(measured.at))}.</dd>
          </dl>
        )}
      </div>
      <ol>
        {ROWS.map((r) => (
          <li key={r.on}>
            <h3>{r.on}</h3>
            <blockquote cite={MONTRA + r.path}>
              <p>“{r.said}”</p>
              <footer><a href={MONTRA + r.path} target="_blank" rel="noreferrer">{r.page}</a></footer>
            </blockquote>
            <p>
              <b>{r.now}</b> {r.how}
              {r.seen && launch && <> <a href={`${explorer}/tx/${launch}`} target="_blank" rel="noreferrer">Here is one we bought</a>.</>}
            </p>
          </li>
        ))}
      </ol>
    </section>
  )
}
