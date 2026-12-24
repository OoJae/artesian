/**
 * Where everything is. The real addresses come from deployments/99901.json when the page is built next to it, and from
 * deployment.json otherwise. VITE_… variables override both for local work.
 */
import { createPublicClient, defineChain, fallback, http } from 'viem'
import { deployed } from './deployed'
import deployment from './deployment.json'
import type { Address } from './types'

const onThisMachine = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)
const settings: Partial<ImportMetaEnv> = import.meta.env
const nodeIsHere = settings.VITE_RPC_URL ? onThisMachine(new URL(settings.VITE_RPC_URL).hostname) : false
const pageIsHere = typeof location === 'undefined' || onThisMachine(location.hostname)

/** True when working against a copy of Elysium on this machine. */
export const LOCAL = nodeIsHere && pageIsHere

/**
 * A page served to the world must never look for a node on its reader's own machine, so settings that point at one count
 * only when the page comes from there as well. (vite.config.ts keeps .env.local out of builds. This is for the rest.)
 */
const env = nodeIsHere && !pageIsHere ? {} : settings
const address = (given: string | null | undefined) => (given ? (given.toLowerCase() as Address) : null)

export const RPC: string[] = env.VITE_RPC_URL ? [env.VITE_RPC_URL] : deployment.rpc
export const EXPLORER = deployment.explorer
export const ARTESIAN = address(env.VITE_ARTESIAN || deployed?.artesian || deployment.artesian)
export const WELLHEAD = address(env.VITE_WELLHEAD || deployed?.wellhead || deployment.wellhead)
/** The block Artesian was deployed in. Its trades cannot be older. */
export const FROM_BLOCK = BigInt(env.VITE_FROM_BLOCK || deployed?.fromBlock || deployment.fromBlock)
/** Whoever deployed it. Trades from this address are ours, and the page says so. */
export const DEPLOYER = address(deployed?.deployer)

/** Every address here is lowercase, and so is every address this library hands out, so `===` compares them. */
export const NATIVE: Address = '0x0000000000000000000000000000000000000000'
export const POOL_MANAGER: Address = '0xe2e105d3f7209a9da11f83ccf3e7398a753823f1'
export const FACTORY: Address = '0x8263e6da770ee872c48a57e934fc633f519205ab'
export const WHYPE: Address = '0xba876237b0f021a6c6d852d6c26e107997cc5e81'
export const STATE_VIEW: Address = '0x27ed73ae0652fdcf71d6793412a7525f32be9dfe'
export const QUOTER: Address = '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5'
const MULTICALL: Address = '0xca11bde05977b3631167028862be2a173976ca11'

export const MONTRA_API = 'https://api.montramarkets.xyz/api/composites'

/** One whole share, or one HYPE. */
export const ONE = 10n ** 18n

/** Gas for quotes. They buy and sell for real and then undo it, so they need room. The public node stops at 50 million. */
export const QUOTE_GAS = 50_000_000n

export const elysium = defineChain({
  id: deployment.chainId,
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: RPC } },
  blockExplorers: { default: { name: 'Elysium Explorer', url: EXPLORER } },
  contracts: { multicall3: { address: MULTICALL } },
})

/** The second node steps in when the first does not answer. */
const reader = (batch: false | { batchSize: number; wait: number }) =>
  createPublicClient({
    chain: elysium,
    pollingInterval: 700,
    cacheTime: 0,
    transport: fallback(
      RPC.map(url => http(url, { batch, timeout: LOCAL ? 60_000 : 12_000, retryCount: 1, retryDelay: 300 })),
      { retryCount: 1 },
    ),
  })

/**
 * Every call travels alone. In a batch they all wait for the slowest, and the first quote then waited for the survey of
 * all composites: 3 to 17 seconds on the public node, against 1 to 3 like this.
 */
export const chain = reader(false)

/** For many small questions of one kind, such as when twelve blocks were made. These travel as one request. */
export const batched = reader({ batchSize: 40, wait: 5 })
