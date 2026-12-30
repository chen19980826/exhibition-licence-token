// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title TestGBP: worthless settlement token for the prototype
/// @notice Simulated cash leg. It is not sterling, e-money or a stablecoin.
contract TestGBP is ERC20, Ownable {
    constructor(address owner_) ERC20("Test GBP (no value)", "tGBP") Ownable(owner_) {}

    /// @notice The owner funds test wallets.
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
