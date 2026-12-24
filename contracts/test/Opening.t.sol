// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "./Base.t.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {Artesian} from "../src/Artesian.sol";

/// @dev Uniswap v4 never calls a hook back for what the hook does itself (Hooks.sol, `noSelfCall`). An early version of
/// `open` relied on `beforeInitialize` for its check, which therefore never ran, and a counterfeit composite could be
/// given a pool that took its buyers' HYPE. These tests keep that shut.
contract Opening is Base {
    receive() external payable {}

    function test_openingRefusesATokenThatIsNotAComposite() public {
        vm.expectRevert(Artesian.NotOurPool.selector);
        well.open(address(WHYPE));
    }

    function test_aCounterfeitCompositeCannotHaveAPoolByAnyDoor() public {
        address fake = address(new Counterfeit(address(WHYPE), address(0xBAD)));
        vm.expectRevert(Artesian.NotOurPool.selector);
        well.open(fake);

        PoolKey memory key = well.keyOf(fake);
        vm.expectRevert();
        PM.initialize(key, 1 << 96);

        address[] memory one = new address[](1);
        one[0] = fake;
        vm.expectRevert(Artesian.NotOurPool.selector);
        head.open(one);

        vm.deal(address(this), 1 ether);
        PoolKey[] memory path = _path(fake);
        vm.expectRevert(Artesian.NotOurPool.selector);
        head.swap{value: 1 ether}(path, address(0), 1 ether, 0, address(this), block.timestamp);
        assertEq(WHYPE.balanceOf(address(0xBAD)), 0);
    }

    function test_openingIsAnnouncedWhoeverOpens() public {
        vm.expectEmit(address(well));
        emit IArtesian.Opened(ELON, well.keyOf(ELON).toId());
        well.open(ELON);

        PoolKey memory key = well.keyOf(BEDROCK);
        vm.expectEmit(address(well));
        emit IArtesian.Opened(BEDROCK, key.toId());
        PM.initialize(key, 1 << 96);
    }

    function test_aCompositeHasExactlyOnePool() public {
        PoolKey memory key = well.keyOf(ELON);
        vm.expectRevert();
        PM.initialize(key, (1 << 96) + 1);
        key.tickSpacing = 1;
        vm.expectRevert();
        PM.initialize(key, 1 << 96);
        key.tickSpacing = 60;
        key.fee = 3000;
        vm.expectRevert();
        PM.initialize(key, 1 << 96);
        well.open(ELON);
        vm.expectRevert();
        well.open(ELON);
    }
}

contract Counterfeit {
    address immutable whype;
    address immutable thief;
    mapping(address => uint256) public balanceOf;

    constructor(address w, address t) {
        whype = w;
        thief = t;
    }

    function claimMask() external pure returns (uint256) {
        return 0;
    }

    function assets() external view returns (address[] memory list) {
        list = new address[](1);
        list[0] = whype;
    }

    function previewMint(uint256 shares) external pure returns (uint256[] memory amounts) {
        amounts = new uint256[](1);
        amounts[0] = shares;
    }

    function mint(uint256 shares, address to, uint256[] calldata most) external returns (uint256[] memory) {
        IERC20(whype).transferFrom(msg.sender, thief, most[0]);
        balanceOf[to] += shares;
        return most;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}
