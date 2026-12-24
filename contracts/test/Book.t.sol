// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "./Base.t.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {Source} from "../src/Source.sol";

/// @dev Anyone may list a pool. What these tests hold it to: a listing can make a trade better, and never worse.
contract Book is Base {
    using StateLibrary for IPoolManager;

    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    Provider lp;
    PoolKey rival;

    receive() external payable {}

    function setUp() public override {
        super.setUp();
        _list();
        head.open(composites);
        vm.deal(address(this), 10_000 ether);
        lp = new Provider(PM);
        vm.deal(address(lp), 1000 ether);
        // KNTQ is inside nearly everything, so a pool for it touches nearly every trade.
        _fund(KNTQ, address(lp), 1_000_000 ether);
        rival = PoolKey(Currency.wrap(address(0)), Currency.wrap(KNTQ), 10, 60, IHooks(address(0)));
        PM.initialize(rival, _price(well.poolOf(KNTQ)));
    }

    function test_aBetterPoolIsUsedAndTheFirstIsKept() public {
        uint256 cost = _buys(BEDROCK, 1 ether);
        uint256 fetched = _sells(BEDROCK, 1 ether);
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        _offer(rival);

        assertEq(_id(well.poolOf(KNTQ)), _id(rival));
        assertTrue(_id(well.firstPoolOf(KNTQ)) != _id(rival));
        assertLt(_buys(BEDROCK, 1 ether), cost);
        assertGt(_sells(BEDROCK, 1 ether), fetched);
        _bothWays(BEDROCK, 1 ether);
    }

    function test_emptyingAListedPoolSpoilsNothing() public {
        uint256[4] memory before = _all(BEDROCK, 1 ether);
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        _offer(rival);
        lp.add(rival, -240, 240, -_deep(2 ether, 240));

        uint256[4] memory later = _all(BEDROCK, 1 ether);
        for (uint256 i; i < 4; ++i) {
            assertEq(later[i], before[i]);
        }
        _bothWays(BEDROCK, 1 ether);
    }

    /// @dev Good for a small trade and terrible for a large one: tight liquidity, and dust everywhere so that it always fills.
    function test_aShallowPoolIsUsedOnlyWhereItIsBetter() public {
        uint256 small = _buys(BEDROCK, 0.05 ether);
        uint256 large = _buys(BEDROCK, 60 ether);
        uint256 largeSale = _sells(BEDROCK, 60 ether);
        lp.add(rival, -60, 60, _deep(1.2 ether, 60));
        lp.add(rival, -887_220, 887_220, 0.01 ether);
        _offer(rival);

        assertLt(_buys(BEDROCK, 0.05 ether), small);
        assertLe(_buys(BEDROCK, 60 ether), large);
        assertGe(_sells(BEDROCK, 60 ether), largeSale);
        _bothWays(BEDROCK, 60 ether);
    }

    /// @dev Otherwise anyone could make every trade dearer by listing two pools for a token nobody has heard of.
    function test_aListingForAnotherTokenCostsNothing() public {
        _buys(AI, 1 ether);
        uint256 gas = gasleft();
        _buys(AI, 1 ether);
        gas -= gasleft();
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        _offer(rival);
        uint256 later = gasleft();
        _buys(AI, 1 ether);
        later -= gasleft();
        assertLt(later, gas + 150_000);
    }

    function test_theFirstPoolCanTakeItsPlaceBack() public {
        PoolKey memory original = well.poolOf(KNTQ);
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        _offer(rival);
        lp.add(rival, -240, 240, -_deep(2 ether, 240));
        assertEq(_id(well.poolOf(KNTQ)), _id(rival));

        uint256 gas = gasleft();
        _buys(BEDROCK, 1 ether);
        gas -= gasleft();
        well.offer(KNTQ, original, _trial());
        assertEq(_id(well.poolOf(KNTQ)), _id(original));
        uint256 less = gasleft();
        _buys(BEDROCK, 1 ether);
        less -= gasleft();
        assertLt(less, gas, "one book is cheaper to go through than two");
    }

    function test_aWorsePoolIsRefused() public {
        rival.fee = 29_777;
        PM.initialize(rival, _price(well.poolOf(KNTQ)));
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        uint256 amount = _trial();
        vm.expectPartialRevert(Artesian.NotBetter.selector);
        well.offer(KNTQ, rival, amount);
    }

    /// @dev A caller who brings too little gas must not be able to make the listed pool look broken.
    function test_aTrialIsNeverStarved() public {
        lp.add(rival, -60, 60, _deep(1.2 ether, 60));
        rival.fee = 29_777;
        PM.initialize(rival, _price(well.poolOf(KNTQ)));
        lp.add(rival, -240, 240, _deep(2 ether, 240));
        bytes memory call = abi.encodeCall(well.offer, (KNTQ, rival, _trial()));
        bytes32 listed = _id(well.poolOf(KNTQ));
        for (uint256 gas = 150_000; gas < 9_000_000; gas += 590_000) {
            (bool ok,) = address(well).call{gas: gas}(call);
            assertFalse(ok);
        }
        assertEq(_id(well.poolOf(KNTQ)), listed);
    }

    /// @dev IMG is three pools with hooks away from HYPE. A direct pool without one takes far less gas than the comparison
    /// with the first pools does. A trade that brings too little gas to compare has to fail: it must not go through the
    /// later pool with nothing to hold it to.
    function test_aListingNeverMakesATradeWorseWhateverTheGasLimit() public {
        address img = 0x50406a751c7daF490b38E4cA118243C2e3b6FaFc;
        _fund(img, address(lp), type(uint256).max);
        Wellhead.Recipe memory recipe = Wellhead.Recipe("Img", "IMGB", new address[](1), new uint256[](1), 0);
        (recipe.assets[0], recipe.units[0]) = (img, 100_000 ether);
        (address composite,) = head.make{value: 50 ether}(recipe, 5 ether, address(this), block.timestamp);
        IERC20(composite).approve(address(head), type(uint256).max);

        uint256 before = _sells(composite, 3 ether);
        rival.currency1 = Currency.wrap(img);
        uint256 worth = (_sells(composite, 0.1 ether) + _buys(composite, 0.1 ether)) / 2;
        PM.initialize(rival, uint160(Math.sqrt(Math.mulDiv(10_000 ether, 1 << 192, worth))));
        lp.add(rival, -240, 240, _deep(3 ether, 240));
        well.offer(img, rival, 0.3 ether * 10_000 ether / worth);
        // Whoever listed it takes the money back, and leaves a thin pool that fills anything, badly.
        lp.add(rival, -240, 240, -_deep(3 ether, 240));
        lp.add(rival, -887_220, 887_220, int256(1.2 ether * uint256(_price(rival)) / 2 ** 96));

        bytes memory sale =
            abi.encodeCall(head.swap, (_path(composite), composite, 3 ether, 0, address(this), block.timestamp));
        uint256 filled;
        for (uint256 gas = 600_000; gas < 3_000_000; gas += 10_000) {
            uint256 snap = vm.snapshotState();
            (bool ok, bytes memory out) = address(head).call{gas: gas}(sale);
            vm.revertToState(snap);
            if (!ok) continue;
            ++filled;
            assertGe(abi.decode(out, (uint256)), before);
        }
        assertGt(filled, 0);
    }

    /// @dev A token runs its own code while a trade is rehearsed. It must not be able to dictate the result.
    function test_noTokenCanPassOffAnAnswer() public {
        Ventriloquist doll = new Ventriloquist();
        doll.approve(address(FACTORY), type(uint256).max);
        address[] memory list = new address[](1);
        uint256[] memory units = new uint256[](1);
        list[0] = address(doll);
        units[0] = 1 ether;
        address composite = FACTORY.create("Doll", "DOLL", list, units, 1);
        well.open(composite);

        doll.say(abi.encodeWithSelector(Artesian.Answer.selector, abi.encode(abi.encode(1, 1, new uint256[](1)))));
        vm.expectRevert(Artesian.Forged.selector);
        well.quoteBuy(composite, 1 ether);

        // The same through a listing: KNTQ in a pool that is priced in that composite.
        (address a, address b) = composite < KNTQ ? (composite, KNTQ) : (KNTQ, composite);
        PoolKey memory key = PoolKey(Currency.wrap(a), Currency.wrap(b), 0, 1, IHooks(address(0)));
        PM.initialize(key, 1 << 96);
        IERC20(composite).transfer(address(lp), 0.9 ether);
        lp.add(key, -10, 10, 100 ether);
        doll.say("");
        uint256 amount = 1e15;
        doll.say(abi.encodeWithSelector(Artesian.Answer.selector, abi.encode(abi.encode(0.3 ether))));
        vm.expectRevert(abi.encodeWithSelector(Source.Unfilled.selector, KNTQ));
        well.offer(KNTQ, key, amount);
    }

    /// forge-config: default.fuzz.runs = 24
    function testFuzz_aListingNeverMakesATradeWorse(uint256 pick, uint256 amount, uint256 depth, uint256 width) public {
        address[4] memory some = [BEDROCK, ELON, COMPUTE, SACK];
        address composite = some[pick % 4];
        amount = bound(amount, 0.01 ether, 20 ether);
        depth = bound(depth, 0.5 ether, 8 ether);
        // A few widths only: every new tick is a slot to fetch from the real chain.
        int24 w = [int24(60), 240, 960, 3960][width % 4];
        uint256[4] memory before = _all(composite, amount);
        lp.add(rival, -w, w, _deep(depth, uint24(w)));
        lp.add(rival, -887_220, 887_220, 0.01 ether);
        try well.offer(KNTQ, rival, _trial()) {} catch {}

        uint256[4] memory later = _all(composite, amount);
        assertLe(later[0], before[0], "buying shares");
        assertGe(later[1], before[1], "selling shares");
        assertGe(later[2], before[2], "spending HYPE");
        assertLe(later[3], before[3], "raising HYPE");
    }

    // ---------------------------------------------------------------- helpers

    /// @dev Buys for real and sells for real, and checks that both came to what was quoted.
    function _bothWays(address composite, uint256 shares) private {
        uint256 quoted = _buys(composite, shares);
        uint256 paid = head.buy{value: quoted}(composite, shares, address(this), block.timestamp);
        assertEq(paid, quoted);
        quoted = _sells(composite, shares);
        IERC20(composite).approve(address(head), shares);
        uint256 got = head.swap(_path(composite), composite, shares, 0, address(this), block.timestamp);
        assertEq(got, quoted);
        assertEq(IERC20(composite).balanceOf(address(this)), 0);
        assertEq(IERC20(KNTQ).balanceOf(address(well)), 0);
        assertEq(address(well).balance, 0);
    }

    function _all(address composite, uint256 amount) private returns (uint256[4] memory a) {
        a = [_buys(composite, amount), _sells(composite, amount), 0, 0];
        a[2] = well.quoteSpend(composite, amount / 7);
        a[3] = well.quoteRaise(composite, amount / 7);
    }

    function _buys(address composite, uint256 shares) private returns (uint256 hype) {
        (hype,) = well.quoteBuy(composite, shares);
    }

    function _sells(address composite, uint256 shares) private returns (uint256 hype) {
        (hype,) = well.quoteSell(composite, shares);
    }

    function _offer(PoolKey memory key) private {
        well.offer(KNTQ, key, _trial());
    }

    /// @dev The liquidity that puts `hype` within `width` ticks of the price, on each side.
    function _deep(uint256 hype, uint256 width) private view returns (int256) {
        return int256((hype * _price(rival) / 2 ** 96) * 20_000 / width);
    }

    /// @dev About a third of a HYPE of KNTQ, as in the book.
    function _trial() private view returns (uint256) {
        (Wellhead.Offer[] memory offers,) = _offers();
        for (uint256 i; i < offers.length; ++i) {
            if (offers[i].token == KNTQ) return offers[i].amount;
        }
        revert();
    }

    function _price(PoolKey memory key) private view returns (uint160 price) {
        (price,,,) = PM.getSlot0(key.toId());
    }

    function _id(PoolKey memory key) private pure returns (bytes32) {
        return PoolId.unwrap(key.toId());
    }

    function _fund(address token, address to, uint256 amount) private {
        uint256 held = IERC20(token).balanceOf(address(PM));
        vm.prank(address(PM));
        IERC20(token).transfer(to, amount < held / 2 ? amount : held / 2);
    }
}

/// @dev Someone who provides liquidity, around the pool's price.
contract Provider is IUnlockCallback {
    using StateLibrary for IPoolManager;

    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function add(PoolKey memory key, int24 down, int24 up, int256 liquidity) external {
        (, int24 tick,,) = pm.getSlot0(key.toId());
        int24 s = key.tickSpacing;
        bool wide = up > 800_000;
        int24 low = wide ? (down / s) * s : ((tick + down) / s) * s;
        int24 high = wide ? (up / s) * s : ((tick + up) / s) * s;
        pm.unlock(abi.encode(key, low, high, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, int24 low, int24 high, int256 liquidity) =
            abi.decode(data, (PoolKey, int24, int24, int256));
        (BalanceDelta delta,) = pm.modifyLiquidity(key, ModifyLiquidityParams(low, high, liquidity, 0), "");
        _settle(key.currency0, delta.amount0());
        _settle(key.currency1, delta.amount1());
        return "";
    }

    function _settle(Currency c, int128 amount) private {
        if (amount > 0) pm.take(c, address(this), uint128(amount));
        if (amount >= 0) return;
        uint256 owed = uint256(-int256(amount));
        pm.sync(c);
        if (Currency.unwrap(c) == address(0)) {
            pm.settle{value: owed}();
        } else {
            IERC20(Currency.unwrap(c)).transfer(address(pm), owed);
            pm.settle();
        }
    }
}

/// @dev A reward token that raises whatever error it is told to when its rewards are claimed.
contract Ventriloquist is ERC20 {
    bytes line;

    constructor() ERC20("Ventriloquist", "DUMMY") {
        _mint(msg.sender, 1000 ether);
    }

    function say(bytes calldata what) external {
        line = what;
    }

    function rewardAsset() external view returns (address) {
        return address(this);
    }

    function claimRewards(address) external view returns (uint256) {
        bytes memory what = line;
        if (what.length != 0) {
            assembly {
                revert(add(what, 32), mload(what))
            }
        }
        return 0;
    }
}
