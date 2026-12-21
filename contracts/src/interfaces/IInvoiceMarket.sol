// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

enum Status {
    Pending,
    Open,
    Funded,
    Paid,
    Late,
    Defaulted,
    Claimed
}

/// `holder` in a value returned by getInvoice is the CURRENT owner of the invoice's receivable NFT (the account that
/// will be paid), or address(0) before funding and after the claim.
struct Invoice {
    uint256 id;
    address supplier;
    address buyerVault;
    uint256 faceAmount;
    uint256 price;
    uint64 dueDate;
    Status status;
    address holder;
    bytes32 evidenceHash;
}

interface IInvoiceMarket {
    event InvoiceCreated(
        uint256 indexed id,
        address indexed supplier,
        address indexed buyerVault,
        uint256 faceAmount,
        uint256 price,
        uint64 dueDate,
        bytes32 evidenceHash
    );
    event InvoiceAccepted(uint256 indexed id, address indexed buyerVault);
    event InvoiceFunded(uint256 indexed id, address indexed holder, uint256 faceAmount);
    event InvoicePaid(uint256 indexed id, address indexed payer, uint256 amount);
    event InvoiceLate(uint256 indexed id);
    event InvoiceDefaulted(uint256 indexed id);
    event InvoiceClaimed(uint256 indexed id, address indexed holder, uint256 amount);

    /// The settlement token (USDC).
    function token() external view returns (address);
    /// The ERC-721 contract holding one receivable token per funded invoice (token id = invoice id).
    function receivable() external view returns (address);

    function createInvoice(
        address buyerVault,
        uint256 faceAmount,
        uint256 price,
        uint64 dueDate,
        bytes32 evidenceHash
    ) external returns (uint256 id);

    function acceptInvoice(uint256 id) external;
    function fund(uint256 id) external;
    function payInvoice(uint256 id) external;
    function markLate(uint256 id) external;
    function markDefaulted(uint256 id) external;
    function claim(uint256 id) external;
    function getInvoice(uint256 id) external view returns (Invoice memory);
}
