import { useId, type ReactNode } from 'react'
import { amount, field, num, percent, plain, toNumber, usd } from './format'
import type { Composite, Kept, Listing, TxStage } from './lib/types'
import { jump, montraPage } from './links'
import { inDollars, worthIn, type Purse, type Quoted, type Side } from './state'

export interface PanelProps {
  /** Whether the contracts are there to trade with. */
  live: boolean
  wells: Composite[] | null
  well: Composite | null
  onWell(a: Composite): void
  side: Side
  onSide(s: Side): void
  text: string
  onText(s: string): void
  slack: number
  onSlack(bps: number): void
  quoted: Quoted
  typed: bigint | null
  purse: Purse | null
  connected: boolean
  rightChain: boolean
  /** What `tx` is about. */
  task: 'trade' | 'list'
  tx: TxStage
  /** For a well that cannot trade: whether the pools it is missing can be listed. */
  listing: Listing | null
  explorer: string
  onConnect(): void
  onTrade(): void
  onList(): void
}

const SLACKS = [50, 100, 300]

/** Further than this from what the shares hold, the price is thin pools and not trading costs, and the panel says so. */
const STEEP = 0.05

export function least(v: bigint, bps: number): bigint {
  return (v * BigInt(10_000 - bps)) / 10_000n
}

/** Everything somebody holds is a number with eighteen decimals. It is set smaller, so that all of it can be read. */
const fit = (text: string, unit: string) => Math.round(Math.min(44, Math.max(17, (316 - 13 * Math.min(unit.length, 10)) / (0.61 * Math.max(1, text.length)))))

export function PanelView(p: PanelProps) {
  const { well, side, quoted, tx, purse } = p
  const id = useId()
  const buy = side === 'buy'
  const symbol = well?.symbol ?? ''
  const pay = buy ? 'HYPE' : symbol
  const get = buy ? symbol : 'HYPE'
  const q = quoted.quote
  const out = q ? (buy ? q.shares : q.hype) : null
  const have = purse && well ? (buy ? purse.hype : (purse.shares[well.address] ?? 0n)) : null
  const short = have !== null && p.typed !== null && p.typed > have
  const working = tx.stage === 'signing' || tx.stage === 'pending'
  const stuck = !!well && !well.tradable.ok
  const shut = !p.live || stuck
  const unlisted = p.live && stuck && p.listing?.ok ? p.listing.tokens.map((t) => t.symbol).join(' and ') : null

  const presets: [string, string][] = buy
    ? [['0.1', '0.1'], ['1', '1'], ['5', '5']]
    : have !== null && have > 0n
      ? [['a quarter', plain(have / 4n, 18, 18)], ['half', plain(have / 2n, 18, 18)], ['all', plain(have, 18, 18)]]
      : []

  const over = q?.spread ?? null
  const worse = over === null ? null : over >= 0
  const steep = over !== null && over > STEEP

  let does: ReactNode
  let ready = false
  if (!well) does = 'Surveying the wells'
  else if (!p.live) does = 'Not open yet'
  else if (tx.stage === 'signing') does = tx.what.startsWith('Checking') ? 'Checking the chain' : 'Confirm in your wallet'
  else if (tx.stage === 'pending') does = 'Sent. Waiting for the block'
  else if (unlisted) [does, ready] = [`${!p.connected ? 'Connect a wallet to list' : p.rightChain ? 'List' : 'Switch to Elysium and list'} the pool of ${unlisted}`, true]
  else if (stuck) does = `${symbol} cannot trade now`
  else if (p.typed === null || p.typed === 0n) does = `Enter ${buy ? 'an amount of HYPE' : 'a number of shares'}`
  else if (quoted.problem) does = /thin/.test(quoted.problem) ? 'Too much for these pools' : /than that/.test(quoted.problem) ? 'Too much' : 'No price right now'
  else if (!q || out === null) does = 'Reading the pools'
  else if (!p.connected) [does, ready] = [buy ? `Connect a wallet to buy` : 'Connect a wallet to sell', true]
  else if (short) does = tx.stage === 'done' && have === 0n ? 'All sold' : `You have ${amount(have!)} ${pay}`
  else {
    const deed = `${buy ? `uy ${amount(out)} ${symbol}` : `ell ${amount(p.typed)} ${symbol}`}${steep ? `, ${percent(over)} ${buy ? 'above' : 'below'}` : ''}`
    ready = !quoted.busy
    does = p.rightChain ? (buy ? 'B' : 'S') + deed : `Switch to Elysium and ${buy ? 'b' : 's'}${deed}`
  }

  const press = () => {
    if (!p.connected) p.onConnect()
    else if (unlisted) p.onList()
    else p.onTrade()
  }

  const each = worthIn(q) ?? well?.valueHype ?? null
  const each$ = each === null ? null : inDollars(each, well!)
  const typed = p.typed === null ? 0 : toNumber(p.typed)
  const worth = !typed || !each || each$ === null ? null : buy ? (typed * each$) / each : typed * each$

  return (
    <form
      className="panel" aria-label="Trade"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready && !working) press()
      }}
    >
      <div className="panel-well">
        <label htmlFor={`${id}w`}>Well {well ? well.index : ''}</label>
        <div className="pick">
          <span aria-hidden="true"><b>{symbol || ' '}</b> <i>{well && well.name !== well.symbol ? well.name : ''}</i></span>
          <select
            id={`${id}w`} value={well?.address ?? ''} disabled={!p.wells || working}
            onChange={(e) => {
              const c = p.wells?.find((x) => x.address === e.target.value)
              if (c) p.onWell(c)
            }}
          >
            {p.wells?.map((c) => (
              <option key={c.address} value={c.address}>
                {`${c.symbol}, ${c.name} (well ${c.index})${c.tradable.ok ? '' : ', cannot trade'}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="sides" disabled={working || shut}>
        <legend className="hide">Buy or sell</legend>
        {(['buy', 'sell'] as const).map((s) => (
          <label key={s}>
            <input type="radio" name={`${id}s`} checked={side === s} onChange={() => p.onSide(s)} />
            <span>{s === 'buy' ? 'Buy' : 'Sell'}</span>
          </label>
        ))}
      </fieldset>

      <div className="pay">
        <label htmlFor={`${id}a`}>{buy ? 'You pay' : 'You sell'}</label>
        <div className={`amount${shut ? ' shut' : ''}`}>
          <input
            id={`${id}a`} value={p.text} inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0" maxLength={26}
            disabled={shut} readOnly={working} aria-describedby={`${id}m`} style={{ fontSize: fit(p.text, pay) }}
            onChange={(e) => { const v = field(e.target.value); if (v !== null) p.onText(v) }}
          />
          <span>{pay}</span>
        </div>
        <div className="presets">
          {presets.map(([label, value]) => (
            <button key={label} type="button" disabled={shut || working} aria-pressed={p.text === value} onClick={() => p.onText(value)}>
              {label}
            </button>
          ))}
          {have !== null && p.live ? <span>You have {amount(have)}</span> : worth !== null && <span>about {usd(worth)}</span>}
        </div>
      </div>

      <dl className={quoted.busy ? 'busy' : ''}>
        {p.live && (
          <div className="get">
            <dt>You get</dt>
            <dd>{out === null ? <span className="none">{quoted.busy ? '…' : '0'}</span> : amount(out, 18, 5)} <span>{get}</span></dd>
          </div>
        )}
        <div>
          <dt>One share holds</dt>
          <dd>{each === null ? 'not priced' : <>{num(each)} HYPE <small>{usd(each$)}</small></>}</dd>
        </div>
        {p.live && (
          <div className={steep ? 'steep' : undefined}>
            <dt>You {buy ? 'pay' : 'get'} {(worse ?? true) === buy ? 'over' : 'under'} what they hold</dt>
            <dd>{q === null ? '' : over === null ? 'not known' : percent(over)}</dd>
          </div>
        )}
        {p.live && (
          <div>
            <dt>
              The least you accept
              <span className="slack">
                {SLACKS.map((b) => (
                  <label key={b} title={`Up to ${b / 100}% less than quoted`}>
                    <input type="radio" name={`${id}k`} checked={p.slack === b} disabled={working || shut} onChange={() => p.onSlack(b)} />
                    <span>{b / 100}%</span>
                  </label>
                ))}
              </span>
            </dt>
            <dd>{out === null ? '' : amount(least(out, p.slack), 18, 5)}</dd>
          </div>
        )}
      </dl>

      <button className="go" type="submit" disabled={!ready && !working} aria-disabled={working || undefined}>{does}</button>

      <div className="said" id={`${id}m`} role="status">
        <Said {...p} steep={steep} pay={pay} get={get} />
      </div>
    </form>
  )
}

/** How much more one share holds than before a trade, by value, as a fraction. Null when a token inside has no price. */
function gain(well: Composite, kept: Kept[]): number | null {
  let sum = 0
  for (const [i, k] of kept.entries()) {
    const w = well.legs[i]?.weight
    if (w == null) return null
    if (k.before > 0n) sum += (w * Number(k.after - k.before)) / Number(k.before)
  }
  return sum
}

function Said(p: PanelProps & { steep: boolean; pay: string; get: string }) {
  const { live, tx, task, quoted, typed, explorer, well, side, listing, steep, pay, get } = p
  const link = (hash: string) => <a href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer">See the transaction</a>
  const smaller = quoted.most !== null && (
    <button type="button" onClick={() => p.onText(plain(quoted.most!, 18, 18))}>Try {amount(quoted.most)} {pay}</button>
  )
  if (!well) return <p>Reading the recipes.</p>
  if (!live) return <p>The contracts are not on Elysium yet, so there is nothing to trade with. What you see is what each composite holds today.</p>
  if (tx.stage === 'signing') return <p>{tx.what}. Nothing moves until you sign.</p>
  if (tx.stage === 'pending') return <p>On its way. {link(tx.hash)}.</p>
  if (tx.stage === 'done' && task === 'list') return <p>Done. The pool of <em>{tx.got}</em> is on the list, for everybody. {link(tx.hash)}.</p>
  if (tx.stage === 'done') {
    const more = tx.kept && gain(well, tx.kept)
    return (
      <>
        <p>
          Done. <em>{tx.got}</em> {side === 'sell' ? 'is in your wallet' : tx.via === 'own pool' ? `is yours, out of ${well.symbol}’s own pool` : 'is yours, and the pool is empty again'}. {link(tx.hash)}.
        </p>
        {more !== null && more > 0 && (
          <p>Your trade left something behind: every share of {well.symbol} now holds <em>{num(more * 100, 2)}%</em> more. <a href="#explanation" onClick={jump('explanation')}>Token by token</a>.</p>
        )}
      </>
    )
  }
  if (tx.stage === 'failed') return <p>It did not go through. {tx.why}</p>
  if (!well.tradable.ok) {
    const redeem = <a href={montraPage(well.address)} target="_blank" rel="noreferrer">redeem it in kind on Montra</a>
    if (!listing) return <p>{well.tradable.why} Looking for one that could be listed.</p>
    if (!listing.ok) return <p>{listing.why} You can still {redeem}.</p>
    const [one] = listing.tokens
    return (
      <p>
        {listing.tokens.length === 1 && one ? `${one.symbol} trades against ${one.pricedIn}, in a pool nobody has listed here yet.` : 'They trade in pools nobody has listed here yet.'}
        {' '}Anyone can list it, for the gas. Artesian first tries it with a little HYPE, both ways. Then {well.symbol} can trade, for everybody.
      </p>
    )
  }
  if (quoted.problem) return <p>{quoted.problem} {smaller}</p>
  const q = quoted.quote
  if (q && steep) {
    return (
      <p>
        {toNumber(q.hype) < 0.001 ? 'This little does not divide well between the tokens inside.' : 'The pools below are thin for this much.'} You would {side === 'buy' ? 'pay' : 'get'} {percent(q.spread!)} {side === 'buy' ? 'more' : 'less'} than the shares hold. {smaller}
      </p>
    )
  }
  if (q && side === 'buy' && typed !== null && toNumber(q.hype) < toNumber(typed) * 0.9995) {
    return <p>Only {amount(q.hype)} HYPE of this can be spent exactly. The rest comes straight back.</p>
  }
  if (q?.via === 'own pool') {
    return (
      <p>
        {well.symbol} has a pool of its own, and for this size it is the better price, so the trade goes there.
        {q.other !== null && q.other > 0n && <> Through Artesian you would get {amount(q.other, 18, 5)} {get}.</>}
      </p>
    )
  }
  if (q && q.other !== null && q.other > 0n) return <p>Better than {well.symbol}'s own pool, where you would get {amount(q.other, 18, 5)} {get}.</p>
  if (q && well.isOpen === false) return <p>Nobody has traded {well.symbol} here yet. The first trade opens this pool, for a little more gas.</p>
  return <p>The price includes what this trade does to every pool below.</p>
}
