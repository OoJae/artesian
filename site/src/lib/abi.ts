/** The parts of every contract this site calls, as they are written in Solidity. */
import { parseAbi } from 'viem'

const POOL_KEY = 'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }' as const

export const artesianAbi = parseAbi([
  POOL_KEY,
  'function poolOf(address token) view returns (PoolKey)',
  // These four are called with eth_call only. They make the trade, read what it came to, and undo it.
  'function quoteBuy(address composite, uint256 shares) returns (uint256 hype, uint256[] legs)',
  'function quoteSell(address composite, uint256 shares) returns (uint256 hype, uint256[] legs)',
  'function quoteSpend(address composite, uint256 hype) returns (uint256 shares)',
  'function quoteRaise(address composite, uint256 hype) returns (uint256 shares)',
  // Puts a pool on the list of where tokens are bought and sold. The contract tries it first.
  'function offer(address token, PoolKey key, uint256 amount)',
  'event Traded(address indexed composite, address indexed sender, bool buy, uint256 shares, uint256 hype)',
])

export const wellheadAbi = parseAbi([
  POOL_KEY,
  'struct Recipe { string name; string symbol; address[] assets; uint256[] units; uint256 claimMask; }',
  'struct Offer { address token; PoolKey key; uint256 amount; }',
  'function buy(address composite, uint256 shares, address to, uint256 deadline) payable returns (uint256 hype)',
  'function swap(PoolKey[] path, address tokenIn, uint256 amountIn, uint256 least, address to, uint256 deadline) payable returns (uint256 amountOut)',
  'function swapWithPermit(PoolKey[] path, address tokenIn, uint256 amountIn, uint256 least, address to, uint256 deadline, uint8 v, bytes32 r, bytes32 s) returns (uint256 amountOut)',
  'function make(Recipe recipe, uint256 shares, address to, uint256 deadline) payable returns (address composite, uint256 hype)',
  'function offer(Offer[] offers) returns (uint256 listed)',
  'event Made(address indexed composite, address indexed maker, address indexed to, uint256 shares, uint256 hype)',
])

export const compositeAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address to, uint256 value) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function nonces(address) view returns (uint256)',
  'function claimMask() view returns (uint256)',
  'function previewRedeem(uint256 shares) view returns (uint256[])',
  'function harvest(uint256 mask)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])

export const factoryAbi = parseAbi([
  'function count() view returns (uint256)',
  'event CompositeCreated(address indexed composite, address indexed creator, uint256 index, address[] assets, uint256[] balances, uint256 claimMask, string name, string symbol)',
])

/** What a Montra launch that pays its holders answers. */
export const launchAbi = parseAbi(['function rewardAsset() view returns (address)'])

export const stateViewAbi = parseAbi([
  'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getLiquidity(bytes32 poolId) view returns (uint128)',
])

export const poolManagerAbi = parseAbi([
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
])

export const quoterAbi = parseAbi([
  POOL_KEY,
  'struct PathKey { address intermediateCurrency; uint24 fee; int24 tickSpacing; address hooks; bytes hookData; }',
  'struct ExactParams { address exactCurrency; PathKey[] path; uint128 exactAmount; }',
  'struct ExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInput(ExactParams params) returns (uint256 amountOut, uint256 gasEstimate)',
  'function quoteExactInputSingle(ExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)',
])

/** Every error a trade can come back with, from our contracts, Montra's, Uniswap's and OpenZeppelin's. */
export const errorsAbi = parseAbi([
  // Artesian and Source
  'error NoPool(address token)',
  'error Unfilled(address token)',
  'error Unsolved(address composite, uint256 hype)',
  'error NotOurPool()',
  'error NoLiquidityHere()',
  'error PaySharesFirst(uint256 needed, uint256 found)',
  'error OnlyPoolManager()',
  'error UnexpectedHype()',
  'error NeverListed(address token)',
  'error HookNotAllowed(address hook)',
  'error WrongSize(uint256 cost, uint256 least)',
  'error NotBetter(uint256 cost, uint256 proceeds, uint256 listedCost, uint256 listedProceeds)',
  'error NotEnoughGas()',
  // Wellhead
  'error Late()',
  'error CostsMore(uint256 cost, uint256 sent)',
  'error GetsLess(uint256 amount, uint256 least)',
  'error NothingToDo()',
  'error NoRecipient()',
  'error BadPath()',
  'error RefundFailed()',
  // Montra's composite and factory
  'error BadAssets()',
  'error BadLength()',
  'error BadMask()',
  'error BadShares()',
  'error BadRecipient()',
  'error BelowFloor(address asset)',
  'error Inexact(address asset)',
  'error NothingOut()',
  'error NotInitialized()',
  'error OverMax(address asset, uint256 amount, uint256 max)',
  'error UnderMin(address asset, uint256 amount, uint256 min)',
  'error RewardNotHeld(address leg, address reward)',
  'error SupplyCap()',
  // Uniswap v4. It wraps whatever a hook reverts with, and its quoter wraps it again.
  'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)',
  'error UnexpectedRevertBytes(bytes revertData)',
  'error NotEnoughLiquidity(bytes32 poolId)',
  'error PoolNotInitialized()',
  'error PoolAlreadyInitialized()',
  'error CurrencyNotSettled()',
  'error SafeCastOverflow()',
  // Montra's launch pools, when they cannot fill all of a swap
  'error PartialFillRejected()',
  'error PriceLimitAlreadyExceeded(uint160 sqrtPriceCurrentX96, uint160 sqrtPriceLimitX96)',
  // OpenZeppelin
  'error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)',
  'error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)',
  'error SafeERC20FailedOperation(address token)',
  'error SafeCastOverflowedUintDowncast(uint8 bits, uint256 value)',
  'error ReentrancyGuardReentrantCall()',
])
