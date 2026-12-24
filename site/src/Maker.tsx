import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { amount, field, num, parse, toNumber } from './format'
import { familyOf, strata, type Family, type Layer } from './geology'
import { useSettled } from './hooks'
import { Section, type Water } from './Section'
import { Swatch } from './Swatch'
import { why, type Purse } from './state'
import type { Address, Artesian, Composite, Draft, Ingredient, TxStage } from './lib/types'

interface Part {
  token: Address
  /** Whole percent of the HYPE spent. */
  pct: number
}

type Preview = Awaited<ReturnType<Artesian['previewDraft']>>

const START: [string, number][] = [['WHYPE', 45], ['wNVDAx', 30], ['EQMU', 25]]
const GROUPS: [string, Family[]][] = [
  ['HYPE and dollars', ['HYPE', 'dollars']],
  ['Stocks', ['stock']],
  ['Montra, Kinetiq', ['MONTRA', 'KNTQ']],
  ['Launches', ['launch']],
  ['Composites', ['composite']],
]

/**
 * Sets one share, and lets the others make room for it, in proportion: the ones nobody has set yet, or, when there are none
 * of those, the one that was set longest ago. `set` has the tokens somebody has set, the oldest first.
 */
function weigh(parts: Part[], i: number, pct: number, set: Address[]): Part[] {
  if (parts.length < 2) return parts.map((p) => ({ ...p, pct: 100 }))
  const mine = Math.min(100 - (parts.length - 1), Math.max(1, Math.round(pct)))
  const others = parts.filter((_, j) => j !== i)
  let held = set.filter((t) => others.some((p) => p.token === t))
  const stays = (p: Part) => held.includes(p.token)
  const room = () => 100 - mine - others.filter(stays).reduce((a, p) => a + p.pct, 0)
  while (held.length === others.length || room() < others.length - held.length) held = held.slice(1)
  const loose = others.reduce((a, p) => a + (stays(p) ? 0 : p.pct), 0)
  return level(
    parts.map((p, j) => (j === i ? { ...p, pct: mine } : stays(p) ? p : { ...p, pct: (p.pct / loose) * room() })),
    (p) => p.token === parts[i]!.token || stays(p),
  )
}

/** Rounds to whole percents that come to a hundred, with none at zero. */
function level(parts: Part[], fixed: (p: Part) => boolean = () => false): Part[] {
  const out = parts.map((p) => ({ ...p, pct: Math.max(1, Math.floor(p.pct)) }))
  let over = out.reduce((a, p) => a + p.pct, 0) - 100
  const order = parts.map((p, j) => ({ j, f: p.pct - Math.floor(p.pct) })).filter((x) => !fixed(parts[x.j]!)).sort((a, b) => b.f - a.f)
  for (let k = 0; over !== 0 && k < 400; k++) {
    const { j } = order[k % order.length]!
    if (over < 0) { out[j]!.pct++; over++ }
    else if (out[j]!.pct > 1) { out[j]!.pct--; over-- }
  }
  return out
}

export function Maker({ api, live, list, purse, connected, rightChain, onConnect, onMade }: {
  api: Artesian
  live: boolean
  list: Composite[] | null
  purse: Purse | null
  connected: boolean
  rightChain: boolean
  onConnect(): void
  onMade(): void
}) {
  const id = useId()
  const [tray, setTray] = useState<Ingredient[] | null>(null)
  const [parts, setParts] = useState<Part[]>([])
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [text, setText] = useState('1')
  const [preview, setPreview] = useState<{ of: string; it: Preview } | null>(null)
  const [tx, setTx] = useState<TxStage>({ stage: 'idle' })
  const [made, setMade] = useState<Address | null>(null)
  const [every, setEvery] = useState(false)
  /** The tokens whose share somebody has set, the oldest first. */
  const [set, setSet] = useState<Address[]>([])
  /** What is in a percent field while somebody types there. It can be empty for a moment. */
  const [typing, setTyping] = useState<{ of: string; text: string } | null>(null)

  const begun = useRef(false)
  useEffect(() => {
    let live = true
    api.ingredients().then((all) => {
      if (!live) return
      setTray(all)
      if (begun.current || !all.length) return
      begun.current = true
      setParts(START.flatMap(([s, pct]) => { const t = all.find((x) => x.symbol === s); return t ? [{ token: t.token, pct }] : [] }))
    }, () => live && setTray((t) => t ?? []))
    return () => { live = false }
  }, [api, list])

  const hype = parse(text) ?? 0n
  const draft = useMemo<Draft>(
    () => ({ name: name.trim(), symbol: symbol.trim(), parts: parts.map((p) => ({ token: p.token, weight: p.pct / 100 })), hype }),
    [name, symbol, parts, hype],
  )
  const key = JSON.stringify([draft.parts, text])
  const settled = useSettled(key, 350)
  useEffect(() => {
    if (!live || !parts.length || settled !== key) return
    let here = true
    // A name is asked for only at the end, so it must not stop the preview.
    api.previewDraft({ ...draft, name: draft.name || 'Draft', symbol: draft.symbol || 'DRAFT' }).then(
      (it) => here && setPreview({ of: key, it }),
      (e) => here && setPreview({ of: key, it: { ok: false, why: why(e) } }),
    )
    return () => { here = false }
  }, [api, live, settled, key])

  const it = preview?.it ?? null
  const fresh = preview?.of === key
  const layers = useMemo<Layer[] | null>(() => {
    if (!tray || !parts.length) return null
    return strata(parts.flatMap((p) => {
      const t = tray.find((x) => x.token === p.token)
      const units = it?.ok ? it.units.find((u) => u.token.toLowerCase() === p.token.toLowerCase()) : undefined
      return t ? [{ ...t, perShare: units?.amount ?? 0n, weight: p.pct / 100 }] : []
    }), list ?? [])
  }, [tray, parts, it, list])
  const water = useMemo<Water | null>(() => (it?.ok ? { side: 'buy', costs: parts.map((p) => (toNumber(it.hype) * p.pct) / 100) } : null), [it, parts])

  const give = (i: number, pct: number) => {
    const { token } = parts[i]!
    setParts((p) => weigh(p, i, pct, set))
    setSet((all) => [...all.filter((t) => t !== token), token])
  }
  const toggle = (t: Ingredient) => {
    setTx({ stage: 'idle' })
    setSet([])
    setParts((p) => {
      const at = p.findIndex((x) => x.token === t.token)
      if (at >= 0) return p.length === 1 ? [] : level(scale(p.filter((_, i) => i !== at)))
      if (p.length >= 16) return p
      const mine = 100 / (p.length + 1)
      return level([...p.map((x) => ({ ...x, pct: x.pct * (1 - mine / 100) })), { token: t.token, pct: mine }])
    })
  }
  const working = tx.stage === 'signing' || tx.stage === 'pending'
  const short = purse !== null && hype > purse.hype
  const label = symbol.trim() || 'it'
  let does = `Make ${label} and open its pool`
  let ready = false
  if (tx.stage === 'signing') does = tx.what.startsWith('Checking') ? 'Checking the chain' : 'Confirm in your wallet'
  else if (tx.stage === 'pending') does = 'Sent. Waiting for the block'
  else if (!live) does = 'Not open yet'
  else if (!parts.length) does = 'Pick at least one token'
  else if (hype === 0n) does = 'Enter an amount of HYPE'
  else if (!name.trim() || !symbol.trim()) does = 'Give it a name and a symbol'
  else if (it && !it.ok && fresh) does = 'It cannot be made like this'
  else if (!it || !fresh) does = 'Reading the pools'
  else if (!connected) [does, ready] = ['Connect a wallet to make it', true]
  else if (short) does = `You have ${amount(purse.hype)} HYPE`
  else [does, ready] = [rightChain ? does : `Switch to Elysium and make ${label}`, true]

  const go = () => {
    if (!connected) return onConnect()
    setMade(null)
    const after = (a: Address | null) => {
      if (!a) return
      setMade(a)
      // A second press would make a second one, at the full price.
      setName('')
      setSymbol('')
      onMade()
    }
    api.make({ draft, onStage: setTx }).then(after, (e) => setTx({ stage: 'failed', why: why(e) }))
  }

  const named = useMemo(() => (tray ? new Map(strata(tray.map((t) => ({ ...t, perShare: 0n, weight: null })), []).map((l) => [l.key, l])) : null), [tray])

  return (
    <section className="maker" id="sink" aria-labelledby="sink-h">
      <div className="top">
        <h2 id="sink-h">Make a basket of your own</h2>
        <p>This sinks a new well. Montra’s own page asks you to hold every token before you can make a composite. Here you need only HYPE. One transaction buys the tokens, makes the composite and opens its pool. A composite can hold other composites.</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !working) go() }}>
        <fieldset className="tray" disabled={working}>
          <legend>Pick up to sixteen tokens</legend>
          {!tray?.length ? <p className="tray-wait">{tray ? 'The list of tokens did not come. Reload the page to try again.' : 'Reading which tokens can go in.'}</p> : GROUPS.map(([title, families]) => {
            const all = tray.filter((t) => families.includes(familyOf(t)))
            const few = families[0] === 'composite' && !every ? all.filter((t, i) => i < 6 || parts.some((p) => p.token === t.token)) : all
            const wellOf = (t: Ingredient) => (t.isComposite ? list?.find((c) => c.address === t.token)?.index : undefined)
            return all.length > 0 && (
              <div key={title} role="group" aria-label={title}>
                <span className="group">{title}</span>
                <span className="picks">{few.map((t) => (
                  <label key={t.token} title={t.isComposite ? `${t.name}, well ${wellOf(t)}` : (t.name ?? t.symbol)} style={{ '--tint': named?.get(t.token)?.tint } as CSSProperties}>
                    <input type="checkbox" checked={parts.some((p) => p.token === t.token)} onChange={() => toggle(t)} />
                    <span>{t.symbol}{t.isComposite && all.some((o) => o !== t && o.symbol === t.symbol) && <small> {wellOf(t)}</small>}</span>
                  </label>
                ))}
                  {few.length < all.length && <button type="button" className="even" onClick={() => setEvery(true)}>and {all.length - few.length} more</button>}
                </span>
              </div>
            )
          })}
        </fieldset>

        <fieldset className="parts" disabled={working}>
          <legend>Set how the HYPE is split</legend>
          {layers?.map((l, i) => (
            <div key={l.key} className="partrow">
              <Swatch layer={l} w={44} h={26} />
              <label htmlFor={`${id}${l.key}`}>{l.symbol}</label>
              <input type="range" min="1" max="99" value={parts[i]?.pct ?? 1} aria-label={`Share of ${l.symbol}`} disabled={parts.length < 2} onChange={(e) => give(i, Number(e.target.value))} />
              <span className="pct">
                <input
                  id={`${id}${l.key}`} inputMode="numeric" disabled={parts.length < 2}
                  value={typing?.of === l.key && (!typing.text || Number(typing.text) === parts[i]?.pct) ? typing.text : (parts[i]?.pct ?? '')}
                  onClick={(e) => e.currentTarget.select()}
                  onBlur={() => setTyping(null)}
                  onChange={(e) => {
                    const text = e.target.value.replace(/[.,].*/, '').replace(/\D/g, '').slice(0, 2)
                    setTyping({ of: l.key, text })
                    if (Number(text)) give(i, Number(text))
                  }}
                />%
              </span>
              <button type="button" aria-label={`Take out ${l.symbol}`} onClick={() => { const t = tray?.find((x) => x.token === l.key); if (t) toggle(t) }}>×</button>
            </div>
          ))}
          {parts.length > 2 && <button type="button" className="even" onClick={() => { setSet([]); setParts((p) => level(p.map((x) => ({ ...x, pct: 100 / p.length })))) }}>Make them equal</button>}
        </fieldset>

        <div className="last">
          <label>Name <input value={name} maxLength={32} placeholder="Hype and chips" autoComplete="off" disabled={working} onChange={(e) => setName(e.target.value)} /></label>
          <label>Symbol <input value={symbol} maxLength={11} placeholder="CHIPS" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={working} onChange={(e) => setSymbol(e.target.value.replace(/\s/g, ''))} /></label>
          <label className="spend">You pay <span><input value={text} inputMode="decimal" autoComplete="off" disabled={working} onChange={(e) => { const v = field(e.target.value); if (v !== null) setText(v) }} /> HYPE</span></label>
        </div>
        <button className="go" type="submit" disabled={!ready && !working} aria-disabled={working || undefined}>{does}</button>
        <p className="said" role="status">
          {tx.stage === 'signing' ? `${tx.what}. Nothing moves until you sign.`
            : tx.stage === 'pending' ? <>On its way. <a href={`${api.explorer}/tx/${tx.hash}`} target="_blank" rel="noreferrer">See the transaction</a>.</>
            : tx.stage === 'done' ? <>Done. {made ? <a href={`#/w/${made}`} onClick={() => scrollTo({ top: 0 })}>Go to your well</a> : 'It exists now'}. <a href={`${api.explorer}/tx/${tx.hash}`} target="_blank" rel="noreferrer">See the transaction</a>.</>
            : tx.stage === 'failed' ? `It did not go through. ${tx.why}`
            : !live ? 'The contracts are not on Elysium yet, so nothing can be made here. The drawing shows how the recipe would lie.'
            : it && !it.ok && fresh ? it.why
            : it?.ok ? `It costs ${num(toNumber(it.hype))} HYPE and gas. You get the first share, less the thousandth that Montra’s factory locks away. The recipe can never be changed.`
            : 'The recipe can never be changed once it is made.'}
        </p>
      </form>
      <div className="trial">
        <Section layers={layers} seed="draft" symbol={symbol.trim()} water={water} stale={live && !fresh} liquidity={0n} block={null} small />
      </div>
    </section>
  )
}

function scale(parts: Part[]): Part[] {
  const sum = parts.reduce((a, p) => a + p.pct, 0) || 1
  return parts.map((p) => ({ ...p, pct: (p.pct / sum) * 100 }))
}
