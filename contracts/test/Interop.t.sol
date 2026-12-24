// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "./Base.t.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {CustomRevert} from "v4-core/libraries/CustomRevert.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

struct PathKey {
    Currency intermediateCurrency;
    uint24 fee;
    int24 tickSpacing;
    IHooks hooks;
    bytes hookData;
}

/// @dev What Uniswap's IV4Router takes, as the router on Elysium was built with it (v4-periphery 545a5d2).
interface IV4Router {
    struct ExactInputSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    struct ExactOutputSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountOut;
        uint128 amountInMaximum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    struct ExactInputParams {
        Currency currencyIn;
        PathKey[] path;
        uint256[] minHopPriceX36;
        uint128 amountIn;
        uint128 amountOutMinimum;
    }
}

/// @dev The same before March 2026, when there was no floor on the price.
struct OlderExactInputSingleParams {
    PoolKey poolKey;
    bool zeroForOne;
    uint128 amountIn;
    uint128 amountOutMinimum;
    bytes hookData;
}

interface IV4Quoter {
    struct QuoteExactSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 exactAmount;
        bytes hookData;
    }

    struct QuoteExactParams {
        Currency exactCurrency;
        PathKey[] path;
        uint128 exactAmount;
    }

    function quoteExactInputSingle(QuoteExactSingleParams calldata) external returns (uint256 out, uint256 gas);
    function quoteExactOutputSingle(QuoteExactSingleParams calldata) external returns (uint256 paid, uint256 gas);
    function quoteExactInput(QuoteExactParams calldata) external returns (uint256 out, uint256 gas);
}

/// @dev From Montra's contract reference: https://composites.montramarkets.xyz/docs/contracts
interface ICompositeZap {
    struct Buy {
        address composite;
        uint256 shares;
        PoolKey[][] routes;
        uint256[] maxSpend;
        address to;
        uint256 deadline;
    }

    struct Sell {
        address composite;
        uint256 shares;
        uint256 skipMask;
        uint256[] minAssets;
        PoolKey[][] routes;
        uint256[] minOut;
        address to;
        uint256 deadline;
    }

    function zapIn(Buy calldata) external payable returns (uint256[] memory spent);
    function zapOut(Sell calldata) external returns (uint256[] memory amounts, uint256[] memory out);
}

/// @dev Artesian pools traded by contracts that other people wrote and deployed, exactly as they stand on Elysium.
contract Interop is Base {
    IUniversalRouter constant ROUTER = IUniversalRouter(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    IPermit2 constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    IV4Quoter constant QUOTER = IV4Quoter(0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5);
    ICompositeZap constant ZAP = ICompositeZap(0x8D92c4691A737840C7555Fc00FbbB84df5190490);
    IHooks constant LAUNCH_HOOK = IHooks(0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC);

    // Uniswap's Commands and Actions.
    bytes1 constant SWEEP = 0x04;
    bytes1 constant V4_SWAP = 0x10;
    bytes1 constant V4_INITIALIZE_POOL = 0x13;
    bytes1 constant SWAP_EXACT_IN_SINGLE = 0x06;
    bytes1 constant SWAP_EXACT_IN = 0x07;
    bytes1 constant SWAP_EXACT_OUT_SINGLE = 0x08;
    bytes1 constant SETTLE = 0x0b;
    bytes1 constant SETTLE_ALL = 0x0c;
    bytes1 constant TAKE_ALL = 0x0f;

    address constant HYPE = address(0);
    address constant LEASH = 0x0d442948A8748F0296aF853c85EC054D875c010f;
    address constant UNSEEN = 0x6d1523348ad84210eE51d08676618fF5DD2B2819;
    address constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;

    // Agent Reserve. Like AI, no pool of any kind holds it.
    address constant AGRES = 0x393880344f20CAc1a6a90b9C2504e52fEf45354A;

    // The three composites that hold composites.
    address constant DWSR4 = 0x160505eDFe52ca956190Ab853b85A1bb8F96dDa3;
    address constant DWSR5 = 0x512323F073E68F27888D1EdB05337BE8a63b2E07;
    address constant TUCK = 0xDfbb9B6bf53803789697EdBAd129690d0A9fcF5B;

    receive() external payable {}

    function setUp() public override {
        super.setUp();
        _list();
        head.open(composites);
        vm.deal(address(this), 1000 ether);
    }

    // ---------------------------------------------------------------- Uniswap's Universal Router

    function test_theUniversalRouterSpendsAnExactAmountOfHype() public {
        uint256 shares = well.quoteSpend(AI, 1 ether);
        uint256 had = address(this).balance;
        _execute(1 ether, _swapThenSettle(AI, true, 1 ether, shares));
        assertEq(IERC20(AI).balanceOf(address(this)), shares);
        assertEq(had - address(this).balance, 1 ether);
    }

    function test_theUniversalRouterBuysAnExactNumberOfShares() public {
        (uint256 cost,) = well.quoteBuy(AI, 1e18);
        uint256 had = address(this).balance;
        _execute(
            2 * cost,
            _plan(
                abi.encodePacked(SWAP_EXACT_OUT_SINGLE, SETTLE_ALL, TAKE_ALL),
                abi.encode(IV4Router.ExactOutputSingleParams(well.keyOf(AI), true, 1e18, uint128(cost), 0, "")),
                abi.encode(HYPE, cost),
                abi.encode(AI, 1e18)
            )
        );
        assertEq(IERC20(AI).balanceOf(address(this)), 1e18);
        assertEq(had - address(this).balance, cost);
    }

    function test_theUniversalRouterSellsWhenTheSharesAreSettledFirst() public {
        uint256 shares = _buy(AI, 1 ether);
        (uint256 worth,) = well.quoteSell(AI, shares);
        assertEq(_sell(AI, shares), worth);
        assertEq(IERC20(AI).balanceOf(address(this)), 0);
    }

    /// @dev Uniswap's apps swap first and settle last. A sale in that order can only be of shares the pool manager
    /// already holds for other pools. It holds most of the BEDROCK there is, and a speck of AI.
    function test_aSaleThatSettlesLastNeedsSharesAlreadyInThePoolManager() public {
        uint256 shares = _buy(BEDROCK, 1 ether);
        (uint256 worth,) = well.quoteSell(BEDROCK, shares);
        _allow(BEDROCK);
        _execute(0, _swapThenSettle(BEDROCK, false, shares, worth));

        shares = _buy(AI, 1 ether);
        _allow(AI);
        bytes[] memory inputs = _swapThenSettle(AI, false, shares, 0);
        uint256 found = IERC20(AI).balanceOf(address(PM));
        vm.expectRevert(_refusal(abi.encodeWithSelector(Artesian.PaySharesFirst.selector, shares, found)));
        _execute(0, inputs);
    }

    /// @dev To this router the older parameters read as a price floor of 288e-36 and no hook data, because the first
    /// currency of the pool is zero. So an app that has not caught up can still trade here.
    function test_theUniversalRouterTakesTheOlderParametersToo() public {
        uint256 shares = well.quoteSpend(AI, 1 ether);
        _execute(
            1 ether,
            _plan(
                abi.encodePacked(SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL),
                abi.encode(OlderExactInputSingleParams(well.keyOf(AI), true, 1 ether, uint128(shares), "")),
                abi.encode(HYPE, 1 ether),
                abi.encode(AI, shares)
            )
        );
        assertEq(IERC20(AI).balanceOf(address(this)), shares);
    }

    /// @dev Trading a composite that was made a moment ago needs nothing of ours but the hook.
    function test_theUniversalRouterOpensAPoolAndBuysFromItInOneCall() public {
        address[] memory assets = new address[](1);
        uint256[] memory units = new uint256[](1);
        (assets[0], units[0]) = (address(WHYPE), 1 ether);
        WHYPE.deposit{value: 1 ether}();
        WHYPE.approve(address(FACTORY), 1 ether);
        address fresh = FACTORY.create("Fresh", "FRESH", assets, units, 0);
        uint256 had = IERC20(fresh).balanceOf(address(this));

        bytes[] memory inputs = _swapThenSettle(fresh, true, 1 ether, 0.99 ether);
        (inputs[0], inputs[1]) = (abi.encode(well.keyOf(fresh), well.START()), inputs[0]);
        ROUTER.execute{value: 1 ether}(abi.encodePacked(V4_INITIALIZE_POOL, V4_SWAP), inputs, block.timestamp);
        assertGe(IERC20(fresh).balanceOf(address(this)) - had, 0.99 ether);
    }

    /// @dev All nine that Montra's API gave on 24 December 2026.
    function test_everyLaunchPricedInACompositeTradesForHypeInOneSwap() public {
        address[9] memory launches = [
            0x4b51aCa530a2ACB12749f5AE1Ab4507cA0846A9a,
            0xA2EB470f8E668C9C171186C1aD640620b01face6,
            0xE5aD252cAB0e60858F82e05840d6D13DAdf51A1D,
            0x658f36c3417E6bc02CF8738f161c595510214B1A,
            0x5F0A8CA3fA89924E431d9bA1070E191E99C3fc5D,
            0x83670a4371Ed2e6fBaa7Afe7a03a1291F0d2B73e,
            0xA291E11eC3A9a00f289940D0C2bC96703861af68,
            0xa5003812796AdF4F263D4a1463CA6c3b69Ca36D0,
            0xA27FE5E97880f5e6B0343962e139920468a4cf7a
        ];
        address[9] memory quotes = [ELON, ELON, ELON, ELON, BEDROCK, COMPUTE, COMPUTE, COMPUTE, COMPUTE];
        PathKey[] memory path = new PathKey[](2);
        for (uint256 i; i < launches.length; ++i) {
            path[0] = PathKey(Currency.wrap(quotes[i]), 0, 60, IHooks(address(well)), "");
            path[1] = PathKey(Currency.wrap(launches[i]), 0x800000, 200, LAUNCH_HOOK, "");
            uint256 bought = _swapAlong(HYPE, path, 1 ether);

            path[0] = PathKey(Currency.wrap(quotes[i]), 0x800000, 200, LAUNCH_HOOK, "");
            path[1] = PathKey(Currency.wrap(HYPE), 0, 60, IHooks(address(well)), "");
            assertGt(_swapAlong(launches[i], path, bought), 0.92 ether); // each launch takes 1% to 3% each way
        }
    }

    // ---------------------------------------------------------------- Uniswap's V4Quoter

    function test_uniswapsQuoterIsExactForBuys() public {
        address[4] memory some = [BEDROCK, AI, SACK, DWSR5];
        for (uint256 i; i < some.length; ++i) {
            PoolKey memory key = well.keyOf(some[i]);
            (uint256 shares,) = QUOTER.quoteExactInputSingle(IV4Quoter.QuoteExactSingleParams(key, true, 0.5 ether, ""));
            (uint256 cost,) =
                QUOTER.quoteExactOutputSingle(IV4Quoter.QuoteExactSingleParams(key, true, uint128(shares), ""));
            uint256 before = vm.snapshotState();
            assertEq(_buy(some[i], 0.5 ether), shares);
            vm.revertToState(before);
            assertEq(head.buy{value: 1 ether}(some[i], shares, address(this), block.timestamp), cost);
        }
    }

    /// @dev The quoter pays nothing in, so it can quote a sale only of shares the pool manager already holds. Montra's
    /// four have pools of their own, with most of their supply in them.
    function test_uniswapsQuoterIsExactForSalesOfMontrasFour() public {
        address[4] memory four = [BEDROCK, ELON, MEGACAP, COMPUTE];
        for (uint256 i; i < four.length; ++i) {
            PoolKey memory key = well.keyOf(four[i]);
            uint256 shares = _buy(four[i], 1 ether);
            (uint256 worth,) =
                QUOTER.quoteExactInputSingle(IV4Quoter.QuoteExactSingleParams(key, false, uint128(shares), ""));
            (uint256 needed,) =
                QUOTER.quoteExactOutputSingle(IV4Quoter.QuoteExactSingleParams(key, false, 0.5 ether, ""));
            assertEq(needed, well.quoteRaise(four[i], 0.5 ether));
            assertEq(_sell(four[i], shares), worth);
        }
    }

    function test_artesianQuotesTheSalesThatUniswapsQuoterCannot() public {
        uint256 shares = _buy(AI, 1 ether);
        PoolKey memory key = well.keyOf(AI);
        vm.expectRevert();
        QUOTER.quoteExactInputSingle(IV4Quoter.QuoteExactSingleParams(key, false, uint128(shares), ""));
        (uint256 worth,) = well.quoteSell(AI, shares);
        assertEq(_sell(AI, shares), worth);
    }

    // ---------------------------------------------------------------- Montra's zap

    /// @dev Montra's contract reference, under "Known issues of the zap", lists what cannot be bought through it and
    /// ends: "nor can a composite that holds another composite." Its routes may be any Uniswap v4 pool, though, and an
    /// Artesian pool mints the inner composite on the way.
    function test_montrasZapTradesTheCompositesThatHoldComposites() public {
        _zapBothWays(DWSR5, 87_400 ether);
        _zapBothWays(DWSR4, 85_850 ether);
        _zapBothWays(TUCK, 62.6 ether);
    }

    function test_montrasZapTradesANewCompositeOfMontrasFour() public {
        Wellhead.Recipe memory four = _recipe("Four", 4, 0);
        (four.assets[0], four.units[0]) = (ELON, 0.25e18);
        (four.assets[1], four.units[1]) = (BEDROCK, 0.25e18);
        (four.assets[2], four.units[2]) = (COMPUTE, 0.05e18);
        (four.assets[3], four.units[3]) = (MEGACAP, 0.25e18);
        _zapBothWays(_make(four), 6 ether);
    }

    /// @dev Montra's four also have pools of their own, and the zap could go through those. AI and AGRES have none, so
    /// here an Artesian pool is the only way in.
    function test_montrasZapReachesInnerCompositesThatHaveNoOtherPool() public {
        Wellhead.Recipe memory two = _recipe("Two", 2, 0);
        (two.assets[0], two.units[0]) = (AGRES, 0.5e18);
        (two.assets[1], two.units[1]) = (AI, 0.1e18);
        _zapBothWays(_make(two), 6 ether);
    }

    // ---------------------------------------------------------------- baskets made from HYPE

    function test_aBasketOfLaunchesAStockAndHypeTradesAsSoonAsItIsMade() public {
        Wellhead.Recipe memory mix = _recipe("Mix", 4, 5); // it claims the rewards of both launches
        (mix.assets[0], mix.units[0]) = (LEASH, 5000e18);
        (mix.assets[1], mix.units[1]) = (WNVDAX, 0.02e18);
        (mix.assets[2], mix.units[2]) = (UNSEEN, 1500e18);
        (mix.assets[3], mix.units[3]) = (address(WHYPE), 0.05e18);
        _makeBuyAndSell(mix);
    }

    function test_aBasketThatHoldsACompositeTradesAsSoonAsItIsMade() public {
        Wellhead.Recipe memory nest = _recipe("Nest", 3, 1);
        (nest.assets[0], nest.units[0]) = (LEASH, 5000e18);
        (nest.assets[1], nest.units[1]) = (AI, 0.1e18);
        (nest.assets[2], nest.units[2]) = (address(WHYPE), 0.05e18);
        _makeBuyAndSell(nest);
    }

    /// @dev Makes ten shares, buys more with Uniswap's router, and sells them all with one signature and no approval.
    function _makeBuyAndSell(Wellhead.Recipe memory recipe) private {
        (address maker, uint256 secret) = makeAddrAndKey("maker");
        (address basket, uint256 cost) = head.make{value: 5 ether}(recipe, 10e18, maker, block.timestamp);
        assertEq(IERC20(basket).balanceOf(maker), 10e18);
        IERC20(basket).transfer(maker, _buy(basket, 1 ether));

        uint256 shares = IERC20(basket).balanceOf(maker);
        (uint256 worth,) = well.quoteSell(basket, shares);
        PoolKey[] memory path = _path(basket);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(secret, _permit(basket, maker, address(head), shares));
        vm.prank(maker);
        head.swapWithPermit(path, basket, shares, worth, maker, block.timestamp, v, r, s);
        assertEq(maker.balance, worth);
        assertEq(IERC20(basket).balanceOf(maker), 0);
        assertGt(worth, (cost + 1 ether) * 97 / 100);
    }

    function _recipe(string memory name, uint256 length, uint256 claimMask)
        private
        pure
        returns (Wellhead.Recipe memory)
    {
        return Wellhead.Recipe(name, name, new address[](length), new uint256[](length), claimMask);
    }

    function _make(Wellhead.Recipe memory recipe) private returns (address composite) {
        (composite,) = head.make{value: 5 ether}(recipe, head.FIRST(), address(this), block.timestamp);
    }

    // ---------------------------------------------------------------- trades

    function _buy(address composite, uint256 hype) private returns (uint256) {
        uint256 had = IERC20(composite).balanceOf(address(this));
        _execute(hype, _swapThenSettle(composite, true, hype, 0));
        return IERC20(composite).balanceOf(address(this)) - had;
    }

    function _sell(address composite, uint256 shares) private returns (uint256) {
        _allow(composite);
        uint256 had = address(this).balance;
        _execute(0, _settleThenSwap(composite, false, shares, 0));
        return address(this).balance - had;
    }

    /// @dev Swaps through several pools with Uniswap's router, which must do as well as Uniswap's quoter said.
    function _swapAlong(address tokenIn, PathKey[] memory path, uint256 amount) private returns (uint256 quoted) {
        (quoted,) = QUOTER.quoteExactInput(IV4Quoter.QuoteExactParams(Currency.wrap(tokenIn), path, uint128(amount)));
        address tokenOut = Currency.unwrap(path[path.length - 1].intermediateCurrency);
        IV4Router.ExactInputParams memory params = IV4Router.ExactInputParams(
            Currency.wrap(tokenIn), path, new uint256[](0), uint128(amount), uint128(quoted)
        );
        if (tokenIn != HYPE) _allow(tokenIn);
        _execute(
            tokenIn == HYPE ? amount : 0,
            _plan(
                abi.encodePacked(SWAP_EXACT_IN, SETTLE_ALL, TAKE_ALL),
                abi.encode(params),
                abi.encode(tokenIn, amount),
                abi.encode(tokenOut, quoted)
            )
        );
    }

    /// @dev Buys and sells through Montra's zap, each inner composite by way of its Artesian pool.
    function _zapBothWays(address composite, uint256 shares) private {
        address[] memory assets = IComposite(composite).assets();
        PoolKey[][] memory routes = new PoolKey[][](assets.length);
        uint256[] memory most = new uint256[](assets.length);
        uint256[] memory least = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            most[i] = 2 ether;
            if (assets[i] == address(WHYPE)) continue; // the zap wraps it
            routes[i] = new PoolKey[](1);
            routes[i][0] = FACTORY.isComposite(assets[i]) ? well.keyOf(assets[i]) : well.poolOf(assets[i]);
        }
        (uint256 cost,) = well.quoteBuy(composite, shares);
        (uint256 worth,) = well.quoteSell(composite, shares);
        uint256 had = IERC20(composite).balanceOf(address(this));

        uint256 hype = address(this).balance;
        ZAP.zapIn{value: 2 ether}(ICompositeZap.Buy(composite, shares, routes, most, address(this), block.timestamp));
        assertEq(IERC20(composite).balanceOf(address(this)) - had, shares);
        assertApproxEqRel(hype - address(this).balance, cost, 0.002e18);

        IERC20(composite).approve(address(ZAP), shares);
        hype = address(this).balance;
        ZAP.zapOut(ICompositeZap.Sell(composite, shares, 0, least, routes, least, address(this), block.timestamp));
        assertEq(IERC20(composite).balanceOf(address(this)), had);
        assertApproxEqRel(address(this).balance - hype, worth, 0.005e18);
    }

    // ---------------------------------------------------------------- encoding

    function _execute(uint256 value, bytes[] memory inputs) private {
        ROUTER.execute{value: value}(abi.encodePacked(V4_SWAP, SWEEP), inputs, block.timestamp);
    }

    /// @dev Three actions for the swap, and a sweep that returns any HYPE left in the router.
    function _plan(bytes memory actions, bytes memory first, bytes memory second, bytes memory third)
        private
        view
        returns (bytes[] memory inputs)
    {
        bytes[] memory params = new bytes[](3);
        (params[0], params[1], params[2]) = (first, second, third);
        inputs = new bytes[](2);
        (inputs[0], inputs[1]) = (abi.encode(actions, params), abi.encode(HYPE, address(this), 0));
    }

    function _swapThenSettle(address composite, bool buy, uint256 amount, uint256 least)
        private
        view
        returns (bytes[] memory)
    {
        (address tokenIn, address tokenOut) = buy ? (HYPE, composite) : (composite, HYPE);
        return _plan(
            abi.encodePacked(SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL),
            _exactInput(composite, buy, amount, least),
            abi.encode(tokenIn, amount),
            abi.encode(tokenOut, least)
        );
    }

    function _settleThenSwap(address composite, bool buy, uint256 amount, uint256 least)
        private
        view
        returns (bytes[] memory)
    {
        (address tokenIn, address tokenOut) = buy ? (HYPE, composite) : (composite, HYPE);
        return _plan(
            abi.encodePacked(SETTLE, SWAP_EXACT_IN_SINGLE, TAKE_ALL),
            abi.encode(tokenIn, amount, true),
            _exactInput(composite, buy, amount, least),
            abi.encode(tokenOut, least)
        );
    }

    function _exactInput(address composite, bool buy, uint256 amount, uint256 least)
        private
        view
        returns (bytes memory)
    {
        return abi.encode(
            IV4Router.ExactInputSingleParams(well.keyOf(composite), buy, uint128(amount), uint128(least), 0, "")
        );
    }

    function _allow(address token) private {
        IERC20(token).approve(address(PERMIT2), type(uint256).max);
        PERMIT2.approve(token, address(ROUTER), type(uint160).max, type(uint48).max);
    }

    /// @dev A hook's refusal reaches the caller wrapped once, by the pool manager.
    function _refusal(bytes memory reason) private view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(well),
            IHooks.beforeSwap.selector,
            reason,
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }

    function _permit(address token, address owner, address spender, uint256 amount) private view returns (bytes32) {
        IERC20Permit t = IERC20Permit(token);
        bytes32 kind = keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");
        bytes32 message = keccak256(abi.encode(kind, owner, spender, amount, t.nonces(owner), block.timestamp));
        return keccak256(abi.encodePacked("\x19\x01", t.DOMAIN_SEPARATOR(), message));
    }
}
