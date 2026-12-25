/** Montra's public API: https://composites.montramarkets.xyz/docs/api. It is for display. Amounts that matter come from chain. */
import { MONTRA_API } from './config'
import type { PoolKey } from './known'
import type { Address, Hex } from './types'

/** One composite as the list gives it. */
export interface Card {
  address: Address
  name: string
  symbol: string
  byMontra: boolean
  /** Its name passes for one of Montra's own, and Montra did not make it. Their docs ask to say so beside the name. */
  house: boolean
  /** The tokens inside whose holder rewards are lost to it for good. Their docs ask to show it before anyone buys. */
  stranded: Address[]
  creator: Address
  createdAt: number
  supply: string
  holders: number
  imageUrl: string | null
  /** What one share is worth, by Montra. It leaves out the holder rewards that the basket has not collected yet. */
  value?: { usd: number | null } | null
  pool: { poolId: Hex; depthHype: string } | null
}

export interface Priced {
  address: Address
  symbol: string | null
  name: string | null
  decimals: number | null
  kind: 'wrapped' | 'quote' | 'launch' | 'composite' | 'token'
  usd: number | null
  imageUrl: string | null
  rewardAsset: Address | null
  /** The pools Montra would buy it through, nearest to HYPE first. */
  route?: { hops: PoolKey[] } | null
}

/** One composite in full. */
export interface Page extends Card {
  index: number
  claimMask: string
  recipe: (Priced & { perShare: string })[]
}

async function get<T>(path: string): Promise<T> {
  const answer = await fetch(MONTRA_API + path, { signal: AbortSignal.timeout(8000) })
  if (!answer.ok) throw new Error(`Montra’s API answered ${answer.status}`)
  return answer.json() as Promise<T>
}

export async function fetchCards(): Promise<Card[]> {
  const cards: Card[] = []
  let cursor: string | null = null
  do {
    const next: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
    const page: { composites: Card[]; next: string | null } = await get(`?show=all&limit=100${next}`)
    cards.push(...page.composites)
    cursor = page.next
  } while (cursor && cards.length < 1000)
  return cards
}

export const fetchPage = (composite: Address): Promise<Page> => get(`/${composite}`)

/** The tokens Montra lists for building with, priced. */
export const fetchAssets = async (): Promise<Priced[]> => (await get<{ assets: Priced[] }>('/assets?limit=100')).assets

/** The pools between HYPE and a token, by Montra: from the page of a composite that holds it, or from its list of tokens. */
export async function fetchRoute(token: Address, holder: Address | null): Promise<PoolKey[] | null> {
  const page = holder && (await fetchPage(holder).catch(() => null))
  const leg = page ? page.recipe.find(l => l.address === token) : null
  if (leg?.route) return leg.route.hops
  const { assets } = await get<{ assets: Priced[] }>(`/assets?search=${token}&limit=5`)
  return assets.find(a => a.address === token)?.route?.hops ?? null
}

/** What one share held at the end of a day. */
export interface Day {
  t: number
  usd: number
  hype: number
}

/** Day by day since the first, by Montra's prices. */
export async function fetchHistory(composite: Address): Promise<Day[]> {
  const { points } = await get<{ points: { t: number; usd: number | null; hype: string | null }[] }>(`/${composite}/series?range=all`)
  return points.flatMap(p => (p.usd && Number(p.hype) ? [{ t: p.t, usd: p.usd, hype: Number(p.hype) }] : []))
}
