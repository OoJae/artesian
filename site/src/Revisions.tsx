/** What Montra's docs say a composite does not do yet, and what is so here. Every quotation is word for word, with its page. */
import { countOf, deepOf, figure } from './depth'
import { market } from './Explanation'
import { day, usd } from './format'
import { familyOf } from './geology'
import type { Artesian, Composite, Hex } from './lib/types'
import { MONTRA, toTheTrade } from './links'
import { count } from './names'
import { Quotes } from './Quotes'

const ROWS: { on: string; said: string; page: string; path: string; now: string; how: string; seen?: boolean }[] = [
  {
    on: 'A basket of baskets',
    said: 'Such a composite is minted and redeemed in kind; the zap does not mint the inner one on the way.',
    page: 'FAQ', path: '/docs/faq',
    now: 'Now the zap itself goes deeper.',
    how: 'DWSR4, an old basket of Dowser’s, is 60% HYPE and 40% BEDROCK. The zap buys the BEDROCK in its own pool, so about 200 HYPE of DWSR4 make the next share 5% dearer. Handed the empty pool as its route, the same zap took about 4,500 HYPE before that, on 25 December. No contract has to change: Montra’s page only has to name this hook. A swap here mints the ones inside on the way, however many levels down.',
  },
  {
    on: 'A new composite',
    said: 'The secondary market is a pool, where shares trade at the pool’s price. A new composite often has none yet, or a thin one, and that is normal.',
    page: 'How it works', path: '/how-it-works',
    now: 'Now it has one.',
    how: 'A basket made here has its pool in the same transaction. One made anywhere else has it from the first trade, once every token inside has a pool on the list, and anyone can list one. Nobody has to put anything in.',
  },
  {
    on: 'Token X, priced in a composite',
    said: 'Two markets to keep deep. X’s pool, and the composite’s. A thin composite market makes X dearer to reach from HYPE; minting in kind does not depend on it.',
    page: 'Pair a token with a composite', path: '/docs/pairing',
    now: 'Now one will do.',
    how: 'HYPE to the composite to X is one swap through two pools, and the first of them needs nobody’s liquidity. So a token can be priced in a basket that nobody has made a pool for. Those that exist today are priced in Montra’s own, which have pools, and can be traded this way as well.',
    seen: true,
  },
  {
    on: 'The zap, from your contract',
    said: 'It cannot be a step inside your own Uniswap v4 unlock.',
    page: 'Vaults and strategies', path: '/docs/vaults',
    now: 'A swap here can.',
    how: 'Outside an unlock your contract can call the zap. Inside one it had to buy and approve every token and call mint itself, unless the composite had a pool with something in it. Here that is one more swap, with no API and no list of routes.',
  },
]

/** A few to compare: Montra's four, and three that others made and that hold different things. */
const SOME = [
  '0x78688be7f30a2c57614ea3ac62ad48bcc8c69806', // BEDROCK
  '0x3682cd0953f5447b0d130e647efff6159118985f', // HOPE
  '0xf1c4a3c314e752dfb5873766c25a04071a5ccd2f', // FOX
  '0x9671f16fdd4032480d3a5aeb3669aa9fa34707ee', // SACK
  '0x78dcc3cd151357faf207bdc126bef46ef5d01df1', // COMPUTE
  '0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4', // ELON
  '0xc76051ec06d24f434d8cca2929c90af32fee3a66', // MEGACAP
]

/** How much of a basket's value is HYPE or dollars, as a fraction. That part is as deep as anybody wants. Null when something in it has no price. */
function money(c: Composite, all: Composite[], depth = 0): number | null {
  let sum = 0
  for (const l of c.legs) {
    if (l.weight === null) return null
    const inner = l.isComposite && depth < 6 ? all.find((x) => x.address === l.token) : undefined
    const part = inner ? money(inner, all, depth + 1) : ['HYPE', 'dollars'].includes(familyOf(l)) ? 1 : 0
    if (part === null) return null
    sum += l.weight * part
  }
  return sum
}

/** The pools with something in them and the empty ones, by the same measure. */
function Depth({ api, list }: { api: Artesian; list: Composite[] | null }) {
  const rows = SOME.flatMap((a) => {
    const c = list?.find((x) => x.address === a)
    const deep = c && deepOf(api, c)
    return c && deep && !deep.endless ? [{ c, deep, part: money(c, list!) }] : []
  })
  if (!rows.length || !api.depths) return null
  return (
    <table className="depth">
      <caption>How deep a pool is, as Montra measures it</caption>
      <thead>
        <tr>
          <th scope="col">Composite</th><th scope="col" className="n">All shares hold</th><th scope="col" className="n money">HYPE or dollars inside</th>
          <th scope="col" className="n">Its own pool</th><th scope="col" className="n">The empty one here</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ c, deep, part }) => (
          <tr key={c.address}>
            <th scope="row"><a href={`#/w/${c.address}`} onClick={() => toTheTrade()}>{c.symbol}</a></th>
            <td className="n">{usd(c.heldUsd)}</td>
            <td className="n money">{part === null ? 'not known' : part < 0.005 ? 'none' : `${Math.round(part * 100)}%`}</td>
            <td className="n">{market(c)}</td>
            <td className="n"><em>{figure(deep.here)} HYPE</em></td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td colSpan={5}>
        The HYPE that a buy spends or a sale fetches before the price has moved 5%, whichever is less. The last column was measured on {day(Date.parse(api.depths.at))}. HYPE
        inside a basket needs no pool, so a basket with much of it goes deep. ELON and MEGACAP hold thinly traded stock tokens, and are deeper in their own pools.
      </td></tr></tfoot>
    </table>
  )
}

export function Revisions({ api, list, launch, explorer }: {
  api: Artesian
  list: Composite[] | null
  /** Our own purchase of a launch that is priced in a composite. */
  launch: Hex | null
  explorer: string
}) {
  const n = countOf(api, list)
  return (
    <section className="revisions" id="revisions" aria-labelledby="revisions-h">
      <div className="top">
        <h2 id="revisions-h">What a pool adds</h2>
        <p>
          Montra’s own zap already turns HYPE into most of these baskets. But it is not a pool, so no v4 swap can include it, and it can go no deeper than the pools on its way.
          {n && <> Of the first {n.of} composites, {n.montras ? `only Montra’s own ${count(n.before)}` : n.before} had a pool 1 HYPE deep. Here {n.here} have, and {n.hundred} of them are over 100 HYPE deep, leaving out {count(n.nearly)} that hold almost nothing but HYPE.</>}
          {' '}These lines in Montra’s docs read differently once there is a pool.
        </p>
        <Depth api={api} list={list} />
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
        <Quotes api={api} list={list} />
      </ol>
    </section>
  )
}
