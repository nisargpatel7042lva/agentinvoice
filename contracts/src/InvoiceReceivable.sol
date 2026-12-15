// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// One ERC-721 per funded invoice (token id = invoice id). The InvoiceMarket that deploys this contract is its only
/// minter and burner. Whoever owns a token when the invoice is claimed is paid, so transferring the token transfers
/// the right to be paid.
contract InvoiceReceivable is ERC721 {
    error OnlyMarket();

    address public immutable market;

    constructor() ERC721("Invoice Agent Receivable", "IAR") {
        market = msg.sender;
    }

    modifier onlyMarket() {
        if (msg.sender != market) revert OnlyMarket();
        _;
    }

    function mint(address to, uint256 invoiceId) external onlyMarket {
        _mint(to, invoiceId);
    }

    function burn(uint256 invoiceId) external onlyMarket {
        _burn(invoiceId);
    }

    /// The current owner, or address(0) when the token does not exist (not funded yet, or already claimed).
    function holderOf(uint256 invoiceId) external view returns (address) {
        return _ownerOf(invoiceId);
    }
}
