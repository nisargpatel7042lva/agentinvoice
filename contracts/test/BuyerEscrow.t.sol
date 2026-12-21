// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {InvoiceMarket} from "../src/InvoiceMarket.sol";
import {BuyerEscrow} from "../src/BuyerEscrow.sol";
import {EscrowDeposit} from "../src/interfaces/IBuyerEscrow.sol";
import {IInvoiceMarket, Invoice, Status} from "../src/interfaces/IInvoiceMarket.sol";
import {MockUSDC} from "./utils/MockUSDC.sol";

contract MockInvestor {}

interface Vm {
    function warp(uint256) external;
}

contract BuyerEscrowTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    InvoiceMarket public market;
    BuyerEscrow public escrow;
    MockUSDC public usdc;

    address public owner = address(this);
    address public sponsor = address(this);
    address public buyerVault = address(this); // test contract acts as buyer vault for easy accept/pay
    MockInvestor public investor;

    uint64 public constant GRACE_PERIOD = 86400; // 1 day

    receive() external payable {}

    function setUp() public {
        usdc = new MockUSDC();
        market = new InvoiceMarket(GRACE_PERIOD, address(usdc));
        // This test contract funds and repays invoices and stakes collateral, all in USDC.
        usdc.mint(address(this), 1_000 ether);
        usdc.approve(address(market), type(uint256).max);
        escrow = new BuyerEscrow(address(market));
        usdc.approve(address(escrow), type(uint256).max);
        investor = new MockInvestor();
    }

    function _createAndFundInvoice(uint256 faceAmount, uint256 price, uint64 dueDate) internal returns (uint256) {
        uint256 id = market.createInvoice(
            buyerVault,
            faceAmount,
            price,
            dueDate,
            keccak256("evidence-sample")
        );
        // Buyer accepts
        market.acceptInvoice(id);
        // Investor funds
        (bool success, ) = address(market).call(
            abi.encodeWithSelector(market.fund.selector, id)
        );
        require(success, "funding failed");
        return id;
    }

    function test_depositCollateral_success() public {
        escrow.depositCollateral(buyerVault, 2, 50 ether);

        EscrowDeposit memory dep = escrow.getEscrow(buyerVault);
        assert(dep.buyerVault == buyerVault);
        assert(dep.sponsor == sponsor);
        assert(dep.stakedAmount == 50 ether);
        assert(dep.requiredSettlements == 2);
        assert(dep.successfulSettlements == 0);
        assert(!dep.isGraduated);
    }

    function test_depositCollateral_validations() public {
        // Zero amount reverts
        (bool s1, ) = address(escrow).call(
            abi.encodeWithSelector(escrow.depositCollateral.selector, buyerVault, 2, 0)
        );
        assert(!s1);

        // Zero address reverts
        (bool s2, ) = address(escrow).call(
            abi.encodeWithSelector(escrow.depositCollateral.selector, address(0), 2, 10 ether)
        );
        assert(!s2);
    }

    function test_graduation_after_two_settlements() public {
        escrow.depositCollateral(buyerVault, 2, 50 ether);

        uint64 due1 = uint64(block.timestamp + 500);
        uint256 id1 = _createAndFundInvoice(10 ether, 9 ether, due1);

        // Pay invoice 1
        market.payInvoice(id1);

        // Record settlement 1
        escrow.recordSettlement(buyerVault, id1);
        EscrowDeposit memory dep1 = escrow.getEscrow(buyerVault);
        assert(dep1.successfulSettlements == 1);
        assert(!dep1.isGraduated);

        // Invoice 2
        uint64 due2 = uint64(block.timestamp + 600);
        uint256 id2 = _createAndFundInvoice(15 ether, 14 ether, due2);
        market.payInvoice(id2);

        // Record settlement 2 -> should graduate!
        escrow.recordSettlement(buyerVault, id2);
        EscrowDeposit memory dep2 = escrow.getEscrow(buyerVault);
        assert(dep2.successfulSettlements == 2);
        assert(dep2.isGraduated);
    }

    function test_double_record_reverts() public {
        escrow.depositCollateral(buyerVault, 2, 50 ether);

        uint64 due = uint64(block.timestamp + 500);
        uint256 id = _createAndFundInvoice(10 ether, 9 ether, due);
        market.payInvoice(id);

        escrow.recordSettlement(buyerVault, id);

        // Second attempt must revert
        (bool success, ) = address(escrow).call(
            abi.encodeWithSelector(escrow.recordSettlement.selector, buyerVault, id)
        );
        assert(!success);
    }

    function test_withdraw_stake_after_graduation() public {
        escrow.depositCollateral(buyerVault, 1, 30 ether);

        uint64 due = uint64(block.timestamp + 500);
        uint256 id = _createAndFundInvoice(10 ether, 9 ether, due);
        market.payInvoice(id);

        escrow.recordSettlement(buyerVault, id);

        EscrowDeposit memory dep = escrow.getEscrow(buyerVault);
        assert(dep.isGraduated);

        uint256 balBefore = usdc.balanceOf(address(this));
        escrow.withdrawStake(buyerVault);
        uint256 balAfter = usdc.balanceOf(address(this));

        assert(balAfter - balBefore == 30 ether);
        assert(escrow.getEscrow(buyerVault).stakedAmount == 0);
    }

    function test_withdraw_reverts_before_graduation() public {
        escrow.depositCollateral(buyerVault, 2, 30 ether);

        // Attempt to withdraw immediately must revert
        (bool success, ) = address(escrow).call(
            abi.encodeWithSelector(escrow.withdrawStake.selector, buyerVault)
        );
        assert(!success);
    }

    function test_topUpCollateral_success() public {
        escrow.depositCollateral(buyerVault, 2, 20 ether);
        escrow.topUpCollateral(buyerVault, 15 ether);

        EscrowDeposit memory dep = escrow.getEscrow(buyerVault);
        assert(dep.stakedAmount == 35 ether);
    }

    function test_slashOnDefault_pays_investor() public {
        escrow.depositCollateral(buyerVault, 2, 50 ether);

        uint64 due = uint64(block.timestamp + 500);
        uint256 id = _createAndFundInvoice(20 ether, 18 ether, due);

        // Advance time past due date
        vm.warp(due + 1);
        market.markLate(id);

        // Advance time past grace period
        vm.warp(due + 1 + GRACE_PERIOD + 1);
        market.markDefaulted(id);

        Invoice memory inv = market.getInvoice(id);
        assert(inv.status == Status.Defaulted);

        uint256 investorBalBefore = usdc.balanceOf(address(this));
        escrow.slashOnDefault(buyerVault, id);
        uint256 investorBalAfter = usdc.balanceOf(address(this));

        // Since test contract funded it, test contract is inv.holder
        assert(investorBalAfter - investorBalBefore == 20 ether);

        EscrowDeposit memory dep = escrow.getEscrow(buyerVault);
        assert(dep.stakedAmount == 30 ether);
        assert(dep.slashedAmount == 20 ether);
    }
}
