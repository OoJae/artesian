import { memo, useMemo, useState } from 'react'
import { market } from './Explanation'
import { num, usd } from './format'
import { layersOf, type Layer } from './geology'
import { useSeen } from './hooks'
import type { Artesian, Composite, Price } from './lib/types'
import { inDollars, usePrices } from './state'
import { Core } from './Swatch'

const TRIAL = 10n ** 17n
const FEW = 14

type Filter = 'all' | 'dry' | 'stuck'
/** Whether somebody had put a usable market under it: a pool of its own, at least 1 HYPE deep. */
export const had = (c: Composite) => (c.ownDepthHype ?? 0) >= 1
/** Whether nobody had made a usable market in it before. */
export const hadNone = (c: Composite) => !had(c)

export function Wells({ api, list, chosen, onChoose }: {
  api: Artesian
  list: Composite[] | null
  chosen: string | null
  onChoose(c: Composite): void
}) {
  const live = api.addresses.artesian !== null
  const [filter, setFilter] = useState<Filter>('all')
  const [every, setEvery] = useState(false)
  const [table, seen] = useSeen<HTMLTableElement>()
  const rows = useMemo(() => {
    if (!list) return null
    const keep = filter === 'all' ? list : filter === 'dry' ? list.filter(hadNone) : list.filter((c) => !c.tradable.ok)
    return keep.map((c) => ({ c, layers: layersOf(c, list) }))
  }, [list, filter])
  const shown = useMemo(() => rows && (every ? rows : rows.slice(0, FEW)), [rows, every])
  const prices = usePrices(api, useMemo(() => shown?.map((r) => r.c) ?? null, [shown]), seen, TRIAL)
  const count = (f: (c: Composite) => boolean) => (list ? list.filter(f).length : null)
  const choices: [Filter, string, number | null][] = [
    ['all', 'All', list?.length ?? null],
    ['dry', 'No market of their own', count(hadNone)],
    ['stuck', live ? 'Cannot trade' : 'Will not trade', count((c) => !c.tradable.ok)],
  ]
  return (
    <section className="wells" id="wells" aria-labelledby="wells-h">
      <div className="top">
        <h2 id="wells-h">Index of wells</h2>
        <p>
          Every composite on Elysium, richest first. Most have no market of their own, because somebody would have to put up the liquidity, and
          most hold a few dollars. Here nobody has to. {live ? 'Prices here are for a trade of 0.1 HYPE, in HYPE for one share.' : 'Prices to buy and sell will be here once Artesian is deployed.'}
        </p>
        <fieldset className="filter">
          <legend className="hide">Show</legend>
          {choices.map(([id, name, n]) => (
            <label key={id}>
              <input type="radio" name="wells" checked={filter === id} onChange={() => { setFilter(id); setEvery(false) }} />
              <span>{name}{n !== null && <> <b>{n}</b></>}</span>
            </label>
          ))}
        </fieldset>
      </div>
      <table ref={table} className={live ? undefined : 'unpriced'}>
        <thead>
          <tr>
            <th scope="col" className="n">No.</th>
            <th scope="col">Composite</th>
            <th scope="col" className="strip">Recipe, by value</th>
            <th scope="col" className="n">One share holds</th>
            {live && <th scope="col" className="n buy">Buy</th>}
            {live && <th scope="col" className="n sell">Sell</th>}
            <th scope="col" className="n own">Its own market</th>
          </tr>
        </thead>
        <tbody>
          {shown
            ? shown.map(({ c, layers }) => <Row key={c.address} c={c} layers={layers} live={live} price={prices[c.address]} on={c.address === chosen} onChoose={onChoose} />)
            : Array.from({ length: FEW }, (_, i) => <tr key={i} className="wait"><td colSpan={live ? 7 : 5}>&nbsp;</td></tr>)}
        </tbody>
      </table>
      {rows && rows.length > FEW && !every && (
        <p className="more"><button type="button" onClick={() => setEvery(true)}>Show the other {rows.length - FEW} wells</button></p>
      )}
      <p className="note">
        A market here is a pool at least 1 HYPE deep within 5% of its price, the depth from which Montra compares a pool’s price with the value.
        “None” is a composite with no pool at all, “empty” one with next to nothing in it.
      </p>
    </section>
  )
}

const Row = memo(function Row({ c, layers, live, price, on, onChoose }: {
  c: Composite
  layers: Layer[]
  live: boolean
  price: Price | undefined
  on: boolean
  onChoose(c: Composite): void
}) {
  const holds = price?.holds ?? c.valueHype
  const say = (x: number | null | undefined) => (x === undefined ? <span className="soon">…</span> : x === null ? 'too thin' : num(x, 4, true))
  return (
    <tr className={`${on ? 'on' : ''}${holds !== null && holds < 0.001 ? ' tiny' : ''}`} onClick={(e) => { if (!(e.target as Element).closest('a')) onChoose(c) }}>
      <td className="n no">{c.index}</td>
      <th scope="row">
        <a href={`#/w/${c.address}`} aria-current={on || undefined} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); onChoose(c) } }}>
          <b>{c.symbol}</b> <span>{c.name !== c.symbol && c.name}</span>
        </a>
      </th>
      <td className="strip"><Core layers={layers} w={300} h={20} /></td>
      <td className="n holds" data-label="Holds">{holds === null ? 'not priced' : <>{num(holds, 4, true)} <small>{usd(inDollars(holds, c))}</small></>}</td>
      {live && (c.tradable.ok ? (
        <>
          <td className="n buy" data-label="Buy">{say(price?.buy)}</td>
          <td className="n sell" data-label="Sell">{say(price?.sell)}</td>
        </>
      ) : <td className="why" colSpan={2}>{c.tradable.why}</td>)}
      <td className={`n own${had(c) ? ' had' : ''}`} data-label="Own market">{market(c)}</td>
    </tr>
  )
})
