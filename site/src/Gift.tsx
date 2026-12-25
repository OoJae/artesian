import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Feed } from './App'
import { Layers } from './Explanation'
import { amount, atMost, share, toNumber, usd } from './format'
import { layersOf } from './geology'
import { useMedia } from './hooks'
import { jump } from './links'
import { Patterns } from './Patterns'
import { Foot } from './Risks'
import { AT_REST, Section, type Run, type Water } from './Section'
import { inDollars, underWay, useProof, useWallet, why } from './state'
import { fit } from './TradePanel'
import type { Address, Artesian, Composite, Gift, Hex, Quote, TxStage } from './lib/types'

const ONE = 10n ** 18n
/** Less HYPE than this is what was left over from paying for gas. */
const DUST = ONE / 2000n

interface Inside {
  account: Address | null
  shares: bigint
  hype: bigint
  /** Something was sent from it already. */
  opened: boolean
}

/** What a gift of 0.1 HYPE would hold, for whoever wants to see how it looks. Nothing in it is real. */
const TRY = '#try'

/**
 * The page behind the link of a gift. The key is in the address, so nobody needs a wallet here: what is in the gift can be sold for
 * HYPE, and moved to an address, by whoever has the link. So the address of this page must stay as it is.
 */
export function GiftPage({ api, feed, at }: { api: Artesian; feed: Feed; at: { composite: Address; key: Hex | null; note: string } }) {
  const { key } = at
  const example = key === null && location.hash === TRY
  const list = useSyncExternalStore(feed.subscribe, feed.current)
  const well = list?.find((c) => c.address === at.composite) ?? null
  const wallet = useWallet(api)
  const [turn, setTurn] = useState(0)
  const [inside, setInside] = useState<Inside | null>(null)
  const [quote, setQuote] = useState<Quote | null>(null)
  /** Why it cannot be sold, when there is no quote. */
  const [unsold, setUnsold] = useState<string | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [tx, setTx] = useState<TxStage>({ stage: 'idle' })
  const [act, setAct] = useState<'cash' | 'pass'>('cash')
  const [run, setRun] = useState<Run>(AT_REST)
  const [to, setTo] = useState('')
  const [asking, setAsking] = useState(false)
  const [late, setLate] = useState(false)
  const proof = useProof(api, well, turn)
  const id = useId()
  const now = useRef(well)
  now.current = well
  const trades = !!well?.tradable.ok

  // What is in it. A gift that was sent a moment ago may not be there yet, so an empty one is looked at again for a while.
  useEffect(() => {
    if (!key) return
    let here = true
    let timer = 0
    let looks = 0
    const look = () => api.lookInside(at.composite, key).then(
      (it) => {
        if (!here) return
        setInside(it)
        setTrouble(null)
        if (it.shares === 0n && it.hype < DUST && ++looks < 24) timer = window.setTimeout(look, 5000)
        if (looks > 2) setLate(true)
      },
      (e) => {
        if (!here) return
        setTrouble(why(e))
        timer = window.setTimeout(look, 6000)
      },
    )
    void look()
    return () => { here = false; clearTimeout(timer) }
  }, [api, at.composite, key, turn])

  useEffect(() => {
    if (!example || !trades) return
    let here = true
    let timer = 0
    const look = () => Promise.all([api.rehearse(now.current!, ONE / 10n), api.giftGas(now.current!)]).then(
      ([it, gas]) => here && (setInside({ account: null, shares: it.shares, hype: gas, opened: false }), setTrouble(null)),
      (e) => { if (here) { setTrouble(why(e)); timer = window.setTimeout(look, 6000) } },
    )
    void look()
    return () => { here = false; clearTimeout(timer) }
  }, [api, example, trades])

  // What it would fetch, asked again now and then while it is being looked at.
  const shares = inside?.shares ?? 0n
  useEffect(() => {
    if (!trades || shares === 0n) return setQuote(null)
    let here = true
    const ask = () => void api.quoteSell(now.current!, shares).then(
      (q) => { if (here) { setQuote(q); setUnsold(null) } },
      (e) => { if (here) { setUnsold(why(e)); if (!/did not answer/.test(why(e))) setQuote(null) } },
    )
    ask()
    const timer = setInterval(() => { if (!document.hidden) ask() }, 15_000)
    return () => { here = false; clearInterval(timer) }
  }, [api, trades, shares, turn])

  useEffect(() => { document.title = example ? 'How a gift looks. Artesian' : 'Somebody sent you a gift' }, [example])

  const layers = useMemo(() => (well && list ? layersOf(well, list) : null), [well, list])
  const water = useMemo<Water | null>(
    () => (quote && quote.via !== 'own pool' && quote.legs.length === well?.legs.length ? { side: 'sell', costs: quote.legs.map((l) => toNumber(l.hype)) } : null),
    [quote, well],
  )
  const wide = useMedia('(min-width: 981px)')

  const symbol = well?.symbol ?? ''
  const hype = inside?.hype ?? 0n
  const holds = shares > 0n
  const cashed = !holds && hype >= DUST
  const empty = !!inside && !holds && !cashed
  const working = underWay(tx)
  const broken = key === null && !example
  const passed = tx.stage === 'done' && act === 'pass'
  const each = well?.valueHype ?? null
  const worth = each === null ? null : toNumber(shares) * each
  const dollars = (h: number | null) => (h === null || !well ? null : inDollars(h, well))

  /** Each time it is over, well or not, what is in it is read again: gas is gone in any case. */
  const follow = (s: TxStage) => {
    setTx(s)
    if (s.stage === 'done' || s.stage === 'failed') setTurn((n) => n + 1)
  }
  const cash = () => {
    if (!well || !quote) return
    const gave = `${amount(shares, 18, 5)} ${symbol}`
    setAct('cash')
    setAsking(false)
    setRun({ phase: 'pending', side: 'sell', gave, got: '' })
    const ended = (got: string) => setRun({ phase: 'done', side: 'sell', gave, got })
    if (example) {
      const got = quote.hype
      setTimeout(() => {
        ended(`${amount(got, 18, 5)} HYPE`)
        setInside((i) => i && { ...i, shares: 0n, hype: i.hype + got })
        setTx({ stage: 'done', hash: '0x', got: `${amount(got, 18, 5)} HYPE`, kept: null })
      }, 900)
      return
    }
    const onStage = (s: TxStage) => {
      if (s.stage === 'done' && s.kept) return
      follow(s)
      if (s.stage === 'done') ended(s.got)
      else if (s.stage === 'failed') setRun(AT_REST)
    }
    api.cashGift({ composite: well, key: key!, shown: quote.hype, onStage }).catch((e) => onStage({ stage: 'failed', why: why(e) }))
  }
  const pass = () => {
    if (!well) return
    if (example) return setTx({ stage: 'failed', why: 'This one is only to look at.' })
    setAct('pass')
    api.passOn({ composite: well, key: key!, to, onStage: follow }).catch((e) => follow({ stage: 'failed', why: why(e) }))
  }
  const useMine = (wallet: string) => api.wallet.connect(wallet).then(() => api.wallet.account && setTo(api.wallet.account), (e) => setTx({ stage: 'failed', why: why(e) }))
  const looksRight = /^\s*0x[0-9a-f]{40}\s*$/i.test(to)
  const choosing = (asking || cashed) && !passed

  const busy = tx.stage === 'signing' ? 'Getting it ready' : tx.stage === 'pending' ? 'Waiting for the block' : null
  const all = holds ? `${atMost(shares)} ${symbol}` : `${atMost(hype)} HYPE`
  const see = (hash: Hex) => <a href={`${api.explorer}/tx/${hash}`} target="_blank" rel="noreferrer">See the transaction</a>

  return (
    <>
      <Patterns />
      <header className="title">
        <a className="name" href="/" target="_blank" rel="noreferrer">Artesian</a>
        <ul><li>Uniswap v4 on Elysium</li><li>{example ? 'An example' : 'A gift'}</li></ul>
        <nav className="always" aria-label="On this page"><a href="#inside" onClick={jump('inside')}>What is this?</a></nav>
      </header>
      <main>
        <section className="hero opened" aria-label={example ? 'An example of a gift' : 'Your gift'}>
          <Section
            layers={layers} seed={at.composite} symbol={symbol} water={water} run={run} liquidity={proof?.liquidity ?? null} block={proof?.block ?? null}
            inset={wide ? 404 : 0}
            head={
              <>
                {example ? <h1>This is how <em>a gift looks.</em></h1> : <h1>Somebody sent you <em>a gift.</em></h1>}
                <p>
                  {(at.note || example) && <span className="line">“{at.note || 'Happy new year. It is a little of many things.'}”</span>}
                  {example && 'Whoever gets a link like this sees their own gift here. This one is an example, and nothing is in it. '}
                  {well ? <>It is a basket: one token, {symbol}, that holds {well.legs.length === 1 ? 'another' : `${well.legs.length} others`}. {example ? 'Nobody needs a wallet to open one.' : 'You need no wallet to open it.'}</> : 'Opening it.'}
                </p>
              </>
            }
          />
          <form className="panel gift" aria-label={example ? 'An example of a gift' : 'Your gift'} onSubmit={(e) => { e.preventDefault(); if (working) return; if (choosing) { if (looksRight) pass() } else if (holds && quote) cash() }}>
            <div className="panel-well">
              <span className="small">{example ? 'An example. Nobody sent it, and nothing is in it' : 'In it'}{well?.house && ', a basket not made by Montra'}</span>
              <div className="which"><b>{symbol || ' '}</b> <i>{well && well.name !== well.symbol ? well.name : ''}</i></div>
            </div>
            <div className="pay">
              <span>{passed ? 'It had' : example ? 'They would have' : 'You have'}</span>
              <div className="amount">
                <output style={{ fontSize: fit(holds ? amount(shares, 18, 5) : amount(hype, 18, 5), holds ? symbol : 'HYPE') }}>{!inside ? '…' : holds ? amount(shares, 18, 5) : amount(hype, 18, 5)}</output>
                <span>{holds || !inside ? symbol : 'HYPE'}</span>
              </div>
            </div>
            <dl>
              {holds && <div><dt>What it holds is worth</dt><dd>{worth === null ? 'not known' : <>{amount(BigInt(Math.round(worth * 1e18)))} HYPE <small>{usd(dollars(worth))}</small></>}</dd></div>}
              {holds && <div className="get"><dt>Turned into HYPE now</dt><dd>{quote ? amount(quote.hype, 18, 4) : <span className="none">…</span>} <span>HYPE</span></dd></div>}
              {holds && <div><dt>Beside it, for gas</dt><dd>{amount(hype, 18, 2)} HYPE</dd></div>}
              {cashed && <div><dt>In dollars, about</dt><dd>{usd(dollars(toNumber(hype)))}</dd></div>}
            </dl>
            {choosing && (
              <div className="where">
                <label htmlFor={`${id}to`}>Send {holds ? 'the basket' : 'the HYPE'} to</label>
                <input id={`${id}to`} value={to} placeholder="0x…" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={60} readOnly={working} onChange={(e) => { setTo(e.target.value); setTx((t) => (t.stage === 'failed' ? { stage: 'idle' } : t)) }} />
                <p>
                  {wallet.options.map((w) => <button key={w.id} type="button" disabled={working} onClick={() => useMine(w.id)}>Use my {w.name}</button>)}
                  {' '}An address on Elysium, from a wallet of your own. Not one that an exchange gave you: it may never see coins on Elysium.
                </p>
              </div>
            )}
            {!empty && !broken && !passed && (
              choosing
                ? <button className="go" type="submit" disabled={!looksRight && !working} aria-disabled={working || undefined}>{busy ?? (looksRight ? `Send ${all}` : 'Paste an address')}</button>
                : <button className="go" type="submit" disabled={(!holds || !quote) && !working} aria-disabled={working || undefined}>{busy ?? (!inside ? 'Opening it' : quote ? `Turn it into ${amount(quote.hype)} HYPE` : trades && !unsold ? 'Reading the pools' : 'It cannot be sold now')}</button>
            )}
            {holds && !working && <button className="try" type="button" onClick={() => { setAsking(!asking); setTx({ stage: 'idle' }) }}>{asking ? 'Back' : 'Keep the basket, and send it to a wallet'}</button>}
            <div className="said" role="status">
              {broken ? <p>This link is not whole, so it opens nothing. Ask whoever sent it to copy all of it again.</p>
                : tx.stage === 'failed' ? <p>{!tx.unsure && !example && 'It did not go through. '}{tx.why}{tx.hash && <> {see(tx.hash)}.</>}</p>
                : tx.stage === 'signing' ? <p>{tx.what}. You have to do nothing.</p>
                : tx.stage === 'pending' ? <p>On its way. {see(tx.hash)}.</p>
                : passed ? <p>Done. <em>{tx.got}</em> went to <span className="whole">{to.trim()}</span>. {see(tx.hash)}.</p>
                : tx.stage === 'done' ? (
                  <p>
                    Done. The basket was taken apart, and what was inside was sold for <em>{tx.got}</em>. {example ? 'In a real gift that would be theirs, with what is left of the HYPE for gas.' : <>With what is left of the HYPE for gas, there is {amount(hype)} HYPE behind this link now. {see(tx.hash)}. Send it to a wallet, or leave it here.</>}
                  </p>
                )
                : trouble && !inside ? <p>{trouble}</p>
                : empty ? <p>{inside.opened ? 'This gift has been opened, and nothing is left in it.' : late ? 'Nothing has come here. Ask whoever sent it whether it went through.' : 'Nothing is in it yet. If it was sent a moment ago, it will be here in a few seconds.'}</p>
                : !inside ? <p>Looking inside.</p>
                : holds && unsold && !quote ? <p>It cannot be turned into HYPE right now. {unsold} You can still send the basket to a wallet.</p>
                : example ? <p>Try it: nothing is sent. Whoever gets a real one can also leave it where it is. The link is the only key to it.</p>
                : <p>You can also leave it here. This link is the only key to it, so keep the link, and do not show it to anybody: whoever has it can take what is inside.</p>}
            </div>
          </form>
        </section>
        <section className="explanation inside" id="inside" aria-labelledby="inside-h">
          <div className="about">
            <h2 id="inside-h">What is inside</h2>
            <p>
              {symbol || 'This'} is one token that holds these, in amounts that nobody can lower. When you turn it into HYPE, each of them is sold where it trades. So it can be sold for as long as they can
              {quote && worth !== null && worth > 0 ? <>, now for about {share(Math.min(1, toNumber(quote.hype) / worth))} of what it holds</> : null}.
            </p>
            <h3>Do I need a wallet?</h3>
            <p>Not to open it, and not to turn it into HYPE. You need one to take it anywhere else. Until then it stays behind the link.</p>
            <h3>What is HYPE?</h3>
            <p>The coin of Hyperliquid. Elysium, the chain this basket is on, runs on it.</p>
            <h3>Who can take it?</h3>
            <p>Whoever has the link, and that includes whoever sent it. The words beside the gift are theirs, not ours. If they ask you to pay for something, do not.</p>
          </div>
          <Layers well={well} layers={layers} kept={null} explorer={api.explorer} away />
        </section>
      </main>
      <Foot api={api} />
    </>
  )
}

/** What the giver gets: the link, to copy or to hand to another app. */
export function GiftLink({ link }: { link: string }) {
  const [done, set] = useState(false)
  const copy = () => navigator.clipboard.writeText(link).then(() => { set(true); setTimeout(() => set(false), 1800) }, () => {})
  const shares = typeof navigator.share === 'function'
  return (
    <div className="gift-link">
      <input readOnly value={link} aria-label="The link to the gift" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={copy}>{done ? 'Copied' : 'Copy'}</button>
      {shares && <button type="button" onClick={() => void navigator.share({ url: link }).catch(() => {})}>Send</button>}
    </div>
  )
}

/** Every gift given from this browser, each a link to it. From there the giver can take back what nobody has opened. */
export function Given({ api, list, turn }: { api: Artesian; list: Composite[] | null; turn: number }) {
  const gifts = useMemo(() => api.givenGifts(), [api, turn])
  const [left, set] = useState<Record<string, { shares: bigint; hype: bigint; opened: boolean }>>({})
  useEffect(() => {
    let here = true
    // One after another, so that a node is not asked about all of them at once.
    void (async () => {
      for (const g of gifts) {
        if (!here) return
        const it = await api.lookInside(g.composite, g.key).catch(() => null)
        if (here && it) set((s) => ({ ...s, [g.key]: it }))
      }
    })()
    return () => { here = false }
  }, [api, gifts])
  if (!gifts.length) return null
  const waits = (g: Gift) => (left[g.key]?.shares ?? 0n) > 0n
  const became = (g: Gift) => {
    const it = left[g.key]
    return !it ? null : waits(g) ? 'not opened' : it.hype >= DUST ? 'sold, and the HYPE is still there' : it.opened ? 'opened' : 'nothing has come'
  }
  const name = (g: Gift) => list?.find((c) => c.address === g.composite)?.symbol ?? 'A basket'
  // What nobody has opened comes first, because it can still be taken back.
  const all = [...gifts.filter(waits), ...gifts.filter((g) => !waits(g))]
  return (
    <>
      <p>Given from this browser:</p>
      <ul>
        {all.map((g) => (
          <li key={g.key}><a href={api.giftLink(g)} target="_blank" rel="noreferrer">{name(g)}{g.note && ` “${g.note.length > 24 ? `${g.note.slice(0, 22)}…` : g.note}”`}</a>{became(g) && `, ${became(g)}`}</li>
        ))}
      </ul>
    </>
  )
}

/** Giving, from the panel: whether it is for somebody else, and what goes on the card. */
export interface Giving {
  on: boolean
  note: string
  /** The link to the one that was just given. */
  link: string | null
  gas: bigint | null
}

export function useGiving(api: Artesian, well: Composite | null) {
  const [it, set] = useState<Omit<Giving, 'gas'>>({ on: false, note: '', link: null })
  const [gas, setGas] = useState<bigint | null>(null)
  const address = well?.address
  const now = useRef(well)
  now.current = well
  useEffect(() => {
    if (!it.on || !address) return
    let here = true
    let timer = 0
    const ask = () => api.giftGas(now.current!).then((g) => here && setGas(g), () => { if (here) timer = window.setTimeout(ask, 5_000) })
    void ask()
    return () => { here = false; clearTimeout(timer) }
  }, [api, address, it.on])
  const change = useCallback((c: Partial<Omit<Giving, 'gas'>>) => set((s) => ({ ...s, ...c })), [])
  return [{ ...it, gas } satisfies Giving, change] as const
}
