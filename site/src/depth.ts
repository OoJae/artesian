/**
 * How deep the empty pools are. The measure is the one Montra gives for pools that hold something: the HYPE that a buy spends or a
 * sale fetches before the price has moved 5%, whichever is less. ops/depth.ts takes it, and writes down when.
 */
import type { Artesian, Composite } from './lib/types'

export interface Deep {
  here: number
  /** It goes on beyond where it was measured. Such a basket is next to nothing but HYPE. */
  endless: boolean
  /** The day it was measured, as text. */
  at: string
}

export function deepOf(api: Pick<Artesian, 'depths'>, c: Pick<Composite, 'address'>): Deep | null {
  const all = api.depths
  const it = all?.depth[c.address]
  return all && it ? { here: it.here, endless: it.here >= all.enough, at: all.at } : null
}

/** Two figures, rounded down, because it is a claim. */
export function figure(x: number): string {
  if (x < 0.1) return x < 0.0005 ? '0' : x.toLocaleString('en-US', { maximumSignificantDigits: 1 })
  const unit = 10 ** (Math.floor(Math.log10(x)) - 1)
  return (Math.floor(x / unit + 1e-9) * unit).toLocaleString('en-US', { maximumSignificantDigits: 2 })
}

/** Among the composites there were when this opened, all by the same measure. */
export interface Counted {
  of: number
  /** With a pool of their own at least 1 HYPE deep, and whether Montra made every one of those. */
  before: number
  montras: boolean
  /** With one here at least 1 HYPE deep, and how many of those are next to nothing but HYPE. */
  here: number
  nearly: number
  /** With one here over 100 HYPE deep, where 1 HYPE trades within 5% of what a share holds. Those that are nearly only HYPE do not count. */
  hundred: number
}
export function countOf(api: Pick<Artesian, 'depths' | 'measured' | 'addresses'>, list: Composite[] | null): Counted | null {
  const all = api.depths
  if (!all || !api.measured || !list) return null
  // The first so many, leaving out what was made through our own router.
  const first = list.filter((c) => c.creator !== api.addresses.wellhead).sort((a, b) => a.index - b.index).slice(0, api.measured.composites)
  const known = first.flatMap((c) => all.depth[c.address] ?? [])
  const here = known.filter((d) => d.here >= 1)
  return {
    of: first.length,
    before: known.filter((d) => (d.own ?? 0) >= 1).length,
    montras: first.every((c) => c.byMontra || (all.depth[c.address]?.own ?? 0) < 1),
    here: here.length,
    nearly: here.filter((d) => d.here >= all.enough).length,
    hundred: here.filter((d) => d.here > 100 && d.here < all.enough && (d.off ?? 1) <= 0.05).length,
  }
}
