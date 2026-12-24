// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "./Base.t.sol";
import {CustomRevert} from "v4-core/libraries/CustomRevert.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {TransientStateLibrary} from "v4-core/libraries/TransientStateLibrary.sol";
import {SwapParams} from "v4-core/types/PoolOperation.sol";

/// @dev The four ways to trade. Each names one side exactly and leaves the other to the pool.
enum Kind {
    BuyShares,
    SpendHype,
    SellShares,
    RaiseHype
}

/// @dev Somebody with HYPE and shares. Trades through Wellhead, or straight on the pool manager as any router would.
contract Trader is IUnlockCallback {
    using TransientStateLibrary for IPoolManager;

    Wellhead immutable head;
    IPoolManager immutable pm;

    constructor(Wellhead head_) {
        head = head_;
        pm = head_.poolManager();
    }

    receive() external payable {}

    function trade(PoolKey calldata key, Kind kind, uint256 amount, bool direct) external {
        // Wellhead cannot name the HYPE it wants for a sale, so that kind always goes direct.
        if (direct || kind == Kind.RaiseHype) {
            pm.unlock(abi.encode(key, kind, amount));
            return;
        }
        address composite = Currency.unwrap(key.currency1);
        if (kind == Kind.BuyShares) {
            head.buy{value: address(this).balance}(composite, amount, address(this), block.timestamp);
            return;
        }
        PoolKey[] memory path = new PoolKey[](1);
        path[0] = key;
        if (kind == Kind.SpendHype) {
            head.swap{value: amount}(path, address(0), amount, 0, address(this), block.timestamp);
        } else {
            IERC20(composite).approve(address(head), amount);
            head.swap(path, composite, amount, 0, address(this), block.timestamp);
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, Kind kind, uint256 amount) = abi.decode(data, (PoolKey, Kind, uint256));
        bool buy = kind == Kind.BuyShares || kind == Kind.SpendHype;
        bool exactIn = kind == Kind.SpendHype || kind == Kind.SellShares;
        // Shares go in before the swap. Whoever names the HYPE sends all it has and takes back what was not needed.
        if (!buy) _pay(key.currency1, exactIn ? amount : key.currency1.balanceOfSelf());
        uint160 limit = buy ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        pm.swap(key, SwapParams(buy, exactIn ? -int256(amount) : int256(amount), limit), "");
        _close(key.currency0);
        _close(key.currency1);
        return "";
    }

    function _close(Currency currency) private {
        int256 delta = pm.currencyDelta(address(this), currency);
        if (delta > 0) pm.take(currency, address(this), uint256(delta));
        if (delta < 0) _pay(currency, uint256(-delta));
    }

    function _pay(Currency currency, uint256 amount) private {
        pm.sync(currency);
        if (currency.isAddressZero()) {
            pm.settle{value: amount}();
        } else {
            currency.transfer(address(pm), amount);
            pm.settle();
        }
    }
}

/// @dev What a composite and every composite inside it hold.
abstract contract Baskets {
    struct Basket {
        address composite;
        uint256 supply;
        address[] assets;
        uint256[] held;
    }

    function _look(ICompositeFactory factory, address composite) internal view returns (Basket[] memory all) {
        Basket memory basket;
        basket.composite = composite;
        basket.supply = IERC20(composite).totalSupply();
        basket.assets = IComposite(composite).assets();
        basket.held = new uint256[](basket.assets.length);
        all = new Basket[](1);
        all[0] = basket;
        for (uint256 i; i < basket.assets.length; ++i) {
            basket.held[i] = IERC20(basket.assets[i]).balanceOf(composite);
            if (!factory.isComposite(basket.assets[i])) continue;
            Basket[] memory inner = _look(factory, basket.assets[i]);
            Basket[] memory joined = new Basket[](all.length + inner.length);
            for (uint256 j; j < joined.length; ++j) {
                joined[j] = j < all.length ? all[j] : inner[j - all.length];
            }
            all = joined;
        }
    }

    /// @dev Whether one share, of any basket and in any token, holds less than it did.
    function _holdsLess(Basket[] memory before, Basket[] memory later) internal pure returns (bool) {
        for (uint256 b; b < before.length; ++b) {
            for (uint256 i; i < before[b].held.length; ++i) {
                if (later[b].held[i] * before[b].supply < before[b].held[i] * later[b].supply) return true;
            }
        }
        return false;
    }
}

abstract contract Market is Base, Baskets {
    using StateLibrary for IPoolManager;

    struct Trade {
        address composite;
        Kind kind;
        uint256 named;
        uint256 quoted;
        uint256 hype;
        uint256 shares;
        Basket[] before;
        Basket[] later;
    }

    address constant TUCK = 0xDfbb9B6bf53803789697EdBAd129690d0A9fcF5B;
    address constant DWSR5 = 0x512323F073E68F27888D1EdB05337BE8a63b2E07;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;

    /// @dev Every composite whose tokens can all be bought and sold, and three odd ones made here.
    address[] markets;
    address penny;
    address fortune;
    address coarse;
    Trader trader;

    function setUp() public virtual override {
        super.setUp();
        _list();
        head.open(composites);
        for (uint256 i; i < composites.length; ++i) {
            if (_quotes(composites[i], Kind.SpendHype, 0.1 ether) && _quotes(composites[i], Kind.RaiseHype, 0.1 ether))
            {
                markets.push(composites[i]);
            }
        }
        trader = new Trader(head);
        vm.deal(address(trader), 1000 ether);

        // A share of a few million wei; a share worth ten thousand HYPE; and one where a base unit is a millionth.
        penny = _make(address(WHYPE), 1e6, KNTQ, 1e6);
        fortune = _make(address(WHYPE), 1e7, KNTQ, 1e7);
        vm.deal(address(this), 10 ether);
        WHYPE.deposit{value: 10 ether}();
        IComposite(fortune).redeem(IERC20(fortune).balanceOf(address(this)), address(this), 0, new uint256[](2));
        WHYPE.transfer(fortune, 10 ether);
        coarse = _make(address(WHYPE), 1e16, EQTSLA, 1e6);
        markets.push(penny);
        markets.push(fortune);
        markets.push(coarse);
    }

    receive() external payable {}

    /// @dev Makes a composite of two tokens and keeps its first share here.
    function _make(address a, uint256 ofA, address b, uint256 ofB) internal returns (address composite) {
        Wellhead.Recipe memory recipe;
        recipe.assets = new address[](2);
        recipe.units = new uint256[](2);
        (recipe.assets[0], recipe.assets[1]) = a < b ? (a, b) : (b, a);
        (recipe.units[0], recipe.units[1]) = a < b ? (ofA, ofB) : (ofB, ofA);
        vm.deal(address(this), 10 ether);
        (composite,) = head.make{value: 10 ether}(recipe, head.FIRST(), address(this), block.timestamp);
    }

    // ---------------------------------------------------------------- quotes

    function quote(address composite, Kind kind, uint256 amount) public returns (uint256 other) {
        if (kind == Kind.BuyShares) (other,) = well.quoteBuy(composite, amount);
        if (kind == Kind.SpendHype) other = well.quoteSpend(composite, amount);
        if (kind == Kind.SellShares) (other,) = well.quoteSell(composite, amount);
        if (kind == Kind.RaiseHype) other = well.quoteRaise(composite, amount);
    }

    function _quotes(address composite, Kind kind, uint256 amount) internal returns (bool) {
        try this.quote(composite, kind, amount) {
            return true;
        } catch {
            return false;
        }
    }

    // ---------------------------------------------------------------- trades

    /// @dev Anything from 0.001 to 32 HYPE, each doubling as likely as the next.
    function _size(uint256 seed) internal pure returns (uint256) {
        uint256 low = 1e15 << (seed % 15);
        return low + (seed >> 8) % low;
    }

    /// @dev Halves an amount until the pools can fill it. The thinnest take about 1 HYPE.
    function _fillable(address composite, Kind kind, uint256 amount) internal returns (uint256) {
        while (!_quotes(composite, kind, amount)) amount /= 2;
        return amount;
    }

    /// @dev Turns fuzz input into a trade the pools can fill, and makes it.
    function _trade(uint256 which, uint256 kind, uint256 size, bool direct) internal returns (Trade memory) {
        address composite = markets[which % markets.length];
        Kind k = Kind(kind % 4);
        Kind inHype = k < Kind.SellShares ? Kind.SpendHype : Kind.RaiseHype;
        uint256 amount = _fillable(composite, inHype, _size(size));
        if (k != inHype) amount = quote(composite, inHype, amount);
        return _trade(composite, k, amount, direct);
    }

    function _trade(address composite, Kind kind, uint256 amount, bool direct) internal returns (Trade memory t) {
        t.composite = composite;
        t.kind = kind;
        t.named = amount;
        bool buy = kind < Kind.SellShares;
        if (!buy) {
            uint256 needed = kind == Kind.SellShares ? amount : quote(composite, kind, amount);
            _mintInKind(composite, address(trader), needed + needed / 100 + 1);
        }
        _harvest(composite);

        t.quoted = quote(composite, kind, amount);
        t.before = _look(FACTORY, composite);
        (uint256 hype, uint256 shares) = (address(trader).balance, IERC20(composite).balanceOf(address(trader)));
        trader.trade(well.keyOf(composite), kind, amount, direct);
        t.later = _look(FACTORY, composite);
        t.hype = buy ? hype - address(trader).balance : address(trader).balance - hype;
        uint256 left = IERC20(composite).balanceOf(address(trader));
        t.shares = buy ? left - shares : shares - left;
    }

    /// @dev Gives `to` shares without moving a price.
    function _mintInKind(address composite, address to, uint256 shares) internal {
        _harvest(composite);
        address[] memory assets = IComposite(composite).assets();
        uint256[] memory amounts = IComposite(composite).previewMint(shares);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == address(WHYPE)) {
                vm.deal(address(this), amounts[i]);
                WHYPE.deposit{value: amounts[i]}();
            } else if (FACTORY.isComposite(assets[i])) {
                _mintInKind(assets[i], address(this), amounts[i]);
            } else {
                deal(assets[i], address(this), amounts[i]);
            }
            IERC20(assets[i]).approve(composite, amounts[i]);
        }
        IComposite(composite).mint(shares, to, amounts);
    }

    function _harvest(address composite) internal {
        uint256 claims = IComposite(composite).claimMask();
        if (claims != 0) IComposite(composite).harvest(claims);
    }

    // ---------------------------------------------------------------- what must be so afterwards

    function _assertEmpty(address holder, Basket[] memory baskets) internal view {
        assertEq(holder.balance, 0, "HYPE left behind");
        assertEq(WHYPE.balanceOf(holder), 0, "WHYPE left behind");
        for (uint256 b; b < baskets.length; ++b) {
            address composite = baskets[b].composite;
            assertEq(IERC20(composite).balanceOf(holder), 0, "shares left behind");
            for (uint256 i; i < baskets[b].assets.length; ++i) {
                IERC20 asset = IERC20(baskets[b].assets[i]);
                assertEq(asset.balanceOf(holder), 0, "a token left behind");
                assertEq(asset.allowance(holder, composite), 0, "an allowance left behind");
            }
        }
    }

    function _assertUnmoved(address composite) internal view {
        (uint160 price,,,) = PM.getSlot0(well.keyOf(composite).toId());
        assertEq(price, well.START(), "the pool's price moved");
        assertEq(PM.getLiquidity(well.keyOf(composite).toId()), 0, "the pool has liquidity");
    }
}

contract Properties is Market {
    using StateLibrary for IPoolManager;

    function test_theMarketsCoverEveryShapeOfComposite() public view {
        assertGe(markets.length, 50);
        assertTrue(_isMarket(BEDROCK), "with a claim on a launch");
        assertTrue(_isMarket(SACK), "of launches");
        assertTrue(_isMarket(AI), "of stocks");
        assertTrue(_isMarket(TUCK), "of a composite and 6 decimals");
        assertTrue(_isMarket(DWSR5), "of four composites");
    }

    function _isMarket(address composite) private view returns (bool) {
        for (uint256 i; i < markets.length; ++i) {
            if (markets[i] == composite) return true;
        }
        return false;
    }

    function testFuzz_aTraderPaysAndGetsWhatWasNamedAndQuoted(uint256 which, uint256 kind, uint256 size, bool direct)
        public
    {
        Trade memory t = _trade(which, kind, size, direct);
        bool inShares = t.kind == Kind.BuyShares || t.kind == Kind.SellShares;
        assertEq(inShares ? t.shares : t.hype, t.named);
        assertEq(inShares ? t.hype : t.shares, t.quoted);
    }

    function testFuzz_aThousandthOfEveryTokenStaysInTheBasket(uint256 which, uint256 kind, uint256 size, bool direct)
        public
    {
        Trade memory t = _trade(which, kind, size, direct);
        assertFalse(_holdsLess(t.before, t.later), "a share holds less");
        bool buy = t.kind < Kind.SellShares;
        for (uint256 i; i < t.before[0].held.length; ++i) {
            (uint256 before, uint256 later) = (t.before[0].held[i], t.later[0].held[i]);
            uint256 moved =
                Math.mulDiv(before, t.shares, t.before[0].supply, buy ? Math.Rounding.Ceil : Math.Rounding.Floor);
            uint256 kept = buy ? later - before - moved : later + moved - before;
            assertGe(kept, moved / 1000);
            if (t.kind == Kind.BuyShares || t.kind == Kind.SellShares) assertLe(kept, moved / 1000 + 1);
        }
    }

    function testFuzz_nothingIsLeftBehind(uint256 which, uint256 kind, uint256 size, bool direct) public {
        Trade memory t = _trade(which, kind, size, direct);
        _assertEmpty(address(well), t.later);
        _assertEmpty(address(head), t.later);
        _assertUnmoved(t.composite);
    }

    /// @dev From one share-wei to a thousandth of a share, where every amount is a handful of base units.
    function testFuzz_aSpeckOfSharesIsTradedJustAsExactly(uint256 which, uint256 shares, bool direct) public {
        address composite = markets[which % markets.length];
        shares = bound(shares, 1, 1e15);
        Trade memory t = _trade(composite, Kind.BuyShares, shares, direct);
        assertEq(t.hype, t.quoted);
        assertGt(t.hype, 0);
        assertFalse(_holdsLess(t.before, t.later));

        PoolKey memory key = well.keyOf(composite);
        uint256 had = address(trader).balance;
        uint256 quoted = quote(composite, Kind.SellShares, shares);
        // Too few shares to come to one base unit of anything cannot be redeemed at all.
        try trader.trade(key, Kind.SellShares, shares, true) {
            assertEq(address(trader).balance - had, quoted);
        } catch {
            assertEq(quoted, 0);
        }
        _assertEmpty(address(well), t.later);
        _assertEmpty(address(head), t.later);
    }

    /// @dev Bought in up to eight pieces, sold in up to eight others.
    function testFuzz_aRoundTripAlwaysLoses(uint256 which, uint256 size, uint256 pieces, bool direct) public {
        address composite = markets[which % markets.length];
        PoolKey memory key = well.keyOf(composite);
        uint256 shares = quote(composite, Kind.SpendHype, _fillable(composite, Kind.SpendHype, _size(size)));
        uint256 had = address(trader).balance;
        for (uint256 left = 1 + pieces % 8; left != 0; --left) {
            uint256 bought = IERC20(composite).balanceOf(address(trader));
            trader.trade(key, Kind.BuyShares, (shares - bought) / left, direct);
        }
        for (uint256 left = 1 + (pieces >> 8) % 8; left != 0; --left) {
            trader.trade(key, Kind.SellShares, IERC20(composite).balanceOf(address(trader)) / left, direct);
        }
        assertEq(IERC20(composite).balanceOf(address(trader)), 0);
        assertLt(address(trader).balance, had);
    }

    function testFuzz_aTradeTooLargeForThePoolsChangesNothing(uint256 which, uint256 kind, bool direct) public {
        address composite = markets[which % markets.length];
        Kind k = Kind(kind % 4);
        uint256 amount = quote(composite, k < Kind.SellShares ? Kind.SpendHype : Kind.RaiseHype, 0.1 ether);
        if (k == Kind.SpendHype || k == Kind.RaiseHype) amount = 0.1 ether;
        // Some composites hold only WHYPE, or tokens whose pools never run dry. Those have no trade too large.
        for (uint256 i; _quotes(composite, k, amount); ++i) {
            vm.assume(i < 12);
            amount *= 4;
        }
        if (k == Kind.SellShares) _mintInKind(composite, address(trader), amount);
        vm.deal(address(trader), 1e6 ether);
        Basket[] memory before = _look(FACTORY, composite);
        uint256 shares = IERC20(composite).balanceOf(address(trader));
        PoolKey memory key = well.keyOf(composite);

        vm.expectRevert();
        trader.trade(key, k, amount, direct);

        assertEq(keccak256(abi.encode(_look(FACTORY, composite))), keccak256(abi.encode(before)));
        assertEq(address(trader).balance, 1e6 ether);
        assertEq(IERC20(composite).balanceOf(address(trader)), shares);
        _assertEmpty(address(well), before);
        _assertEmpty(address(head), before);
    }

    /// @dev Naming HYPE means solving for shares. Whatever can be had by naming shares must be found by naming its HYPE,
    /// and what the answer misses by stays in the basket, so it had better be little.
    function test_theSolverFindsEveryTradeToWithinTwoBasisPoints() public {
        vm.pauseGasMetering();
        uint256[6] memory sizes = [uint256(0.001 ether), 0.01 ether, 0.1 ether, 0.5 ether, 2 ether, 8 ether];
        uint256[] memory misses = new uint256[](markets.length * 12);
        uint256 n;
        for (uint256 i; i < markets.length * 12; ++i) {
            address composite = markets[i / 12];
            (Kind inShares, Kind inHype) =
                i % 2 == 0 ? (Kind.BuyShares, Kind.SpendHype) : (Kind.SellShares, Kind.RaiseHype);
            uint256 shares = sizes[i / 2 % 6] * 1e15 / quote(composite, Kind.BuyShares, 1e15);
            if (!_quotes(composite, inShares, shares)) continue;
            uint256 hype = quote(composite, inShares, shares);
            uint256 found = quote(composite, inShares, quote(composite, inHype, hype));
            uint256 miss = i % 2 == 0 ? hype - found : found - hype;
            assertLe(miss, hype / well.PRECISION() + well.SPECK());
            misses[n++] = miss * 1e6 / hype;
        }
        misses = _sorted(misses);
        uint256 blank = misses.length - n;
        console2.log("trades solved:", n);
        console2.log("missed by, in hundredths of a basis point: median, nine in ten under, most");
        console2.log(misses[blank + n / 2], misses[blank + n * 9 / 10], misses[misses.length - 1]);
    }

    function _sorted(uint256[] memory a) private pure returns (uint256[] memory) {
        for (uint256 i = 1; i < a.length; ++i) {
            for (uint256 j = i; j != 0 && a[j - 1] > a[j]; --j) {
                (a[j - 1], a[j]) = (a[j], a[j - 1]);
            }
        }
        return a;
    }

    /// @dev A launch priced in a composite pays its rewards in it, so a recipe that claims them must list a speck of it.
    function test_aSpeckOfAnotherCompositeDoesNotStopASale() public {
        address composite = _make(address(WHYPE), 0.1 ether, ELON, 1e6);
        trader.trade(well.keyOf(composite), Kind.SpendHype, 1 ether, true);
        uint256 shares = IERC20(composite).balanceOf(address(trader));
        assertGt(quote(composite, Kind.SellShares, shares), 0.99 ether);
        trader.trade(well.keyOf(composite), Kind.SellShares, shares, true);
    }

    /// @dev The first mint of an inner composite leaves its thousandth there, so the second one costs more. A rehearsal
    /// mints nothing and has to count that instead. It matters most where the inner composite is tiny, as it is here.
    function test_aCompositeReachedTwiceCostsWhatWasQuoted() public {
        address inner = _make(address(WHYPE), 0.05 ether, KNTQ, 10 ether);
        address middle = _make(address(WHYPE), 0.05 ether, inner, 0.5 ether);
        address outer = _make(inner, 0.5 ether, middle, 0.5 ether);
        address again = _make(middle, 0.5 ether, outer, 0.5 ether);
        address[2] memory some = [outer, again];
        for (uint256 i; i < 2; ++i) {
            PoolKey memory key = well.keyOf(some[i]);
            for (uint256 shares = 0.05 ether; shares < 1000 ether; shares *= 20) {
                uint256 snap = vm.snapshotState();
                uint256 cost = quote(some[i], Kind.BuyShares, shares);
                uint256 had = address(trader).balance;
                trader.trade(key, Kind.BuyShares, shares, true);
                assertApproxEqAbs(had - address(trader).balance, cost, 1000);
                vm.revertToState(snap);
            }
            for (uint256 hype = 0.1 ether; hype < 1000 ether; hype *= 10) {
                uint256 snap = vm.snapshotState();
                uint256 shares = quote(some[i], Kind.SpendHype, hype);
                trader.trade(key, Kind.SpendHype, hype, true);
                assertEq(IERC20(some[i]).balanceOf(address(trader)), shares);
                vm.revertToState(snap);
            }
        }
    }

    /// @dev One base unit of a tokenized stock can be worth more than a part in five thousand of a trade this small.
    function test_aCentBuysAnyCompositeOfStocks() public {
        address[3] memory some = [AI, COMPUTE, ELON];
        for (uint256 i; i < 3; ++i) {
            _trade(some[i], Kind.SpendHype, 0.00015 ether, true);
            _trade(some[i], Kind.RaiseHype, 0.0001 ether, true);
        }
    }
}

/// @dev Three traders buying and selling at random, in each other's way.
contract Crowd is Test, Baskets {
    uint256 public constant PURSE = 100 ether;

    Artesian immutable well;
    address[] markets;
    Trader[3] traders;
    mapping(Trader => address[]) bought;

    uint256 public trades;
    uint256 public refused;
    address public last;
    bool public someShareHoldsLess;

    constructor(Artesian well_, Wellhead head, address[] memory markets_) {
        well = well_;
        markets = markets_;
        for (uint256 i; i < 3; ++i) {
            traders[i] = new Trader(head);
            vm.deal(address(traders[i]), PURSE);
        }
    }

    function buy(uint256 who, uint256 which, uint256 size, bool inShares, bool direct) external {
        Trader trader = traders[who % 3];
        address composite = markets[which % markets.length];
        uint256 amount = bound(size, 0.001 ether, 5 ether);
        if (inShares) {
            (uint256 cost,) = well.quoteBuy(composite, 1e15);
            amount = amount * 1e15 / cost;
        }
        if (_trade(trader, composite, inShares ? Kind.BuyShares : Kind.SpendHype, amount, direct)) {
            bought[trader].push(composite);
        }
    }

    function sell(uint256 who, uint256 which, uint256 part, bool inShares, bool direct) external {
        Trader trader = traders[who % 3];
        if (bought[trader].length == 0) return;
        address composite = bought[trader][which % bought[trader].length];
        uint256 amount = IERC20(composite).balanceOf(address(trader)) * bound(part, 1, 100) / 100;
        if (amount == 0) return;
        if (!inShares) {
            (amount,) = well.quoteSell(composite, amount);
            amount = amount * 99 / 100;
        }
        _trade(trader, composite, inShares ? Kind.SellShares : Kind.RaiseHype, amount, direct);
    }

    function _trade(Trader trader, address composite, Kind kind, uint256 amount, bool direct) private returns (bool) {
        Basket[] memory before = _look(well.factory(), composite);
        try trader.trade(well.keyOf(composite), kind, amount, direct) {
            ++trades;
            last = composite;
            if (_holdsLess(before, _look(well.factory(), composite))) someShareHoldsLess = true;
            return true;
        } catch {
            ++refused;
            return false;
        }
    }

    /// @dev Everybody sells everything. Returns what they lost between them.
    function everybodyLeaves() external returns (int256 lost) {
        for (uint256 i; i < 3; ++i) {
            address[] storage held = bought[traders[i]];
            for (uint256 j; j < held.length; ++j) {
                uint256 shares = IERC20(held[j]).balanceOf(address(traders[i]));
                if (shares != 0) traders[i].trade(well.keyOf(held[j]), Kind.SellShares, shares, true);
            }
            lost += int256(PURSE) - int256(address(traders[i]).balance);
        }
    }
}

contract CrowdProperties is Market {
    Crowd crowd;

    function setUp() public override {
        super.setUp();
        // Few enough to keep meeting each other. Most of them share a token or two.
        address[] memory some = new address[](8);
        (some[0], some[1], some[2], some[3]) = (BEDROCK, ELON, SACK, TUCK);
        (some[4], some[5], some[6], some[7]) = (DWSR5, penny, fortune, coarse);
        crowd = new Crowd(well, head, some);
        bytes4[] memory moves = new bytes4[](2);
        (moves[0], moves[1]) = (Crowd.buy.selector, Crowd.sell.selector);
        targetContract(address(crowd));
        targetSelector(FuzzSelector(address(crowd), moves));
    }

    /// forge-config: default.invariant.runs = 16
    function invariant_noShareHoldsLessAndNothingIsLeftBehind() public view {
        if (crowd.trades() == 0) return;
        assertFalse(crowd.someShareHoldsLess());
        Basket[] memory baskets = _look(FACTORY, crowd.last());
        _assertEmpty(address(well), baskets);
        _assertEmpty(address(head), baskets);
        _assertUnmoved(crowd.last());
    }

    /// @dev Between them they traded with nobody but the pools and the baskets, so together they must have lost.
    function afterInvariant() public {
        if (crowd.trades() != 0) assertGt(crowd.everybodyLeaves(), 0);
    }
}
