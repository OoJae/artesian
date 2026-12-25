import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  createPublicClient, createWalletClient, defineChain, encodeAbiParameters, http, fallback, keccak256, parseAbi, type Address, type Hex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

export const ROOT = join(import.meta.dir, '..')
export const LOCAL = process.argv.includes('--local')
export const DRY = process.argv.includes('--dry-run')

export const PUBLIC_RPC = 'https://rpc.elysium.kinetiq.xyz'
export const RPC = process.env.RPC_URL ?? PUBLIC_RPC

export const PM: Address = '0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1'
export const FACTORY: Address = '0x8263E6DA770ee872c48A57E934Fc633f519205ab'
export const WHYPE: Address = '0xbA876237B0F021A6c6D852d6c26E107997cC5E81'
export const CREATE2: Address = '0x4e59b44847b379578588920cA78FbF26c0B4956C'
export const ZERO: Address = '0x0000000000000000000000000000000000000000'
export const API = 'https://api.montramarkets.xyz'

export const chain = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: 'Elysium Explorer', url: 'https://elysium.kinetiq.xyz' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
})

// A node that was named is the only one used, so that a rehearsal can never end up on the real network.
const transport = LOCAL || process.env.RPC_URL
  ? http(RPC, { timeout: 120_000 })
  : fallback([http(RPC, { retryCount: 6, retryDelay: 700, timeout: 40_000 }), http('https://rpc.montramarkets.xyz', { retryCount: 4, timeout: 40_000 })])

export const pub = createPublicClient({ chain, transport, pollingInterval: LOCAL ? 50 : 400 })

/** A dry run signs nothing, so it also works for somebody who has no key. */
export const KEYLESS = DRY && !LOCAL && !(process.env.PRIVATE_KEY ?? readKey())

/** The local key is anvil's first well-known test key. It is worthless on purpose. It stands in where a dry run has no key. */
export function account() {
  if (LOCAL || KEYLESS) return privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
  const key = process.env.PRIVATE_KEY ?? readKey()
  if (!key) throw new Error('No key. Set PRIVATE_KEY, or keep one in .secrets/deployer.json.')
  return privateKeyToAccount(key as Hex)
}

function readKey(): string | undefined {
  const file = join(ROOT, '.secrets/deployer.json')
  if (!existsSync(file)) return
  const find = (o: unknown): string | undefined => {
    if (!o || typeof o !== 'object') return
    for (const [k, v] of Object.entries(o)) {
      if (/^private_?key$/i.test(k) && typeof v === 'string') return v
      const deeper = find(v)
      if (deeper) return deeper
    }
  }
  return find(JSON.parse(readFileSync(file, 'utf8')))
}

export const wallet = () => createWalletClient({ account: account(), chain, transport })

export function artifact(name: string): { abi: any[]; bytecode: Hex } {
  const file = join(ROOT, `contracts/out/${name}.sol/${name}.json`)
  if (!existsSync(file)) throw new Error(`Build the contracts first: cd contracts && forge build`)
  const json = JSON.parse(readFileSync(file, 'utf8'))
  return { abi: json.abi, bytecode: json.bytecode.object }
}

export const data = <T,>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'contracts/data', name), 'utf8'))

export interface Key { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }
const TIERS = [[100, 1], [500, 10], [3000, 60], [10_000, 200]] as const
/** The ordinary pool of a composite, found by trying the usual fees against the id that Montra gives for it. */
export function ownPool(composite: Address, id: Hex): Key | null {
  const types = [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }] as const
  for (const [fee, tickSpacing] of TIERS) {
    if (keccak256(encodeAbiParameters(types, [ZERO, composite, fee, tickSpacing, ZERO])) === id) return { currency0: ZERO, currency1: composite, fee, tickSpacing, hooks: ZERO }
  }
  return null
}

export interface Listing { symbol: string; token: Address; amount: string; usd: number | null; decimals: number; key: Key }

export const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function symbol() view returns (string)',
  'function approve(address,uint256) returns (bool)',
])

export const hype = (wei: bigint, digits = 4) => (Number(wei) / 1e18).toFixed(digits)
export const link = (kind: 'tx' | 'address', what: string) => `https://elysium.kinetiq.xyz/${kind}/${what}`
