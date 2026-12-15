// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {UsdcTestBase} from "./utils/MockUSDC.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";
import {BuyerVault} from "../src/BuyerVault.sol";

contract AgentRegistryTest is UsdcTestBase {
    AgentRegistry internal registry;
    BuyerVault internal vault;
    BuyerVault internal otherVault;

    address internal sponsor = address(0x5905);
    address internal stranger = address(0xBAD);

    function setUp() public {
        vm.warp(1_800_000_000);
        registry = new AgentRegistry();
        vault = new BuyerVault(sponsor, address(0xA6E), address(0x7E1), 1_000e6, 100e6, address(usdc));
        otherVault = new BuyerVault(sponsor, address(0xA6E), address(0x7E1), 1_000e6, 100e6, address(usdc));
    }

    function _register(string memory handle, address v) internal {
        vm.prank(sponsor);
        registry.register(handle, v, uint64(block.timestamp + 90 days));
    }

    function test_the_sponsor_names_its_vault_and_anyone_resolves_it() public {
        _register("acme-buyer", address(vault));
        AgentRegistry.Agent memory a = registry.resolve("acme-buyer");
        assertTrue(a.vault == address(vault), "resolves to the vault");
        assertTrue(a.sponsor == sponsor, "records the sponsor");
        assertTrue(registry.isActive("acme-buyer"), "active");
        assertTrue(keccak256(bytes(registry.handleOf(address(vault)))) == keccak256("acme-buyer"), "reverse lookup");
    }

    function test_only_the_vault_owner_can_name_it() public {
        vm.prank(stranger);
        vm.expectRevert(AgentRegistry.NotSponsor.selector);
        registry.register("acme-buyer", address(vault), uint64(block.timestamp + 1 days));
    }

    function test_a_handle_and_a_vault_are_each_named_once() public {
        _register("acme-buyer", address(vault));

        vm.prank(sponsor);
        vm.expectRevert(AgentRegistry.HandleTaken.selector);
        registry.register("acme-buyer", address(otherVault), uint64(block.timestamp + 1 days));

        vm.prank(sponsor);
        vm.expectRevert(AgentRegistry.VaultAlreadyNamed.selector);
        registry.register("acme-two", address(vault), uint64(block.timestamp + 1 days));
    }

    function test_handle_format_is_enforced() public {
        assertTrue(registry.isValidHandle("abc"), "3 chars ok");
        assertTrue(registry.isValidHandle("a-1-b"), "dashes inside ok");
        assertTrue(!registry.isValidHandle("ab"), "too short");
        assertTrue(!registry.isValidHandle("Acme"), "no capitals");
        assertTrue(!registry.isValidHandle("-acme"), "no leading dash");
        assertTrue(!registry.isValidHandle("acme-"), "no trailing dash");
        assertTrue(!registry.isValidHandle("ac me"), "no spaces");
        assertTrue(!registry.isValidHandle("abcdefghijklmnopqrstuvwxyz0123456"), "33 chars too long");

        vm.prank(sponsor);
        vm.expectRevert(AgentRegistry.InvalidHandle.selector);
        registry.register("Bad Name", address(vault), uint64(block.timestamp + 1 days));
    }

    function test_expiry_is_the_credit_line() public {
        vm.prank(sponsor);
        vm.expectRevert(AgentRegistry.ExpiryInPast.selector);
        registry.register("acme-buyer", address(vault), uint64(block.timestamp));

        _register("acme-buyer", address(vault));
        vm.warp(block.timestamp + 91 days);
        assertTrue(!registry.isActive("acme-buyer"), "lapsed credit line is inactive");
        assertTrue(registry.resolve("acme-buyer").vault == address(vault), "but still resolves");

        vm.prank(stranger);
        vm.expectRevert(AgentRegistry.NotSponsor.selector);
        registry.renew("acme-buyer", uint64(block.timestamp + 30 days));

        vm.prank(sponsor);
        registry.renew("acme-buyer", uint64(block.timestamp + 30 days));
        assertTrue(registry.isActive("acme-buyer"), "renewed");
    }

    function test_the_sponsor_can_revoke_and_reuse() public {
        _register("acme-buyer", address(vault));

        vm.prank(stranger);
        vm.expectRevert(AgentRegistry.NotSponsor.selector);
        registry.revoke("acme-buyer");

        vm.prank(sponsor);
        registry.revoke("acme-buyer");
        assertTrue(registry.resolve("acme-buyer").vault == address(0), "gone");
        assertTrue(!registry.isActive("acme-buyer"), "inactive");
        assertTrue(bytes(registry.handleOf(address(vault))).length == 0, "reverse cleared");

        vm.prank(sponsor);
        vm.expectRevert(AgentRegistry.UnknownHandle.selector);
        registry.revoke("acme-buyer");

        _register("acme-buyer", address(otherVault)); // the handle is free again
        assertTrue(registry.resolve("acme-buyer").vault == address(otherVault), "re-registered");
    }
}
