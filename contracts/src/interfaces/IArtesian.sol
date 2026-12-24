// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {ICompositeFactory, IWHYPE} from "./IComposite.sol";

interface ISource {
    function poolManager() external view returns (IPoolManager);
    function factory() external view returns (ICompositeFactory);
    function whype() external view returns (IWHYPE);
}

/// @title Artesian
/// @notice Gives every Montra composite a HYPE pool on Uniswap v4 that holds no liquidity.
interface IArtesian is ISource {
    /// @notice A composite's pool was opened.
    event Opened(address indexed composite, PoolId indexed id);
    /// @notice `token` will be bought and sold in the pool `key` from now on.
    event Listed(address indexed token, PoolKey key, address indexed by);
    /// @notice A trade. `buy` minted `shares` for `hype`; otherwise `shares` were redeemed for `hype`.
    event Traded(address indexed composite, address indexed sender, bool buy, uint256 shares, uint256 hype);
    /// @notice Uniswap's event for swaps a hook fills itself, so that indexers can count them.
    /// Amounts are the swapper's: negative is paid, positive is received.
    event HookSwap(
        bytes32 indexed id,
        address indexed sender,
        int128 amount0,
        int128 amount1,
        uint128 hookLPfeeAmount0,
        uint128 hookLPfeeAmount1
    );

    /// @notice The one pool this hook accepts for `composite`: native HYPE against its shares.
    function keyOf(address composite) external view returns (PoolKey memory);
    /// @notice Opens the pool. Anyone may; it costs gas and nothing else.
    function open(address composite) external;

    /// @notice The pool `token` is bought and sold in, as long as that is no worse than its first. All zero when none is
    /// listed.
    function poolOf(address token) external view returns (PoolKey memory);
    /// @notice The first pool ever listed for `token`. It is never replaced, so no listing can make a trade worse.
    function firstPoolOf(address token) external view returns (PoolKey memory);
    /// @notice Lists `key` as the pool for `token`, if `amount` of it is cheaper to buy there and sells there for more.
    function offer(address token, PoolKey calldata key, uint256 amount) external;
    /// @notice Whether a pool with this hook may be listed. Fixed at deployment.
    function allowed(address hook) external view returns (bool);

    /// @notice What `shares` cost now, and what each token inside them costs. Call it off chain with eth_call.
    function quoteBuy(address composite, uint256 shares) external returns (uint256 hype, uint256[] memory legs);
    /// @notice What `shares` sell for now, and what each token inside them sells for.
    function quoteSell(address composite, uint256 shares) external returns (uint256 hype, uint256[] memory legs);
    /// @notice How many shares exactly `hype` buys now.
    function quoteSpend(address composite, uint256 hype) external returns (uint256 shares);
    /// @notice How many shares must be sold now to receive exactly `hype`.
    function quoteRaise(address composite, uint256 hype) external returns (uint256 shares);
}
