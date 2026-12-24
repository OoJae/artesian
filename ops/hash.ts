/** Prints the hash of Artesian's creation code, which is what a salt is mined for. */
import { concat, encodeAbiParameters, keccak256, type Address } from 'viem'
import { FACTORY, PM, WHYPE, artifact, data } from './common'

console.log(keccak256(concat([
  artifact('Artesian').bytecode,
  encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address[]' }], [PM, FACTORY, WHYPE, data<Address[]>('hooks.json')]),
])))
