// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import "./Base.t.sol";

/// @dev Prints rather than asserts: what a round trip of half a HYPE costs in every composite there is.
/// Split in ten so that forge runs it in parallel. `forge test --match-contract Survey -vv | grep '#'`
contract Survey is Base {
    uint256 constant SPEND = 0.5 ether;

    receive() external payable {}

    function _survey(uint256 part) internal {
        _list();
        vm.deal(address(this), 1000 ether);
        for (uint256 i = part; i < composites.length; i += 10) {
            string memory row = string.concat("# ", vm.toString(i), " ", symbols[i], " ");
            try this.trip(composites[i]) returns (uint256 back, uint256 buyGas, uint256 sellGas) {
                console2.log(
                    string.concat(
                        row,
                        "returns ",
                        vm.toString(back * 10_000 / SPEND),
                        " of 10000, gas ",
                        vm.toString(buyGas),
                        " ",
                        vm.toString(sellGas)
                    )
                );
            } catch (bytes memory why) {
                console2.log(string.concat(row, "FAILS ", vm.toString(why)));
            }
        }
    }

    function trip(address c) external returns (uint256 back, uint256 buyGas, uint256 sellGas) {
        uint256 g = gasleft();
        uint256 shares = head.swap{value: SPEND}(_path(c), address(0), SPEND, 0, address(this), block.timestamp);
        buyGas = g - gasleft();
        IERC20(c).approve(address(head), shares);
        g = gasleft();
        back = head.swap(_path(c), c, shares, 0, address(this), block.timestamp);
        sellGas = g - gasleft();
    }

    function test_survey_0() public {
        _survey(0);
    }

    function test_survey_1() public {
        _survey(1);
    }

    function test_survey_2() public {
        _survey(2);
    }

    function test_survey_3() public {
        _survey(3);
    }

    function test_survey_4() public {
        _survey(4);
    }

    function test_survey_5() public {
        _survey(5);
    }

    function test_survey_6() public {
        _survey(6);
    }

    function test_survey_7() public {
        _survey(7);
    }

    function test_survey_8() public {
        _survey(8);
    }

    function test_survey_9() public {
        _survey(9);
    }
}
