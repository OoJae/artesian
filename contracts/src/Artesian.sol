// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {TransientSlot} from "@openzeppelin/contracts/utils/TransientSlot.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "v4-core/types/BeforeSwapDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {IArtesian} from "./interfaces/IArtesian.sol";
import {IComposite, ICompositeFactory, IWHYPE} from "./interfaces/IComposite.sol";
import {Source} from "./Source.sol";

/// @title Artesian
/// @notice Gives every Montra composite a HYPE pool on Uniswap v4 that holds no liquidity.
///
/// Buying from the pool buys the tokens a share holds, in their own pools, and mints the share.
/// Selling to it redeems the share and sells what comes out. Both happen inside the swap, so the pool
/// is always empty and the price is always what is inside.
///
/// Anyone may list a better pool for a token inside. The first pool listed for it stays, and a trade only goes through
/// a later one where that does no worse, so nobody can spoil a trade by listing a pool.
///
/// There is no owner, no fee to anyone, no price feed and no way to change this contract.
/// One part in a thousand of every token traded stays in the basket, for everyone who holds it.
contract Artesian is IArtesian, Source, IUnlockCallback, ReentrancyGuardTransient {
    using SafeCast for uint256;
    using SafeCast for int256;
    using TransientSlot for *;

    /// @param amount What the trader named: shares when `inShares`, HYPE when not.
    /// @param dry Makes the same swaps but moves no shares and no tokens. Only good for a trade that is undone.
    /// @param bar The other amount, at its worst. The trade fails if it does worse. Zero for no bar.
    struct Order {
        address composite;
        uint256 amount;
        bool buy;
        bool inShares;
        bool dry;
        uint256 bar;
    }

    /// @notice Every pool starts here and never moves, because no swap ever reaches the curve. It means nothing.
    uint160 public constant START = 1 << 96;
    int24 public constant TICK_SPACING = 60;

    /// @notice To replace a listed pool, an offer is tried with this much HYPE of the token, up to twice as much.
    uint256 public constant TRIAL = 0.25 ether;
    /// @notice Where the listed pool cannot fill the trial, or none is listed, this much will do. Some tokens are thin.
    uint256 public constant SMALL_TRIAL = 0.01 ether;
    /// @notice A trade that names the HYPE side is solved to within one part in this many. The rest stays in the basket.
    uint256 public constant PRECISION = 5000;
    /// @notice And this much more, for the smallest trades: one base unit of a stock can be worth more than a part.
    uint256 public constant SPECK = 1e12;

    uint256 private constant FIRST_GUESS = 1e15;
    /// @dev Every trial of a pool gets this much gas, however much the caller brought. Otherwise a caller could make
    /// the listed pool look broken by bringing too little.
    uint256 private constant TRIAL_GAS = 4_000_000;
    /// @dev Set while a trade is limited to the first pool listed for each token.
    bytes32 private constant FIRST_ONLY = keccak256("Artesian.firstOnly");

    mapping(address hook => bool) public allowed;
    /// @dev The first pool listed for a token is there for good. A later one has to earn every trade: see `_trade`.
    mapping(address token => PoolKey) private first;
    mapping(address token => PoolKey) private later;
    /// @dev How many tokens have a later pool.
    uint256 private laters;

    error OnlyPoolManager();
    error OnlySelf();
    /// @notice A pool here is native HYPE against a composite of Montra's factory, exactly as `keyOf` gives it.
    error NotOurPool();
    /// @notice These pools hold no liquidity, by design. Mint the composite instead.
    error NoLiquidityHere();
    /// @notice A seller's shares must reach the pool manager before the swap: settle first, then swap.
    error PaySharesFirst(uint256 needed, uint256 found);
    /// @notice No number of shares comes within `PRECISION` of this much HYPE. The pools behind it are too thin.
    error Unsolved(address composite, uint256 hype);
    /// @notice HYPE and WHYPE are wrapped, and composites are minted. Neither is ever listed.
    error NeverListed(address token);
    error HookNotAllowed(address hook);
    /// @notice An offer must be tried with `least` to twice `TRIAL` HYPE of the token.
    error WrongSize(uint256 cost, uint256 least);
    /// @notice The pool on offer does not beat the listed one both ways.
    error NotBetter(uint256 cost, uint256 proceeds, uint256 listedCost, uint256 listedProceeds);
    error NotEnoughGas();
    /// @dev This trade came out worse than its bar.
    error Worse();
    /// @dev Carries what a call returned out of a call that undoes itself.
    error Answer(bytes result);
    /// @dev Some token raised an `Answer`. Only this contract gives answers.
    error Forged();

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        _;
    }

    modifier onlySelf() {
        if (msg.sender != address(this)) revert OnlySelf();
        _;
    }

    /// @param hooks The hooks a listed pool may have. This is the only time they are chosen.
    constructor(IPoolManager poolManager_, ICompositeFactory factory_, IWHYPE whype_, address[] memory hooks)
        Source(poolManager_, factory_, whype_)
    {
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
        for (uint256 i; i < hooks.length; ++i) {
            allowed[hooks[i]] = true;
        }
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory permissions) {
        permissions.beforeInitialize = true;
        permissions.beforeAddLiquidity = true;
        permissions.beforeSwap = true;
        permissions.beforeSwapReturnDelta = true;
    }

    // ---------------------------------------------------------------- the pool

    /// @inheritdoc IArtesian
    function keyOf(address composite) public view returns (PoolKey memory) {
        return PoolKey(HYPE, Currency.wrap(composite), 0, TICK_SPACING, IHooks(address(this)));
    }

    /// @inheritdoc IArtesian
    /// @dev Uniswap never calls a hook back for what the hook does itself, so `beforeInitialize` does not run here and
    /// the check is made first.
    function open(address composite) external {
        PoolKey memory key = keyOf(composite);
        _admit(key, START);
        poolManager.initialize(key, START);
    }

    function beforeInitialize(address, PoolKey calldata key, uint160 sqrtPriceX96)
        external
        onlyPoolManager
        returns (bytes4)
    {
        _admit(key, sqrtPriceX96);
        return IHooks.beforeInitialize.selector;
    }

    /// @dev Everything else here trusts that a pool with this hook is a genuine composite's, because of this.
    function _admit(PoolKey memory key, uint160 sqrtPriceX96) private {
        address composite = Currency.unwrap(key.currency1);
        if (
            Currency.unwrap(key.currency0) != address(0) || key.fee != 0 || key.tickSpacing != TICK_SPACING
                || sqrtPriceX96 != START || !factory.isComposite(composite)
        ) revert NotOurPool();
        emit Opened(composite, key.toId());
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NoLiquidityHere();
    }

    /// @dev Fills the whole swap. What it returns cancels the amount the pool would have swapped, so the curve is
    /// never used. The pool's own price limit is never reached either: a trader is bounded by the amount they
    /// settle for, which every v4 router checks.
    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        onlyPoolManager
        nonReentrant
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        address composite = Currency.unwrap(key.currency1);
        bool buy = params.zeroForOne;
        bool exactIn = params.amountSpecified < 0;
        uint256 amount = uint256(exactIn ? -params.amountSpecified : params.amountSpecified);
        bool inShares = buy != exactIn;

        (uint256 shares, uint256 hype,) = _trade(Order(composite, amount, buy, inShares, false, 0));

        // For a buy, HYPE comes to the hook and shares leave it. For a sale, the other way round.
        int128 hypeIn = buy ? hype.toInt256().toInt128() : -hype.toInt256().toInt128();
        int128 sharesIn = buy ? -shares.toInt256().toInt128() : shares.toInt256().toInt128();
        emit Traded(composite, sender, buy, shares, hype);
        emit HookSwap(PoolId.unwrap(key.toId()), sender, -hypeIn, -sharesIn, 0, 0);
        return (
            IHooks.beforeSwap.selector,
            inShares ? toBeforeSwapDelta(sharesIn, hypeIn) : toBeforeSwapDelta(hypeIn, sharesIn),
            0
        );
    }

    // ---------------------------------------------------------------- a trade

    /// @dev Makes a trade with the latest pools, provided it does no worse than it would with the first ones. So a pool
    /// that someone lists can make a trade here better and can never make it worse, whatever becomes of that pool.
    function _trade(Order memory order) private returns (uint256 shares, uint256 hype, uint256[] memory legs) {
        if (laters == 0 || !_touched(order.composite)) return _make(order);
        bool dry = order.dry;
        order.dry = true;
        _firstOnly(true);
        uint256 gas = gasleft();
        try this.undo{gas: gas / 3}(abi.encodeCall(this.make, (order))) {}
        catch (bytes memory reason) {
            if (bytes4(reason) == Answer.selector) {
                (shares, hype,) = abi.decode(_answer(reason), (uint256, uint256, uint256[]));
                order.bar = order.inShares ? hype : shares;
            } else if (gas - gasleft() > gas / 6) {
                // It may have failed for want of gas, which says nothing about the pools. Without a bar, stop here.
                revert NotEnoughGas();
            }
        }
        _firstOnly(false);
        order.dry = dry;
        try this.make{gas: gasleft() / 2}(order) returns (uint256 a, uint256 b, uint256[] memory c) {
            return (a, b, c);
        } catch {}
        order.bar = 0;
        _firstOnly(true);
        (shares, hype, legs) = _make(order);
        _firstOnly(false);
    }

    /// @dev Whether a later pool could come into a trade of `token`. Most trades need no second opinion.
    function _touched(address token) private view returns (bool) {
        if (token == address(0) || token == address(whype)) return false;
        if (factory.isComposite(token)) {
            address[] memory assets = IComposite(token).assets();
            for (uint256 i; i < assets.length; ++i) {
                if (_touched(assets[i])) return true;
            }
            return false;
        }
        if (!_empty(later[token])) return true;
        PoolKey memory key = first[token];
        address quote = Currency.unwrap(key.currency0);
        return _touched(quote == token ? Currency.unwrap(key.currency1) : quote);
    }

    function trade(Order memory order) external onlySelf returns (uint256, uint256, uint256[] memory) {
        return _trade(order);
    }

    function make(Order memory order) external onlySelf returns (uint256, uint256, uint256[] memory) {
        return _make(order);
    }

    function _make(Order memory order) private returns (uint256 shares, uint256 hype, uint256[] memory legs) {
        address composite = order.composite;
        bool buy = order.buy;
        shares = order.inShares ? order.amount : _solve(composite, order.amount, buy);
        if (buy) {
            (hype, legs) = _mint(composite, shares, order.dry);
            if (!order.dry) _pay(composite, shares);
        } else {
            if (!order.dry) {
                uint256 found = IERC20(composite).balanceOf(address(poolManager));
                if (found < shares) revert PaySharesFirst(shares, found);
                poolManager.take(Currency.wrap(composite), address(this), shares);
            }
            (hype, legs) = _redeem(composite, shares, order.dry);
        }
        if (!order.inShares) {
            // Rehearsal and trade agree to a few wei. Where they do not, nobody pays more or gets less than they named.
            if (buy ? hype > order.amount : hype < order.amount) revert Unsolved(composite, order.amount);
            if (!order.dry) _leave(composite, buy ? order.amount - hype : hype - order.amount);
            hype = order.amount;
        }
        if (order.bar == 0) return (shares, hype, legs);
        // A buyer who names shares wants to pay little, and one who names HYPE wants many shares. A seller, the reverse.
        uint256 other = order.inShares ? hype : shares;
        if (buy == order.inShares ? other > order.bar : other < order.bar) revert Worse();
    }

    /// @dev Finds how many shares cost, or fetch, `hype`. It rehearses a guess, scales it by how far off it was and
    /// tries again, aiming a little to the side on which the trade can be honoured. Each round multiplies the error
    /// by the price impact, so a trade that moves the pools by 1% settles in two.
    function _solve(address composite, uint256 hype, bool buy) private returns (uint256 shares) {
        uint256 slack = hype / PRECISION + SPECK;
        uint256 found;
        shares = FIRST_GUESS;
        for (uint256 i; i < 6 && found == 0; ++i) {
            if (i != 0) shares *= 1000;
            found = _rehearsed(composite, shares, buy);
        }
        for (uint256 i; i < 12 && found != 0; ++i) {
            shares = Math.mulDiv(shares, hype, found);
            shares = buy ? shares - shares / (4 * PRECISION) : shares + shares / (4 * PRECISION) + 1;
            found = _rehearsed(composite, shares, buy);
            if (buy ? found <= hype && hype - found <= slack : found >= hype && found - hype <= slack) return shares;
        }
        revert Unsolved(composite, hype);
    }

    // ---------------------------------------------------------------- rehearsals

    /// @inheritdoc IArtesian
    function quoteBuy(address composite, uint256 shares) external returns (uint256 hype, uint256[] memory legs) {
        (, hype, legs) = _quote(Order(composite, shares, true, true, true, 0));
    }

    /// @inheritdoc IArtesian
    function quoteSell(address composite, uint256 shares) external returns (uint256 hype, uint256[] memory legs) {
        (, hype, legs) = _quote(Order(composite, shares, false, true, true, 0));
    }

    /// @inheritdoc IArtesian
    function quoteSpend(address composite, uint256 hype) external returns (uint256 shares) {
        (shares,,) = _quote(Order(composite, hype, true, false, true, 0));
    }

    /// @inheritdoc IArtesian
    function quoteRaise(address composite, uint256 hype) external returns (uint256 shares) {
        (shares,,) = _quote(Order(composite, hype, false, false, true, 0));
    }

    /// @dev Goes the same way as a trade, so it gives the same numbers.
    function _quote(Order memory order) private returns (uint256 shares, uint256 hype, uint256[] memory legs) {
        try poolManager.unlock(abi.encodeCall(this.undo, (abi.encodeCall(this.trade, (order))))) {}
        catch (bytes memory reason) {
            (shares, hype, legs) = abi.decode(_answer(reason), (uint256, uint256, uint256[]));
        }
    }

    function _rehearsed(address composite, uint256 shares, bool buy) private returns (uint256 hype) {
        try this.undo(abi.encodeCall(this.make, (Order(composite, shares, buy, true, true, 0)))) {}
        catch (bytes memory reason) {
            (, hype,) = abi.decode(_answer(reason), (uint256, uint256, uint256[]));
        }
    }

    /// @dev Only this contract unlocks the pool manager with this contract's own calls, so `data` is always one of them.
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        (bool ok, bytes memory result) = address(this).call(data);
        if (!ok) _bubble(result);
        return result;
    }

    /// @dev Runs one of this contract's own calls, then undoes everything it did by reverting with what it returned.
    /// Tokens run their own code in there, and none of them may pass off an answer as ours.
    function undo(bytes calldata data) external onlySelf {
        (bool ok, bytes memory result) = address(this).call(data);
        if (ok) revert Answer(result);
        if (bytes4(result) == Answer.selector) revert Forged();
        _bubble(result);
    }

    /// @dev Reads an `Answer`, and passes any other revert on.
    function _answer(bytes memory reason) private pure returns (bytes memory) {
        if (bytes4(reason) != Answer.selector) _bubble(reason);
        assembly ("memory-safe") {
            let length := mload(reason)
            reason := add(reason, 4)
            mstore(reason, sub(length, 4))
        }
        return abi.decode(reason, (bytes));
    }

    function _bubble(bytes memory reason) private pure {
        assembly ("memory-safe") {
            revert(add(reason, 32), mload(reason))
        }
    }

    // ---------------------------------------------------------------- the book

    /// @inheritdoc IArtesian
    function poolOf(address token) external view returns (PoolKey memory) {
        return _poolOf(token);
    }

    /// @inheritdoc IArtesian
    function firstPoolOf(address token) external view returns (PoolKey memory) {
        return first[token];
    }

    function _poolOf(address token) internal view override returns (PoolKey memory) {
        bool useFirst = FIRST_ONLY.asBoolean().tload() || _empty(later[token]);
        return useFirst ? first[token] : later[token];
    }

    function _firstOnly(bool yes) private {
        FIRST_ONLY.asBoolean().tstore(yes);
    }

    /// @dev HYPE is the zero address and sorts first, so only a key that was never written has nothing in second place.
    function _empty(PoolKey storage key) private view returns (bool) {
        return Currency.unwrap(key.currency1) == address(0);
    }

    /// @inheritdoc IArtesian
    /// @dev Better means better both ways, for the same amount, right now. A pool that only sells the token cheaply, or
    /// only pays a lot for it, is mispriced rather than better. A listed pool that cannot fill the trial loses to any
    /// that can. This only sorts out what is worth trying: what holds for a trade is settled in `_trade`.
    function offer(address token, PoolKey calldata key, uint256 amount) external nonReentrant {
        if (token == address(0) || token == address(whype) || factory.isComposite(token)) revert NeverListed(token);
        address hook = address(key.hooks);
        if (hook != address(0) && !allowed[hook]) revert HookNotAllowed(hook);

        (bool ok, uint256 cost, uint256 proceeds) = _tried(token, key, amount);
        if (!ok) revert Unfilled(token);
        (bool listedOk, uint256 listedCost, uint256 listedProceeds) = _tried(token, _poolOf(token), amount);
        uint256 least = listedOk ? TRIAL : SMALL_TRIAL;
        if (cost < least || cost > 2 * TRIAL) revert WrongSize(cost, least);
        if (listedOk) {
            bool worse = cost > listedCost || proceeds < listedProceeds;
            if (worse || (listedCost - cost) + (proceeds - listedProceeds) < cost / KEEP) {
                revert NotBetter(cost, proceeds, listedCost, listedProceeds);
            }
        }

        if (_empty(first[token])) {
            first[token] = key;
        } else {
            bool had = !_empty(later[token]);
            if (PoolId.unwrap(key.toId()) != PoolId.unwrap(_id(first[token]))) {
                later[token] = key;
                if (!had) ++laters;
            } else if (had) {
                delete later[token];
                --laters;
            }
        }
        emit Listed(token, key, msg.sender);
    }

    function _id(PoolKey memory key) private pure returns (PoolId) {
        return key.toId();
    }

    /// @dev Buys and, separately, sells `amount` of `token` in the pool `key`, undoing both.
    function _tried(address token, PoolKey memory key, uint256 amount)
        private
        returns (bool ok, uint256 cost, uint256 proceeds)
    {
        (ok, cost) = _tried(token, key, amount, true);
        if (ok) (ok, proceeds) = _tried(token, key, amount, false);
    }

    function _tried(address token, PoolKey memory key, uint256 amount, bool buy)
        private
        returns (bool ok, uint256 hype)
    {
        bytes memory data = abi.encodeCall(this.undo, (abi.encodeCall(this.sample, (token, key, amount, buy))));
        if (gasleft() < TRIAL_GAS + TRIAL_GAS / 32) revert NotEnoughGas();
        try poolManager.unlock{gas: TRIAL_GAS}(data) {}
        catch (bytes memory reason) {
            if (bytes4(reason) == Answer.selector) return (true, abi.decode(_answer(reason), (uint256)));
        }
    }

    function sample(address token, PoolKey calldata key, uint256 amount, bool buy) external onlySelf returns (uint256) {
        later[token] = key;
        return buy ? _get(token, amount, true) : _put(token, amount, true);
    }
}
