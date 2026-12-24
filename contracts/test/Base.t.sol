// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Artesian} from "../src/Artesian.sol";
import {IArtesian} from "../src/interfaces/IArtesian.sol";
import {Wellhead} from "../src/Wellhead.sol";
import {IComposite, ICompositeFactory, IWHYPE} from "../src/interfaces/IComposite.sol";

/// @dev Everything here runs against live Elysium state. Start a pinned fork once:
///   anvil --fork-url https://rpc.elysium.kinetiq.xyz --fork-block-number 30701443 --chain-id 99901 --hardfork cancun
/// The first run fetches live state one slot at a time and is slow. After that most tests take seconds.
abstract contract Base is Test {
    using StateLibrary for IPoolManager;

    IPoolManager constant PM = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
    ICompositeFactory constant FACTORY = ICompositeFactory(0x8263E6DA770ee872c48A57E934Fc633f519205ab);
    IWHYPE constant WHYPE = IWHYPE(0xbA876237B0F021A6c6D852d6c26E107997cC5E81);
    address constant BEDROCK = 0x78688be7F30A2c57614eA3ac62ad48bCc8C69806;
    address constant ELON = 0x6b248CC3b33f9ca98bFe64FA2f46e18379c0CAA4;
    address constant MEGACAP = 0xC76051eC06D24F434D8CcA2929c90af32fEE3a66;
    address constant COMPUTE = 0x78dcC3CD151357FAf207bdc126BeF46ef5D01df1;
    address constant AI = 0x5D37c1A8ECe18045eFF2ac8eA1aD6D14a3Ec812D;
    address constant SACK = 0x9671f16FDd4032480D3a5aEb3669aA9FA34707Ee;

    /// @dev Field order is alphabetical because that is how forge decodes JSON objects.
    struct Key {
        address currency0;
        address currency1;
        uint256 fee;
        address hooks;
        int256 tickSpacing;
    }

    struct Token {
        string amount;
        uint256 decimals;
        Key key;
        string symbol;
        address token;
        string usd;
    }

    Artesian well;
    Wellhead head;
    address[] composites;
    string[] symbols;

    function setUp() public virtual {
        vm.createSelectFork(vm.envOr("FORK_URL", string("http://127.0.0.1:8545")));
        address[] memory hooks = vm.parseJsonAddressArray(vm.readFile("data/hooks.json"), "$");
        address at = address(uint160(0xA127E51A << 128) | uint160((1 << 13) | (1 << 11) | (1 << 7) | (1 << 3)));
        deployCodeTo("Artesian.sol:Artesian", abi.encode(PM, FACTORY, WHYPE, hooks), at);
        well = Artesian(payable(at));
        head = new Wellhead(IArtesian(at));
        string memory json = vm.readFile("data/composites.json");
        for (uint256 i; vm.keyExistsJson(json, string.concat("$[", vm.toString(i), "]")); ++i) {
            string memory p = string.concat("$[", vm.toString(i), "]");
            composites.push(vm.parseJsonAddress(json, string.concat(p, ".address")));
            symbols.push(vm.parseJsonString(json, string.concat(p, ".symbol")));
        }
    }

    function _offers() internal view returns (Wellhead.Offer[] memory offers, string[] memory names) {
        string memory json = vm.readFile("data/book.json");
        uint256 n;
        while (vm.keyExistsJson(json, string.concat("$[", vm.toString(n), "]"))) ++n;
        offers = new Wellhead.Offer[](n);
        names = new string[](n);
        for (uint256 i; i < n; ++i) {
            string memory p = string.concat("$[", vm.toString(i), "]");
            offers[i].token = vm.parseJsonAddress(json, string.concat(p, ".token"));
            offers[i].amount = vm.parseUint(vm.parseJsonString(json, string.concat(p, ".amount")));
            offers[i].key = PoolKey({
                currency0: Currency.wrap(vm.parseJsonAddress(json, string.concat(p, ".key.currency0"))),
                currency1: Currency.wrap(vm.parseJsonAddress(json, string.concat(p, ".key.currency1"))),
                fee: uint24(vm.parseJsonUint(json, string.concat(p, ".key.fee"))),
                tickSpacing: int24(vm.parseJsonInt(json, string.concat(p, ".key.tickSpacing"))),
                hooks: IHooks(vm.parseJsonAddress(json, string.concat(p, ".key.hooks")))
            });
            names[i] = vm.parseJsonString(json, string.concat(p, ".symbol"));
        }
    }

    function _list() internal {
        (Wellhead.Offer[] memory offers,) = _offers();
        head.offer(offers);
    }

    function _path(address composite) internal view returns (PoolKey[] memory path) {
        path = new PoolKey[](1);
        path[0] = well.keyOf(composite);
    }
}
