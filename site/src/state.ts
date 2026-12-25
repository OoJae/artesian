import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { parse, toNumber } from './format'
import { useLate, useSettled } from './hooks'
import { FIRST_WELL } from './links'
import type { Address, Artesian, Composite, Fees, Listing, PoolProof, Price, Quote, Rehearsal, TxStage } from './lib/types'

export type Side = 'buy' | 'sell'

/** A purchase that nobody makes, run on the chain as it is now. `sold` says that the way back has been shown as well. */
export type Trial = { stage: 'idle' } | { stage: 'running' } | { stage: 'done'; it: Rehearsal; sold: boolean } | { stage: 'failed'; why: string }
export const NO_TRIAL: Trial = { stage: 'idle' }

/** What was sent last. It keeps the well it was for, because by the time it is done another one may be on show. */
export interface Sent {
  tx: TxStage
  /** Null when it is about no well, such as a wallet that did not connect. */
  of: Address | null
  symbol: string
  side: Side
  task: 'trade' | 'list'
}
export const NOTHING_SENT: Sent = { tx: { stage: 'idle' }, of: null, symbol: '', side: 'buy', task: 'trade' }
export const underWay = (tx: TxStage): boolean => tx.stage === 'signing' || tx.stage === 'pending'

/** How much less than quoted somebody accepts, in hundredths of a percent. For a purchase, the first one names its shares. */
export const SLACKS = [30, 100, 300] as const
const NARROW = SLACKS[0]
const LARGE = 5n * 10n ** 18n

/** Whether a purchase names its shares, so that what they do not cost comes back. A gift has nobody to give that to. */
export const names = (q: Quote, slack: number, gives: boolean): boolean => q.side === 'buy' && !gives && (q.naming === 'must' || (q.naming === 'may' && slack === NARROW))

/** What somebody accepts who has not said. */
export const usual = (side: Side, q: Quote | null, typed: bigint | null, gives: boolean): number =>
  side === 'sell' || gives || (q ? q.naming === 'no' : (typed ?? 0n) >= LARGE) ? 100 : NARROW

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Whether another composite goes by the same symbol or name. Anybody can take any name, so then it matters who made it. */
export const twins = (c: Composite, list: Composite[]): boolean => list.some((x) => x.address !== c.address && (same(x.symbol, c.symbol) || same(x.name, c.name)))

/** The reason in an error, in a sentence. */
export function why(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  const line = text.split('\n')[0]!.trim()
  return line ? (/[.!?]$/.test(line) ? line : `${line}.`) : 'It failed, and gave no reason.'
}

/**
 * HYPE that one share holds at the moment of a quote. A trade first collects the rewards waiting for the shares, so this
 * can be more than the list says. Null when a token inside has no price.
 */
export function worthIn(q: Quote | null): number | null {
  if (!q || q.spread === null || q.shares === 0n) return null
  return toNumber(q.hype) / (q.side === 'buy' ? 1 + q.spread : 1 - q.spread) / toNumber(q.shares)
}

/** The same in dollars, at the price of HYPE that the list was made with. */
export const inDollars = (hype: number, c: Composite): number | null => (c.valueHype && c.valueUsd !== null ? (hype * c.valueUsd) / c.valueHype : null)

/** What stands where the address of a well belongs. It can be anything, for instance half of an address. */
const inHash = () => /^#\/w\/([^/?]+)/.exec(location.hash)?.[1]?.toLowerCase() ?? null
const whole = (a: string) => /^0x[0-9a-f]{40}$/.test(a)

/**
 * The chosen well lives in the address, so a link shows the same one. One that was only just made may not be on the list
 * yet. Then there is no well, because another in its place could be bought by mistake. The third answer is true once the chain
 * has said that there is no such composite, or when it cannot be the address of anything.
 */
export function useWell(list: Composite[] | null, api: Pick<Artesian, 'hasAll'>): [Composite | null, (a: Address, step?: boolean) => void, boolean] {
  const [chosen, set] = useState(inHash)
  const [unknown, giveUp] = useState<string | null>(null)
  useEffect(() => {
    const read = () => {
      const a = inHash()
      if (a || /^#?\/?$/.test(location.hash)) set(a)
    }
    addEventListener('hashchange', read)
    return () => removeEventListener('hashchange', read)
  }, [])
  const missing = !!list && !!chosen && !list.some((c) => same(c.address, chosen))
  useEffect(() => {
    if (!missing) return giveUp(null)
    let here = true
    let timer = 0
    // A node that does not answer has not said that there is none.
    const look = () => void api.hasAll().then((all) => {
      if (!here) return
      if (all) giveUp(chosen)
      else timer = window.setTimeout(look, 5_000)
    })
    look()
    return () => { here = false; clearTimeout(timer) }
  }, [api, missing, chosen])
  const well = useMemo(() => {
    if (!list || missing) return null
    const find = (a: string | null) => (a ? list.find((c) => same(c.address, a)) : undefined)
    return find(chosen) ?? find(FIRST_WELL) ?? list.find((c) => c.tradable.ok) ?? list[0] ?? null
  }, [list, chosen, missing])
  const stepped = useRef(0)
  /** With `step`, the browser's Back button comes back from it. Many in a row, as with the arrow keys in a menu, are one. */
  const go = useCallback((a: Address, step = false) => {
    const far = step && inHash() !== a.toLowerCase() && Date.now() - stepped.current > 800
    if (step) stepped.current = Date.now()
    history[far ? 'pushState' : 'replaceState'](null, '', `#/w/${a}`)
    set(a.toLowerCase())
  }, [])
  return [well, go, missing && (unknown === chosen || !whole(chosen))]
}

export function useWallet(api: Artesian) {
  const subscribe = useCallback((fn: () => void) => api.wallet.subscribe(fn), [api])
  const read = useCallback(
    () => `${api.wallet.account ?? ''}|${api.wallet.chainId ?? ''}|${api.wallet.available().map((w) => w.id).join(',')}`,
    [api],
  )
  useSyncExternalStore(subscribe, read)
  return { account: api.wallet.account, chainId: api.wallet.chainId, options: api.wallet.available() }
}

export interface Quoted {
  quote: Quote | null
  busy: boolean
  /** It is taking long. */
  slow: boolean
  problem: string | null
  /** A smaller amount that does fill, or does so at a fair price, when this one does not. */
  most: bigint | null
}

const NOTHING = { quote: null, busy: false, problem: null, most: null }

/**
 * A live quote for what is typed. It is asked again every fifteen seconds while the page is in view, but not while a
 * trade is under way: until that is over, the page shows what was traded. Asking again changes nothing on the page until
 * there is an answer, and one missed answer is let pass.
 */
export function useQuote(api: Artesian, well: Composite | null, side: Side, text: string, turn: number, hold: boolean): Quoted {
  const held = useRef(hold)
  held.current = hold
  /** `for` is the well and the side it was asked for, and `at` the amount, as typed. */
  const [state, set] = useState<Omit<Quoted, 'slow'> & { for: string; at: string }>({ ...NOTHING, for: '', at: '' })
  const asked = useRef(0)
  const key = `${well?.address}|${side}`
  // Wait for a pause in the typing. Another well, or the other side, is asked about at once.
  const settled = useSettled(`${key} ${text}`, 220)
  const typed = settled.startsWith(`${key} `) ? settled.slice(key.length + 1) : text
  const value = parse(typed)
  const wants = value !== null && value > 0n && !!well?.tradable.ok && api.addresses.artesian !== null
  useEffect(() => {
    if (!well || !wants) {
      asked.current++
      set({ ...NOTHING, for: key, at: typed })
      return
    }
    let missed = 0
    let soon = 0
    /** One number for each amount. Within it, nothing is asked while an answer is still on its way, however slow it is. */
    const id = ++asked.current
    let open = false
    const ask = (again: boolean) => {
      if (open) return
      open = true
      if (!again) set((s) => (s.for === key ? { ...s, busy: true } : { ...NOTHING, busy: true, for: key, at: typed }))
      const q = side === 'buy' ? api.quoteBuy(well, value) : api.quoteSell(well, value)
      q.then(
        (quote) => {
          open = false
          missed = 0
          if (id === asked.current) set({ quote, busy: false, problem: null, most: quote.smaller, for: key, at: typed })
        },
        (e) => {
          open = false
          if (id !== asked.current) return
          const lost = /did not answer/.test(why(e))
          if (lost) soon = window.setTimeout(() => ask(true), 5_000)
          if (again && ++missed < 2) return
          set({ ...NOTHING, problem: lost ? 'Elysium did not answer. This page keeps asking.' : why(e), most: (e as { most?: bigint | null }).most ?? null, for: key, at: typed })
        },
      )
    }
    ask(false)
    const timer = setInterval(() => { if (!document.hidden && !held.current) ask(true) }, 15_000)
    return () => { clearInterval(timer); clearTimeout(soon) }
  }, [api, key, typed, wants, turn])
  const fresh = state.for === key
  const busy = wants && (!fresh || state.busy || typed !== text || state.at !== typed)
  const slow = useLate(busy, 6_000)
  return {
    quote: fresh ? state.quote : null,
    busy,
    slow,
    problem: fresh ? state.problem : null,
    most: fresh ? state.most : null,
  }
}

/** When nobody could say what the network takes. */
const UNKNOWN: Fees = { buy: null, spend: null, sell: null }

/** What the network takes for this trade, once there is a price for it. The last answer stays until there is a newer one. Null while it is being asked. */
export function useFees(api: Artesian, well: Composite | null, quote: Quote | null): Fees | null {
  const [state, set] = useState<{ of: string; it: Fees } | null>(null)
  const now = useRef(well)
  now.current = well
  const via = quote?.composite === well?.address ? quote?.via : undefined
  const key = well && via ? `${well.address} ${via}` : null
  useEffect(() => {
    if (!key || !via) return
    let live = true
    const ask = () => api.fees(now.current!, via).then((it) => live && set({ of: key, it }), () => live && set((s) => (s?.of === key ? s : { of: key, it: UNKNOWN })))
    void ask()
    const timer = setInterval(() => { if (!document.hidden) void ask() }, 60_000)
    return () => { live = false; clearInterval(timer) }
  }, [api, key, via])
  return state && state.of === key ? state.it : null
}

const FEW = 14
const MINUTE = 60_000

/** Prices for the rows on show, fourteen to a call, one call after another, and again every minute while they are in sight. */
export function usePrices(api: Artesian, rows: Composite[] | null, seen: boolean, hype: bigint): Record<string, Price> {
  const [prices, set] = useState<Record<string, Price>>({})
  const at = useRef(new Map<string, number>())
  const now = useRef(rows)
  now.current = rows
  const key = rows?.filter((c) => c.tradable.ok).map((c) => c.address).join() ?? ''
  useEffect(() => {
    if (!seen || !key || api.addresses.artesian === null) return
    let live = true
    let busy = false
    const ask = async () => {
      if (busy || document.hidden) return
      busy = true
      for (;;) {
        const old = (now.current ?? []).filter((c) => c.tradable.ok && Date.now() - (at.current.get(c.address) ?? 0) > MINUTE - 1000)
        const some = old.slice(0, FEW)
        if (!live || !some.length) break
        some.forEach((c) => at.current.set(c.address, Date.now()))
        const got = await api.prices(some, hype).catch(() => null)
        if (got) set((p) => ({ ...p, ...got }))
        // A node that did not answer is asked again in ten seconds, not at once.
        else some.forEach((c) => at.current.set(c.address, Date.now() - MINUTE + 10_000))
      }
      busy = false
    }
    void ask()
    const timer = setInterval(() => void ask(), 5_000)
    return () => { live = false; clearInterval(timer) }
  }, [api, key, seen, hype])
  return prices
}

/** For a composite that cannot trade: whether the pools it is missing can be listed, and which they are. */
export function useListing(api: Artesian, well: Composite | null, turn: number): Listing | null {
  const [state, set] = useState<{ of: string; it: Listing } | null>(null)
  const now = useRef(well)
  now.current = well
  const stuck = well && !well.tradable.ok && well.tradable.sure && api.addresses.artesian !== null ? well.address : null
  useEffect(() => {
    if (!stuck) return
    let live = true
    void api.listing(now.current!).then((it) => live && set({ of: stuck, it }))
    return () => { live = false }
  }, [api, stuck, turn])
  return state && state.of === stuck ? state.it : null
}

export function useProof(api: Artesian, well: Composite | null, turn: number): PoolProof | null {
  const [state, set] = useState<{ p: PoolProof; of: string } | null>(null)
  const address = well?.address
  const now = useRef(well)
  now.current = well
  useEffect(() => {
    if (!address) return
    let live = true
    const ask = () => void api.proof(now.current!).then((p) => live && set({ p, of: address }), () => {})
    ask()
    const timer = setInterval(() => { if (!document.hidden) ask() }, 8_000)
    return () => { live = false; clearInterval(timer) }
  }, [api, address, turn])
  return state && state.of === address ? state.p : null
}

export interface Purse {
  hype: bigint
  shares: Record<string, bigint>
}

export function useBalances(api: Artesian, account: Address | null, list: Composite[] | null, turn: number): Purse | null {
  const [purse, set] = useState<{ of: string; it: Purse } | null>(null)
  useEffect(() => {
    if (!account || !list) return
    let live = true
    let timer = 0
    // A node that did not answer has not said that there is nothing.
    const ask = () => api.balances(account, list).then((b) => live && set({ of: account, it: b }), () => { if (live) timer = window.setTimeout(ask, 5_000) })
    void ask()
    return () => { live = false; clearTimeout(timer) }
  }, [api, account, list, turn])
  return purse && purse.of === account ? purse.it : null
}
