/** Turning a list of tokens and weights into a recipe, and the recipe into a composite. */
import { encodeFunctionData, parseEventLogs } from 'viem'
import { compositeAbi, errorsAbi, launchAbi, wellheadAbi } from './abi'
import { along, artesian, askAll, readAll, type Read } from './chain'
import { ARTESIAN, NATIVE, ONE, QUOTE_GAS, WELLHEAD, WHYPE, chain } from './config'
import { Plain, plain } from './plain'
import {
  NOT_DEPLOYED, currentComposites, decimalsOf, hypeUsd, isComposite, nameOf, refreshChain, routeTo, takeCreations, tokens, worthOf,
} from './store'
import { carryOut, deadline, send, show } from './trade'
import type { Address, Artesian, Draft, Ingredient, TxStage } from './types'
import { signer } from './wallet'

/** What the maker of a composite receives: one share, less the thousandth Montra's factory locks away. */
export const FIRST = ONE - ONE / 1000n
/** Montra's factory takes no less than this many base units of any token in the first share. */
const LEAST_UNITS = 1_000_000n
const MOST_TOKENS = 16

interface Recipe {
  name: string
  symbol: string
  assets: Address[]
  units: bigint[]
  claimMask: bigint
}

// ------------------------------------------------------------------ what can go in

/** WHYPE, every token with a listed pool, and every composite that can be traded: a basket can hold a basket. */
export async function ingredients(): Promise<Ingredient[]> {
  const single = [...tokens].filter(([token]) => token === WHYPE || routeTo(token))
  const baskets = currentComposites().filter(c => c.tradable.ok)
  return [
    ...single.map(([token, t]): Ingredient => ({
      token,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      imageUrl: t.imageUrl,
      usd: t.usd,
      isComposite: false,
      rewardAsset: t.rewardAsset,
    })),
    ...baskets.map((c): Ingredient => ({
      token: c.address,
      symbol: c.symbol,
      name: c.name,
      decimals: 18,
      imageUrl: c.imageUrl,
      usd: c.valueUsd,
      isComposite: true,
      rewardAsset: null,
    })),
  ]
}

// ------------------------------------------------------------------ working out a recipe

const isBasket = (from: Address) => from !== NATIVE && from !== WHYPE

/**
 * How much of each token its part of the HYPE buys now, and which token each of them pays its holders in, if it does. One
 * call, or two when a token is priced in a composite, which has to be minted first. Nothing is bought.
 */
async function shop(assets: Address[], spend: bigint[]): Promise<{ units: bigint[]; pays: (Address | null)[] }> {
  const routes = assets.map(token => {
    const route = routeTo(token)
    if (!route) throw new Plain(`${nameOf(token)} has no pool we can use.`)
    return route
  })
  const first: Record<string, Read | null> = {}
  routes.forEach(({ from, hops }, i) => {
    first[`units ${i}`] = isBasket(from) ? artesian('quoteSpend', from, spend[i]!) : hops.length ? along(from, hops, spend[i]!) : null
    first[`reward ${i}`] = { address: assets[i]!, abi: launchAbi, functionName: 'rewardAsset' }
  })
  const { got } = await askAll(first)
  const second: Record<string, Read | null> = {}
  routes.forEach(({ from, hops }, i) => {
    const minted = got[`units ${i}`]!
    if (isBasket(from) && hops.length && minted.ok) second[i] = along(from, hops, minted.it as bigint)
  })
  const later = Object.keys(second).length ? (await askAll(second)).got : {}

  const units = routes.map(({ from, hops }, i) => {
    if (!isBasket(from) && hops.length === 0) return spend[i]!
    const answer = later[i] ?? got[`units ${i}`]!
    if (!answer.ok) throw new Plain(`The pool for ${nameOf(assets[i]!)} is too thin for its part. Give it less, or spend less.`)
    return (Array.isArray(answer.it) ? answer.it[0] : answer.it) as bigint
  })
  const pays = assets.map((_, i) => {
    const answer = got[`reward ${i}`]!
    if (!answer.ok) return null
    const reward = (answer.it as Address).toLowerCase() as Address
    return reward === NATIVE ? WHYPE : reward
  })
  return { units, pays }
}

/** One token of a recipe. A speck is there only so that rewards paid in it have somewhere to land. */
interface Part {
  token: Address
  units: bigint
  speck: boolean
}

/**
 * Some launches pay whoever holds them, in WHYPE or in another token. A composite collects that only if its maker marks the
 * launch when it is made, and the factory lets a launch be marked only if the token it pays in is in the recipe too. If not, the
 * rewards are lost for good. So where that token is missing, put in the least the factory takes, which is worth nothing.
 */
function withRoomForRewards(parts: Part[], pays: (Address | null)[]): { all: Part[]; claimMask: bigint; lost: Address[] } {
  const inside = new Set(parts.map(p => p.token))
  const missing = [...new Set(pays.filter((r): r is Address => r !== null && !inside.has(r)))]
  const can = (token: Address) => token === WHYPE || (isComposite(token) ? currentComposites().some(c => c.address === token && c.tradable.ok) : routeTo(token) !== null)
  const specks = missing.filter(can).map((token): Part => ({ token, units: LEAST_UNITS, speck: true }))
  const all = [...parts, ...specks].sort((a, b) => (a.token < b.token ? -1 : 1))
  const paidIn = new Map(parts.map((p, i) => [p.token, pays[i] ?? null]))
  const holds = new Set(all.map(p => p.token))
  const claimMask = all.reduce((mask, { token }, i) => {
    const reward = paidIn.get(token)
    return reward && holds.has(reward) ? mask | (1n << BigInt(i)) : mask
  }, 0n)
  return { all, claimMask, lost: parts.filter((_, i) => pays[i] && !holds.has(pays[i]!)).map(p => p.token) }
}

/** What the whole thing costs, by making it and undoing it. The payer is WHYPE itself, an address that always has HYPE. */
async function costOf(recipe: Recipe, budget: bigint): Promise<bigint> {
  const { result } = await chain.simulateContract({
    address: WELLHEAD!,
    abi: [...wellheadAbi, ...errorsAbi],
    functionName: 'make',
    args: [recipe, FIRST, WHYPE, await deadline()],
    account: WHYPE,
    value: budget * 2n,
    gas: QUOTE_GAS,
  })
  return result[1]
}

/** Checks a draft and turns it into a recipe whose one share costs what the draft spends. */
export async function plan(draft: Draft): Promise<{ recipe: Recipe; cost: bigint; specks: Address[]; lost: Address[] }> {
  if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
  const name = draft.name.trim()
  const symbol = draft.symbol.trim()
  const parts = draft.parts
    .map(p => ({ token: p.token.toLowerCase() as Address, weight: p.weight }))
    .sort((a, b) => (a.token < b.token ? -1 : 1))
  const sum = parts.reduce((total, p) => total + p.weight, 0)
  if (parts.length === 0) throw new Plain('Pick at least one token.')
  if (parts.length > MOST_TOKENS) throw new Plain(`A recipe holds at most ${MOST_TOKENS} tokens and this has ${parts.length}.`)
  if (new Set(parts.map(p => p.token)).size !== parts.length) throw new Plain('The same token is in there twice.')
  if (parts.some(p => !(p.weight > 0))) throw new Plain('Every token needs a weight above zero.')
  if (Math.abs(sum - 1) > 0.001) throw new Plain(`The weights come to ${Math.round(sum * 1000) / 10}%. They have to come to 100%.`)
  if (!name || !symbol) throw new Plain('Give it a name and a symbol.')
  if (draft.hype <= 0n) throw new Plain('Enter how much HYPE to spend.')

  const picked = parts.map(p => p.token)
  const spend = parts.map(p => (draft.hype * BigInt(Math.round((p.weight / sum) * 1e9))) / 1_000_000_000n)
  const found = await shop(picked, spend)
  enough(picked, found.units, draft.hype)
  const { all, claimMask, lost } = withRoomForRewards(picked.map((token, i) => ({ token, units: found.units[i]!, speck: false })), found.pays)
  const specks = all.filter(p => p.speck).map(p => p.token)
  if (all.length > MOST_TOKENS) {
    throw new Plain(`Some of these pay their holders in ${specks.map(nameOf).join(' and ')}, which has to be in there too, and that makes ${all.length}. A recipe holds at most ${MOST_TOKENS}. Take one out.`)
  }

  const assets = all.map(p => p.token)
  let units = all.map(p => p.units)
  const recipe = { name, symbol, assets, units, claimMask }
  let cost = await costOf(recipe, draft.hype)
  if (cost > draft.hype) {
    // Each token was priced alone, but tokens that share a pool push its price for one another. Take a little off all.
    units = all.map(p => (p.speck ? p.units : (p.units * draft.hype * 9999n) / (cost * 10_000n)))
    enough(assets, units, draft.hype)
    recipe.units = units
    cost = await costOf(recipe, draft.hype)
  }
  // A thin pool will take any amount of HYPE at a worse and worse price. Do not let anyone do that by accident.
  const worth = worthOf(assets.map((token, i) => [token, units[i]!]))
  const price = hypeUsd()
  if (worth !== null && price && Number(cost) / 1e18 > (worth / price) * 1.25) {
    throw new Plain(
      `This would pay ${show(cost)} HYPE for tokens worth ${show(BigInt(Math.round((worth / price) * 1e18)))} HYPE. ` +
        'The pools are too thin for that much. Spend less.',
    )
  }
  return { recipe, cost, specks, lost }
}

/** Montra's factory wants a million base units of each token. For a stock token with 8 decimals that is a hundredth of a share. */
function enough(assets: Address[], units: bigint[], hype: bigint) {
  const short = assets.map((token, i) => ({ token, units: units[i]! })).filter(a => a.units < LEAST_UNITS)
  if (short.length === 0) return
  const worst = short.reduce((a, b) => (b.units < a.units ? b : a))
  const { token } = worst
  const least = `${show(LEAST_UNITS, decimalsOf(token))} ${nameOf(token)}`
  if (worst.units === 0n) throw new Plain(`This much HYPE buys no ${nameOf(token)} at all, and a recipe has to hold at least ${least}.`)
  const total = Math.ceil((Number(hype) / 1e18) * (1e6 / Number(worst.units)) * 1.03 * 1000) / 1000
  throw new Plain(
    `Its part buys ${show(worst.units, decimalsOf(token))} ${nameOf(token)}, and a recipe has to hold at least ${least}. ` +
      `Spend at least ${total.toLocaleString('en-US')} HYPE in all, or give ${nameOf(token)} a larger part.`,
  )
}

export const previewDraft: Artesian['previewDraft'] = async draft => {
  try {
    const { recipe, cost, specks, lost } = await plan(draft)
    const units = recipe.assets.map((token, i) => ({
      token,
      symbol: nameOf(token),
      decimals: decimalsOf(token),
      amount: recipe.units[i]!,
    }))
    return { ok: true, hype: cost, units, specks: specks.map(nameOf), lost: lost.map(nameOf) }
  } catch (error) {
    return { ok: false, why: plain(error).message }
  }
}

// ------------------------------------------------------------------ making it

export function make({ draft, onStage }: { draft: Draft; onStage: (s: TxStage) => void }): Promise<Address | null> {
  return carryOut(onStage, async () => {
    const by = await signer()
    const { recipe, cost } = await plan(draft)
    const data = encodeFunctionData({ abi: wellheadAbi, functionName: 'make', args: [recipe, FIRST, by.account, await deadline()] })
    // Prices may move before it lands. Send 1% more than it costs now. What is not used comes back in the same transaction.
    const value = (cost * 101n) / 100n
    const what = `Make ${recipe.symbol} for ${show(cost)} HYPE. ${show(value - cost)} more is sent in case prices move, and what is left comes back`
    const receipt = await send(by, { to: WELLHEAD!, data, value }, what, onStage)
    const [made] = parseEventLogs({ abi: wellheadAbi, eventName: 'Made', logs: receipt.logs })
    if (!made) throw new Plain('It landed, but the new composite could not be found in the transaction. Look at it in the explorer.')
    await takeCreations(receipt.logs)
    await refreshChain()
    onStage({ stage: 'done', hash: receipt.transactionHash, got: `${show(made.args.shares)} ${recipe.symbol}`, kept: null })
    return made.args.composite.toLowerCase() as Address
  })
}

/** What an account holds, in one call. */
export const balances: Artesian['balances'] = async (account, list) => {
  try {
    const [hype, held] = await Promise.all([
      chain.getBalance({ address: account }),
      readAll<bigint>(list.map(c => ({ address: c.address, abi: compositeAbi, functionName: 'balanceOf', args: [account] }))),
    ])
    return { hype, shares: Object.fromEntries(list.map((c, i) => [c.address, held[i] ?? 0n])) }
  } catch (error) {
    throw plain(error)
  }
}
