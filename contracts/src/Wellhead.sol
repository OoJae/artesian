// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {SwapParams} from "v4-core/types/PoolOperation.sol";
import {IArtesian} from "./interfaces/IArtesian.sol";
import {Source} from "./Source.sol";

/// @title Wellhead
/// @notice A small router for Artesian pools, and a way to make a composite out of HYPE.
/// It has no owner, takes no fee and holds nothing between calls. Artesian does not know it exists: any Uniswap v4
/// router can trade the same pools, as long as a seller's shares are settled before the swap.
contract Wellhead is Source, IUnlockCallback, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;
    using StateLibrary for IPoolManager;

    /// @notice What a composite's maker holds after creation: one share less the thousandth the factory locks away.
    uint256 public constant FIRST = 1e18 - 1e15;

    IArtesian public immutable artesian;

    struct Offer {
        address token;
        PoolKey key;
        uint256 amount;
    }

    /// @param units How much of each asset one share holds, in base units. The factory wants at least 1e6 of each.
    struct Recipe {
        string name;
        string symbol;
        address[] assets;
        uint256[] units;
        uint256 claimMask;
    }

    event Made(address indexed composite, address indexed maker, address indexed to, uint256 shares, uint256 hype);

    error Late();
    error OnlyPoolManager();
    error CostsMore(uint256 cost, uint256 sent);
    error GetsLess(uint256 amount, uint256 least);
    error NothingToDo();
    error NoRecipient();
    error BadPath();
    error RefundFailed();

    modifier by(uint256 deadline, address to) {
        if (block.timestamp > deadline) revert Late();
        if (to == address(0)) revert NoRecipient();
        _;
    }

    constructor(IArtesian artesian_) Source(artesian_.poolManager(), artesian_.factory(), artesian_.whype()) {
        artesian = artesian_;
    }

    // ---------------------------------------------------------------- trading

    /// @notice Buys exactly `shares` of a composite for at most the HYPE sent. The rest comes straight back.
    function buy(address composite, uint256 shares, address to, uint256 deadline)
        external
        payable
        nonReentrant
        by(deadline, to)
        returns (uint256 hype)
    {
        if (shares == 0) revert NothingToDo();
        PoolKey memory key = artesian.keyOf(composite);
        _ready(key);
        hype = abi.decode(poolManager.unlock(abi.encodeCall(this.onBuy, (key, shares, to, msg.value))), (uint256));
        _refund(msg.value - hype);
    }

    function onBuy(PoolKey calldata key, uint256 shares, address to, uint256 most) external returns (uint256 hype) {
        _onlySelf();
        BalanceDelta delta = _swap(key, true, shares.toInt256());
        hype = uint256(-int256(delta.amount0()));
        if (hype > most) revert CostsMore(hype, most);
        poolManager.sync(HYPE);
        poolManager.settle{value: hype}();
        poolManager.take(key.currency1, to, shares);
    }

    /// @notice Sends exactly `amountIn` of `tokenIn` through `path` and delivers at least `least` of what comes out.
    /// One pool buys or sells a composite. Two pools turn one composite into another, or HYPE into a launch that is
    /// priced in a composite. HYPE is the zero address, and then `amountIn` is the HYPE sent.
    function swap(
        PoolKey[] calldata path,
        address tokenIn,
        uint256 amountIn,
        uint256 least,
        address to,
        uint256 deadline
    ) external payable nonReentrant by(deadline, to) returns (uint256 amountOut) {
        return _swapPath(path, tokenIn, amountIn, least, to);
    }

    /// @notice `swap`, with the approval signed instead of sent. Every composite supports it.
    function swapWithPermit(
        PoolKey[] calldata path,
        address tokenIn,
        uint256 amountIn,
        uint256 least,
        address to,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant by(deadline, to) returns (uint256 amountOut) {
        // Someone may have used the signature already. If so the allowance is there, and if not the transfer fails.
        try IERC20Permit(tokenIn).permit(msg.sender, address(this), amountIn, deadline, v, r, s) {} catch {}
        return _swapPath(path, tokenIn, amountIn, least, to);
    }

    function _swapPath(PoolKey[] calldata path, address tokenIn, uint256 amountIn, uint256 least, address to)
        private
        returns (uint256 amountOut)
    {
        if (path.length == 0 || amountIn == 0) revert NothingToDo();
        if (msg.value != (tokenIn == address(0) ? amountIn : 0)) revert CostsMore(amountIn, msg.value);
        for (uint256 i; i < path.length; ++i) {
            _ready(path[i]);
        }
        amountOut = abi.decode(
            poolManager.unlock(abi.encodeCall(this.onSwap, (path, tokenIn, amountIn, msg.sender, to))), (uint256)
        );
        if (amountOut < least) revert GetsLess(amountOut, least);
    }

    /// @dev Pays first, then swaps. An Artesian pool can only take shares that have already arrived.
    function onSwap(PoolKey[] calldata path, address token, uint256 amount, address from, address to)
        external
        returns (uint256)
    {
        _onlySelf();
        poolManager.sync(Currency.wrap(token));
        if (token == address(0)) {
            poolManager.settle{value: amount}();
        } else {
            IERC20(token).safeTransferFrom(from, address(poolManager), amount);
            poolManager.settle();
        }
        for (uint256 i; i < path.length; ++i) {
            bool zeroForOne = Currency.unwrap(path[i].currency0) == token;
            if (!zeroForOne && Currency.unwrap(path[i].currency1) != token) revert BadPath();
            BalanceDelta delta = _swap(path[i], zeroForOne, -amount.toInt256());
            (int128 paid, int128 got) =
                zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
            if (-int256(paid) != amount.toInt256() || got <= 0) revert Unfilled(token);
            token = Currency.unwrap(zeroForOne ? path[i].currency1 : path[i].currency0);
            amount = uint256(int256(got));
        }
        poolManager.take(Currency.wrap(token), to, amount);
        return amount;
    }

    // ---------------------------------------------------------------- making

    /// @notice Buys everything in `recipe`, makes the composite, opens its pool and delivers `shares` of it, for at
    /// most the HYPE sent. It can be bought and sold as soon as this returns.
    function make(Recipe calldata recipe, uint256 shares, address to, uint256 deadline)
        external
        payable
        nonReentrant
        by(deadline, to)
        returns (address composite, uint256 hype)
    {
        if (shares < FIRST) revert GetsLess(shares, FIRST);
        (composite, hype) = abi.decode(
            poolManager.unlock(abi.encodeCall(this.onMake, (recipe, shares, to, msg.value))), (address, uint256)
        );
        emit Made(composite, msg.sender, to, shares, hype);
        _refund(msg.value - hype);
    }

    function onMake(Recipe calldata recipe, uint256 shares, address to, uint256 most)
        external
        returns (address composite, uint256 hype)
    {
        _onlySelf();
        for (uint256 i; i < recipe.assets.length; ++i) {
            hype += _get(recipe.assets[i], recipe.units[i], false);
            IERC20(recipe.assets[i]).forceApprove(address(factory), recipe.units[i]);
        }
        composite = factory.create(recipe.name, recipe.symbol, recipe.assets, recipe.units, recipe.claimMask);
        if (shares > FIRST) {
            (uint256 more,) = _mint(composite, shares - FIRST, false);
            hype += more;
        }
        if (hype > most) revert CostsMore(hype, most);
        poolManager.sync(HYPE);
        poolManager.settle{value: hype}();
        IERC20(composite).safeTransfer(to, shares);
        artesian.open(composite);
    }

    // ---------------------------------------------------------------- in bulk

    /// @notice Opens the pool of every composite given. Those already open are passed over.
    function open(address[] calldata composites) external {
        for (uint256 i; i < composites.length; ++i) {
            _ready(artesian.keyOf(composites[i]));
        }
    }

    /// @notice Makes many offers to the book at once. Those it refuses are passed over, so give it plenty of gas: an
    /// offer that runs out of its share looks refused. Reverts when none is taken.
    function offer(Offer[] calldata offers) external returns (uint256 listed) {
        for (uint256 i; i < offers.length; ++i) {
            try artesian.offer(offers[i].token, offers[i].key, offers[i].amount) {
                ++listed;
            } catch {}
        }
        if (listed == 0) revert NothingToDo();
    }

    // ---------------------------------------------------------------- inside

    /// @dev Only this contract unlocks the pool manager with this contract's own calls, so `data` is always one of them.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        (bool ok, bytes memory result) = address(this).call(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(result, 32), mload(result))
            }
        }
        return result;
    }

    function _swap(PoolKey calldata key, bool zeroForOne, int256 amount) private returns (BalanceDelta) {
        return poolManager.swap(
            key,
            SwapParams(zeroForOne, amount, zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1),
            ""
        );
    }

    /// @dev Whoever trades first opens the pool.
    function _ready(PoolKey memory key) private {
        if (address(key.hooks) != address(artesian)) return;
        (uint160 price,,,) = poolManager.getSlot0(key.toId());
        if (price == 0) artesian.open(Currency.unwrap(key.currency1));
    }

    function _refund(uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert RefundFailed();
    }

    function _poolOf(address token) internal view override returns (PoolKey memory) {
        return artesian.poolOf(token);
    }

    function _onlySelf() private view {
        if (msg.sender != address(this)) revert OnlyPoolManager();
    }
}
