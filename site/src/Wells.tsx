import { memo, useMemo, useState } from 'react'
import { deepOf, figure, type Deep } from './depth'
import { market } from './Explanation'
import { ago, day, num, short, usd, whole } from './format'
import { layersOf, type Layer } from './geology'
import { useSeen } from './hooks'
import type { Artesian, Composite, Price } from './lib/types'
import { inDollars, twins, usePrices } from './state'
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
  const deeps = useMemo(() => new Map<string, Deep | null>((list ?? []).map((c) => [c.address, deepOf(api, c)])), [api, list])
  const prices = usePrices(api, useMemo(() => shown?.map((r) => r.c) ?? null, [shown]), seen, TRIAL)
  const count = (f: (c: Composite) => boolean) => (list ? list.filter(f).length : null)
  /** The newest one that somebody else made. Nobody did anything for it to trade here. */
  const newest = useMemo(
    () => (list ?? []).filter((c) => c.createdAt !== null && c.tradable.ok && !c.house && c.creator !== api.addresses.wellhead)
      .reduce<Composite | null>((a, c) => (a && a.createdAt! >= c.createdAt! ? a : c), null),
    [list, api],
  )
  const small = count((c) => c.heldUsd !== null && c.heldUsd < 1)
  const choices: [Filter, string, number | null][] = [
    ['all', 'All', list?.length ?? null],
    ['dry', 'No market of their own', count(hadNone)],
    ['stuck', live ? 'Cannot trade' : 'Will not trade', list?.some((c) => !c.tradable.ok && !c.tradable.sure) ? null : count((c) => !c.tradable.ok)],
  ]
  return (
    <section className="wells" id="wells" aria-labelledby="wells-h">
      <div className="top">
        <h2 id="wells-h">Index of wells</h2>
        <p>
          Every composite on Elysium, richest first, by the value of all its shares. Most have no market of their own, because somebody would have to
          put money into a pool first. Here nobody has to.{small !== null && small > 0 && <> {small} of them hold less than a dollar.</>}
          {live && newest && <> The newest, <a href={`#/w/${newest.address}`} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); onChoose(newest) } }}>{newest.symbol}</a>, was made {ago(newest.createdAt! / 1000)}, and it can be traded here already.</>}
          {' '}{live ? 'Prices here are for a trade of 0.1 HYPE, in HYPE for one share.' : 'Prices to buy and sell will be here once Artesian is deployed.'}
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
            <th scope="col" className="n own">Own pool’s depth</th>
            {live && <th scope="col" className="n here">Depth here</th>}
          </tr>
        </thead>
        <tbody>
          {shown
            ? shown.map(({ c, layers }) => <Row key={c.address} c={c} twin={twins(c, list!)} layers={layers} live={live} price={prices[c.address]} deep={deeps.get(c.address) ?? null} on={c.address === chosen} onChoose={onChoose} />)
            : Array.from({ length: FEW }, (_, i) => <tr key={i} className="wait"><td colSpan={live ? 8 : 5}>&nbsp;</td></tr>)}
        </tbody>
      </table>
      {rows && rows.length > FEW && !every && (
        <p className="more"><button type="button" onClick={() => setEvery(true)}>Show the other {rows.length - FEW} wells</button></p>
      )}
      <p className="note">
        Depth, as Montra measures it, is the HYPE that a buy spends or a sale fetches before the price has moved 5%, whichever is less.
        “None” is a composite with no pool at all, “empty” one with next to nothing in it.
        {live && api.depths && <> The pools here hold nothing. They are as deep as those of the tokens inside, measured on {day(Date.parse(api.depths.at))}. “No end” is more than {whole(api.depths.enough)} HYPE: what is in such a basket, or what it has earned and not collected, is next to nothing but HYPE.</>}
        {' '}What a share holds includes the holder rewards that wait for the basket. Montra’s page leaves those out until somebody collects them.
      </p>
    </section>
  )
}

const Row = memo(function Row({ c, twin, layers, live, price, deep, on, onChoose }: {
  c: Composite
  /** How deep its pool here is, where that has been measured. */
  deep: Deep | null
  /** Another one goes by the same name, so say whose it is. */
  twin: boolean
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
        {(c.house || twin) && <small>{[c.house && 'not made by Montra', twin && `made by ${short(c.creator)}`].filter(Boolean).join(', ')}</small>}
      </th>
      <td className="strip"><Core layers={layers} w={300} h={20} /></td>
      <td className="n holds" data-label="One share">{holds === null ? 'not priced' : <>{num(holds, 4, true)}<i> HYPE</i> <small>{usd(inDollars(holds, c))}</small></>}</td>
      {live && (c.tradable.ok ? (
        <>
          <td className="n buy" data-label="Buy">{say(price?.buy)}</td>
          <td className="n sell" data-label="Sell">{say(price?.sell)}</td>
        </>
      ) : <td className="why" colSpan={2}>{c.tradable.sure ? c.tradable.why : 'Reading its pools.'}</td>)}
      <td className={`n own${had(c) ? ' had' : ''}`} data-label="Own pool’s depth">{market(c)}</td>
      {live && <td className="n here" data-label={c.tradable.ok ? 'Depth here' : undefined}>{!c.tradable.ok ? '' : !deep ? 'not measured' : deep.endless ? 'no end' : deep.here < 0.05 ? 'too thin' : `${figure(deep.here)} HYPE`}</td>}
    </tr>
  )
})
