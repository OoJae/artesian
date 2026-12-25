/**
 * What the scripts in ops/ wrote after they deployed, traded, counted and measured: 99901.json, proofs.json, count.json and
 * depth.json in deployments/. None of them has to exist. Vite reads them while it builds; outside Vite there is nothing to read.
 */
import type { Address, Depths, Measured, Ours } from './types'

function read<T>(files: () => Record<string, unknown>): T | null {
  try {
    return (Object.values(files())[0] as T | undefined) ?? null
  } catch {
    return null
  }
}

export const deployed = read<{ artesian: Address; wellhead: Address; deployer: Address; fromBlock: number; ours?: Address[] }>(() =>
  import.meta.glob('../../../deployments/99901.json', { eager: true, import: 'default' }),
)

export const proofs = read<Record<string, Ours>>(() =>
  import.meta.glob('../../../deployments/proofs.json', { eager: true, import: 'default' }),
)

export const measured = read<Measured>(() => import.meta.glob('../../../deployments/count.json', { eager: true, import: 'default' }))

export const depths = read<Depths>(() => import.meta.glob('../../../deployments/depth.json', { eager: true, import: 'default' }))

/** Our trades from a rehearsal on a local copy of Elysium. It is there for working on the page and never in a build. */
export const rehearsed = import.meta.env?.DEV
  ? read<Record<string, Ours>>(() => import.meta.glob('../../../deployments/proofs.local.json', { eager: true, import: 'default' }))
  : null
