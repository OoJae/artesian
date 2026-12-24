// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {TransientSlot} from "@openzeppelin/contracts/utils/TransientSlot.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {SwapParams} from "v4-core/types/PoolOperation.sol";
import {IComposite, ICompositeFactory, IWHYPE} from "./interfaces/IComposite.sol";
import {ISource} from "./interfaces/IArtesian.sol";

/// @title Source
/// @notice Turns HYPE into tokens and tokens into HYPE, inside a Uniswap v4 unlock.
///
/// Three rules, applied as deep as they need to go:
///   - WHYPE is wrapped and unwrapped.
///   - A composite is never bought or sold. It is minted or redeemed, so a basket can hold a basket.
///   - Any other token is swapped in its listed pool. That pool may be priced in HYPE or in any token this can source.
///
/// Nothing here reads a price. Whoever calls it bounds what they pay or receive.
abstract contract Source is ISource {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;
    using TransientSlot for *;

    Currency internal constant HYPE = Currency.wrap(address(0));

    /// @notice One part in this many of every token a trade moves is left in the basket, rounded up.
    uint256 public constant KEEP = 1000;

    IPoolManager public immutable poolManager;
    ICompositeFactory public immutable factory;
    IWHYPE public immutable whype;

    /// @notice No pool is listed for `token`, so nothing that holds it can be traded here.
    error NoPool(address token);
    /// @notice The pool listed for `token` cannot fill this much.
    error Unfilled(address token);
    /// @notice HYPE arrives from the pool manager and from WHYPE, and from nobody else.
    error UnexpectedHype();

    constructor(IPoolManager poolManager_, ICompositeFactory factory_, IWHYPE whype_) {
        poolManager = poolManager_;
        factory = factory_;
        whype = whype_;
    }

    receive() external payable {
        if (msg.sender != address(poolManager) && msg.sender != address(whype)) revert UnexpectedHype();
    }

    /// @dev The pool `token` trades in; all zero when there is none.
    function _poolOf(address token) internal view virtual returns (PoolKey memory);

    // ---------------------------------------------------------------- baskets

    /// @dev Buys what `shares` of `composite` hold, plus the part that stays, and mints them to this contract.
    /// A dry run makes the same swaps and stops there, which is enough to know the cost.
    function _mint(address composite, uint256 shares, bool dry) internal returns (uint256 hype, uint256[] memory legs) {
        IComposite basket = IComposite(composite);
        // Rewards first. They change what a share holds, and mint collects them anyway.
        uint256 claims = basket.claimMask();
        if (claims != 0) basket.harvest(claims);

        address[] memory assets = basket.assets();
        uint256[] memory most = basket.previewMint(shares);
        uint256 more = dry ? _grown(composite, shares) : 0;
        legs = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (more != 0) most[i] += most[i] * more / 1e18 + 1;
            most[i] += _kept(most[i]);
            legs[i] = _get(assets[i], most[i], dry);
            hype += legs[i];
            if (!dry) IERC20(assets[i]).forceApprove(composite, most[i]);
        }
        if (dry) return (hype, legs);

        uint256[] memory used = basket.mint(shares, address(this), most);
        for (uint256 i; i < assets.length; ++i) {
            if (used[i] == most[i]) continue;
            IERC20(assets[i]).forceApprove(composite, 0);
            IERC20(assets[i]).safeTransfer(composite, most[i] - used[i]);
        }
    }

    /// @dev A dry run mints nothing, so the part that stays is missing from a composite that one trade needs more than
    /// once. This is how much more a share of it would hold by now, in parts of 1e18. It is undone with the dry run.
    function _grown(address composite, uint256 shares) private returns (uint256 more) {
        if (shares == 0) return 0;
        TransientSlot.Uint256Slot grown = keccak256(abi.encode("Artesian.grown", composite)).asUint256();
        TransientSlot.Uint256Slot asked = keccak256(abi.encode("Artesian.asked", composite)).asUint256();
        more = grown.tload();
        uint256 sum = asked.tload() + shares;
        asked.tstore(sum);
        grown.tstore(more + (1e18 + more) * shares / (KEEP * (IERC20(composite).totalSupply() + sum)) + 1);
    }

    /// @dev Redeems `shares` held here, leaves the part that stays, and sells the rest.
    function _redeem(address composite, uint256 shares, bool dry)
        internal
        returns (uint256 hype, uint256[] memory legs)
    {
        IComposite basket = IComposite(composite);
        // A claim that fails must not stop anyone from leaving.
        uint256 claims = basket.claimMask();
        if (claims != 0) {
            try basket.harvest(claims) {} catch {}
        }

        address[] memory assets = basket.assets();
        uint256[] memory out =
            dry ? basket.previewRedeem(shares) : basket.redeem(shares, address(this), 0, new uint256[](assets.length));
        legs = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            uint256 kept = _kept(out[i]);
            if (!dry && kept != 0) IERC20(assets[i]).safeTransfer(composite, kept);
            legs[i] = _put(assets[i], out[i] - kept, dry);
            hype += legs[i];
        }
    }

    /// @dev Spends all of `hype` on one token inside `composite` and leaves it there. Change ends up here, with the holders.
    function _leave(address composite, uint256 hype) internal {
        if (hype == 0) return;
        address[] memory assets = IComposite(composite).assets();
        address token = assets[0];
        for (uint256 i = 1; i < assets.length; ++i) {
            if (assets[i] == address(whype)) token = assets[i];
        }
        if (factory.isComposite(token)) return _leave(token, hype);
        uint256 amount = _spend(token, hype);
        if (amount != 0) poolManager.take(Currency.wrap(token), composite, amount);
    }

    // ---------------------------------------------------------------- tokens

    /// @dev Gets exactly `amount` of `token` into this contract. Its cost is left owing to the pool manager, in HYPE.
    function _get(address token, uint256 amount, bool dry) internal returns (uint256 hype) {
        if (amount == 0) return 0;
        if (token == address(whype)) {
            if (!dry) {
                poolManager.take(HYPE, address(this), amount);
                whype.deposit{value: amount}();
            }
            return amount;
        }
        if (factory.isComposite(token)) {
            (hype,) = _mint(token, amount, dry);
            return hype;
        }
        hype = _cover(token, amount, dry);
        if (!dry) poolManager.take(Currency.wrap(token), address(this), amount);
    }

    /// @dev Sells exactly `amount` of `token` out of this contract. The pool manager then owes this contract the HYPE.
    function _put(address token, uint256 amount, bool dry) internal returns (uint256 hype) {
        if (amount == 0) return 0;
        if (token == address(whype)) {
            if (!dry) {
                whype.withdraw(amount);
                poolManager.sync(HYPE);
                poolManager.settle{value: amount}();
            }
            return amount;
        }
        if (factory.isComposite(token)) {
            if (_isSpeck(token, amount)) {
                // Montra's composites refuse to redeem shares for nothing. One speck must not hold up a whole sale.
                if (!dry) IERC20(token).safeTransfer(token, amount);
                return 0;
            }
            (hype,) = _redeem(token, amount, dry);
            return hype;
        }
        if (!dry) _pay(token, amount);
        return _cash(token, amount, dry);
    }

    /// @dev Whether these are too few shares to hold one base unit of anything.
    function _isSpeck(address composite, uint256 shares) private view returns (bool) {
        uint256[] memory out = IComposite(composite).previewRedeem(shares);
        for (uint256 i; i < out.length; ++i) {
            if (out[i] != 0) return false;
        }
        return true;
    }

    /// @dev Buys exactly `amount` of `token` in its pool, then whatever that pool is priced in, back to HYPE.
    function _cover(address token, uint256 amount, bool dry) private returns (uint256 hype) {
        if (token == address(0) || amount == 0) return amount;
        if (token == address(whype) || factory.isComposite(token)) {
            hype = _get(token, amount, dry);
            if (!dry) _pay(token, amount);
            return hype;
        }
        (PoolKey memory key, address quote) = _find(token);
        return _cover(quote, _swap(key, token, amount.toInt256()), dry);
    }

    /// @dev Sells exactly `amount` of `token`, already owed by the pool manager, back to HYPE.
    function _cash(address token, uint256 amount, bool dry) private returns (uint256 hype) {
        if (token == address(0) || amount == 0) return amount;
        if (token == address(whype) || factory.isComposite(token)) {
            if (!dry) poolManager.take(Currency.wrap(token), address(this), amount);
            return _put(token, amount, dry);
        }
        (PoolKey memory key, address quote) = _find(token);
        return _cash(quote, _swap(key, token, -amount.toInt256()), dry);
    }

    /// @dev Spends exactly `hype` on `token`; the pool manager then owes this contract the result.
    /// Returns zero when the path runs through a composite: the money is left in that composite instead.
    function _spend(address token, uint256 hype) private returns (uint256 amount) {
        if (token == address(0) || hype == 0) return hype;
        if (token == address(whype)) {
            poolManager.take(HYPE, address(this), hype);
            whype.deposit{value: hype}();
            _pay(token, hype);
            return hype;
        }
        (PoolKey memory key, address quote) = _find(token);
        if (quote != address(0) && factory.isComposite(quote)) {
            _leave(quote, hype);
            return 0;
        }
        amount = _spend(quote, hype);
        return amount == 0 ? 0 : _swap(key, quote, -amount.toInt256());
    }

    // ---------------------------------------------------------------- the pool manager

    /// @dev One swap, filled whole or not at all. `amount` counts `token`: received when positive, paid when negative.
    /// Returns how much of the other token moved the other way.
    function _swap(PoolKey memory key, address token, int256 amount) private returns (uint256) {
        bool is0 = Currency.unwrap(key.currency0) == token;
        bool zeroForOne = (amount < 0) == is0;
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amount,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (int256 mine, int256 other) = is0
            ? (int256(delta.amount0()), int256(delta.amount1()))
            : (int256(delta.amount1()), int256(delta.amount0()));
        if (mine != amount || (amount > 0 ? other > 0 : other < 0)) revert Unfilled(token);
        return uint256(amount > 0 ? -other : other);
    }

    /// @dev The pool listed for `token`, and the token it is priced in.
    function _find(address token) private view returns (PoolKey memory key, address quote) {
        key = _poolOf(token);
        (address a, address b) = (Currency.unwrap(key.currency0), Currency.unwrap(key.currency1));
        if (a != token && b != token) revert NoPool(token);
        quote = a == token ? b : a;
    }

    /// @dev Pays `amount` of `token`, held here, to the pool manager.
    function _pay(address token, uint256 amount) internal {
        poolManager.sync(Currency.wrap(token));
        IERC20(token).safeTransfer(address(poolManager), amount);
        poolManager.settle();
    }

    function _kept(uint256 amount) private pure returns (uint256) {
        return amount == 0 ? 0 : (amount - 1) / KEEP + 1;
    }
}
