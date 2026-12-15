// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IInvoiceMarket, Invoice, Status} from "./interfaces/IInvoiceMarket.sol";
import {InvoiceReceivable} from "./InvoiceReceivable.sol";

// SETTLEMENT TOKEN: every payment is USDC (6 decimals) on Base. faceAmount and price are USDC base units.
// Investors approve this contract for `price`, then fund(); funding mints the invoice's receivable NFT to the investor.
// The buyer's vault approves `faceAmount`, then payInvoice(); the market holds the USDC until the current NFT owner
// calls claim(id), which burns the NFT and pays them.
contract InvoiceMarket is IInvoiceMarket, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error InvalidFaceAmount();
    error InvalidPrice();
    error DueDateInPast();
    error DueDatePassed();
    error OnlyBuyerVault();
    error InvoiceNotPending();
    error InvoiceNotOpen();
    error InvoiceNotPayable();
    error InvoiceNotFunded();
    error InvoiceNotLate();
    error InvoiceNotPaid();
    error GracePeriodNotElapsed();
    error NotHolder();

    uint64 public immutable gracePeriod;
    address public immutable override token;
    address public immutable override receivable;

    uint256 public nextInvoiceId = 1;

    mapping(uint256 => Invoice) private invoices;

    constructor(uint64 _gracePeriod, address _token) {
        if (_token == address(0)) revert ZeroAddress();
        gracePeriod = _gracePeriod;
        token = _token;
        receivable = address(new InvoiceReceivable());
    }

    function createInvoice(
        address buyerVault,
        uint256 faceAmount,
        uint256 price,
        uint64 dueDate,
        bytes32 evidenceHash
    ) external returns (uint256 id) {
        if (buyerVault == address(0)) revert ZeroAddress();
        if (faceAmount == 0) revert InvalidFaceAmount();
        if (price == 0 || price > faceAmount) revert InvalidPrice();
        if (dueDate <= block.timestamp) revert DueDateInPast();

        id = nextInvoiceId++;

        invoices[id] = Invoice({
            id: id,
            supplier: msg.sender,
            buyerVault: buyerVault,
            faceAmount: faceAmount,
            price: price,
            dueDate: dueDate,
            status: Status.Pending,
            holder: address(0),
            evidenceHash: evidenceHash
        });

        emit InvoiceCreated(id, msg.sender, buyerVault, faceAmount, price, dueDate, evidenceHash);
    }

    function acceptInvoice(uint256 id) external {
        Invoice storage inv = invoices[id];
        if (inv.id == 0) revert InvoiceNotPending();
        if (msg.sender != inv.buyerVault) revert OnlyBuyerVault();
        if (inv.status != Status.Pending) revert InvoiceNotPending();
        if (inv.dueDate <= block.timestamp) revert DueDatePassed();

        inv.status = Status.Open;
        emit InvoiceAccepted(id, msg.sender);
    }

    function fund(uint256 id) external nonReentrant {
        Invoice storage inv = invoices[id];
        if (inv.status != Status.Open) revert InvoiceNotOpen();
        if (block.timestamp >= inv.dueDate) revert DueDatePassed();

        inv.status = Status.Funded;
        InvoiceReceivable(receivable).mint(msg.sender, id);

        // The investor pays the supplier directly (needs an allowance of `price` for this contract).
        IERC20(token).safeTransferFrom(msg.sender, inv.supplier, inv.price);

        emit InvoiceFunded(id, msg.sender, inv.faceAmount);
    }

    function payInvoice(uint256 id) external nonReentrant {
        Invoice storage inv = invoices[id];
        if (msg.sender != inv.buyerVault) revert OnlyBuyerVault();
        if (inv.status != Status.Funded && inv.status != Status.Late) revert InvoiceNotPayable();

        inv.status = Status.Paid;

        // The vault repays the full face amount (it approves this contract first). The market holds it until claim.
        IERC20(token).safeTransferFrom(msg.sender, address(this), inv.faceAmount);

        emit InvoicePaid(id, msg.sender, inv.faceAmount);
    }

    function markLate(uint256 id) external {
        Invoice storage inv = invoices[id];
        if (inv.status != Status.Funded) revert InvoiceNotFunded();
        if (block.timestamp <= inv.dueDate) revert DueDatePassed();

        inv.status = Status.Late;
        emit InvoiceLate(id);
    }

    function markDefaulted(uint256 id) external {
        Invoice storage inv = invoices[id];
        if (inv.status != Status.Late) revert InvoiceNotLate();
        if (block.timestamp <= inv.dueDate + gracePeriod) revert GracePeriodNotElapsed();

        inv.status = Status.Defaulted;
        emit InvoiceDefaulted(id);
    }

    /// Pays the repaid face amount to the current owner of the invoice's receivable NFT, and burns the NFT.
    function claim(uint256 id) external nonReentrant {
        Invoice storage inv = invoices[id];
        if (inv.status != Status.Paid) revert InvoiceNotPaid();
        if (InvoiceReceivable(receivable).holderOf(id) != msg.sender) revert NotHolder();

        inv.status = Status.Claimed;
        emit InvoiceClaimed(id, msg.sender, inv.faceAmount);

        InvoiceReceivable(receivable).burn(id);
        IERC20(token).safeTransfer(msg.sender, inv.faceAmount);
    }

    function getInvoice(uint256 id) external view returns (Invoice memory inv) {
        inv = invoices[id];
        inv.holder = InvoiceReceivable(receivable).holderOf(id);
    }
}
