// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice The parts of a Montra composite used here. Montra's contract reference is the authority:
/// https://composites.montramarkets.xyz/docs/contracts
interface IComposite is IERC20 {
    function assets() external view returns (address[] memory);
    function claimMask() external view returns (uint256);
    function previewMint(uint256 shares) external view returns (uint256[] memory amountsIn);
    function previewRedeem(uint256 shares) external view returns (uint256[] memory amountsOut);
    function mint(uint256 shares, address to, uint256[] calldata maxIn) external returns (uint256[] memory amountsIn);
    function redeem(uint256 shares, address to, uint256 skipMask, uint256[] calldata minOut)
        external
        returns (uint256[] memory amountsOut);
    function harvest(uint256 mask) external;
}

interface ICompositeFactory {
    function isComposite(address composite) external view returns (bool);
    function create(
        string calldata name,
        string calldata symbol,
        address[] calldata assets,
        uint256[] calldata units,
        uint256 claimMask
    ) external returns (address composite);
}

interface IWHYPE is IERC20 {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}
