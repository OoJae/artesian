import { useEffect, useState } from 'react'
import { num, toNumber, whole } from './format'
import { MONTRA } from './links'
import { Count, count, listed } from './names'
import { why } from './state'
import type { Address, Artesian, Composite, LaunchQuote, LaunchRehearsal } from './lib/types'

const PAGE = `${MONTRA}/docs/launch-quotes`

/**
 * The composites that Montra's launchpad has listed to price a launch in and then paused, and what a pool here gives them. It is
 * read from Montra's own book, so when they are opened again this row goes away.
 */
export function Quotes({ api, list }: { api: Artesian; list: Composite[] | null }) {
  const [quotes, setQuotes] = useState<LaunchQuote[] | null>(null)
  const [chosen, choose] = useState<Address | null>(null)
  const [trial, setTrial] = useState<{ of: Address; it: LaunchRehearsal | string | null } | null>(null)
  const known = list?.length ?? 0
  useEffect(() => {
    if (!list || !known || api.addresses.artesian === null) return
    let here = true
    let timer = 0
    const ask = () => api.launchQuotes(list).then((q) => here && setQuotes(q), () => { if (here) timer = window.setTimeout(ask, 6_000) })
    void ask()
    return () => { here = false; clearTimeout(timer) }
  }, [api, known])

  const find = (a: Address) => list?.find((c) => c.address === a)
  const all = (quotes ?? []).flatMap((q) => { const c = find(q.composite); return c ? [{ c, paused: q.paused }] : [] })
  const paused = all.filter((q) => q.paused).map((q) => q.c)
  const open = all.filter((q) => !q.paused).map((q) => q.c)
  const works = paused.filter((c) => c.tradable.ok)
  if (!works.length) return null

  const it = works.find((c) => c.address === chosen) ?? works[0]!
  const mine = trial?.of === it.address ? trial.it : undefined
  const running = mine === null
  const run = () => {
    const of = it.address
    setTrial({ of, it: null })
    const say = (said: LaunchRehearsal | string) => setTrial((t) => (t?.of === of ? { of, it: said } : t))
    api.rehearseLaunch(it).then(say, (e) => say(why(e)))
  }
  const shallow = paused.every((c) => (c.ownDepthHype ?? 0) < 1)
  return (
    <li>
      <h3>A basket to price a launch in</h3>
      <blockquote cite={PAGE}>
        <p>“Where the composite has a pool the site can route through, the token’s page offers HYPE.”</p>
        <footer><a href={PAGE} target="_blank" rel="noreferrer">Composites as launch quotes</a></footer>
      </blockquote>
      <div className="quotes">
        <p>
          <b>Now it can be one swap.</b> By its own book on the chain, Montra’s launchpad lists {count(all.length)} composites that a new token can be priced in.
          {open.length > 0 && <> {open.every((c) => c.byMontra) ? `Its own ${count(open.length)}` : Count(open.length)} {open.length === 1 ? 'is' : 'are'} open.</>}
          {' '}{Count(paused.length)} that others made, {listed(paused.map((c) => c.symbol))}, {paused.length === 1 ? 'is' : 'are'} paused{shallow && ', and none of them has a pool of its own 1 HYPE deep'}.
          {' '}Without a pool, Montra’s page does it in two steps: its zap buys the basket, and the basket pays for the token. Through the empty pool, HYPE to the basket to the token is one swap. For now only the chain knows this way: Montra’s page would take it once its rules name this hook. Try it:
        </p>
        <div className="tries">
          {works.map((c) => (
            <label key={c.address}>
              <input type="radio" name="launch-in" checked={it === c} disabled={running} onChange={() => choose(c.address)} />
              <span>{c.symbol}</span>
            </label>
          ))}
          <button type="button" className="try" aria-disabled={running || undefined} onClick={() => { if (!running) run() }}>{running ? 'Running it' : `Launch a token priced in ${it.symbol}, without a wallet`}</button>
        </div>
        <p className="tried" role="status">
          {mine === undefined ? null
            : mine === null ? 'The node is running it with Montra’s launchpad and the real pools, for nobody. Nothing is sent.'
            : typeof mine === 'string' ? `It could not be run. ${mine}`
            : <>
              A rehearsal on Elysium as it is at block {whole(mine.block)}{mine.resumed && <>, as if Montra had opened {it.symbol} for launches again</>}. Nothing
              was sent{mine.resumed && <>, and {it.symbol} is still paused</>}. Somebody launched a token priced in {it.symbol} on Montra’s launchpad. A stranger paid 1 HYPE and got {num(toNumber(mine.bought), 6)} of it, in one swap through two pools, and the first of them is empty.
              {mine.back !== null && <> Sold straight back, they fetched <em>{num(toNumber(mine.back))} HYPE</em>.</>}
            </>}
        </p>
      </div>
    </li>
  )
}
