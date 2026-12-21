// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {InvoiceMarket} from "../src/InvoiceMarket.sol";
import {BuyerVault} from "../src/BuyerVault.sol";
import {BuyerEscrow} from "../src/BuyerEscrow.sol";
import {AgentRegistry} from "../src/AgentRegistry.sol";

// The repo does not vendor forge-std, so the few cheatcodes the scripts need are declared here.
interface VmScript {
    function startBroadcast() external;
    function stopBroadcast() external;
    function envOr(string calldata name, uint256 defaultValue) external view returns (uint256);
    function envOr(string calldata name, address defaultValue) external view returns (address);
    function envAddress(string calldata name) external view returns (address);
    function envString(string calldata name) external view returns (string memory);
}

/// USDC per chain, from Circle's published addresses (developers.circle.com/stablecoins/usdc-contract-addresses).
library BaseUsdc {
    error UnsupportedChain(uint256 chainId);

    uint256 internal constant BASE = 8453;
    uint256 internal constant BASE_SEPOLIA = 84532;

    function forChain(uint256 chainId) internal pure returns (address) {
        if (chainId == BASE) return 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
        if (chainId == BASE_SEPOLIA) return 0x036CbD53842c5426634e7929541eC2318f3dCF7e;
        revert UnsupportedChain(chainId);
    }
}

/// Deploys the shared contracts: InvoiceMarket (which deploys its InvoiceReceivable NFT), AgentRegistry, BuyerEscrow.
/// forge script script/Deploy.s.sol:DeployScript --rpc-url base_sepolia --private-key $DEPLOYER_PRIVATE_KEY --broadcast --verify
/// Optional env: GRACE_PERIOD_SECONDS (default 86400), USDC_ADDRESS (override, e.g. a local mock).
contract DeployScript {
    VmScript internal constant vm = VmScript(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (address market, address receivable, address registry, address escrow) {
        address usdc = vm.envOr("USDC_ADDRESS", address(0));
        if (usdc == address(0)) usdc = BaseUsdc.forChain(block.chainid);
        uint64 gracePeriod = uint64(vm.envOr("GRACE_PERIOD_SECONDS", uint256(1 days)));

        vm.startBroadcast();
        InvoiceMarket m = new InvoiceMarket(gracePeriod, usdc);
        AgentRegistry r = new AgentRegistry();
        BuyerEscrow e = new BuyerEscrow(address(m));
        vm.stopBroadcast();

        return (address(m), m.receivable(), address(r), address(e));
    }
}

/// Deploys one buyer's vault, run with the SPONSOR's key (the sponsor becomes the vault owner), allows the market,
/// and names the agent in the registry.
/// Env: MARKET_ADDRESS, REGISTRY_ADDRESS, AGENT_ADDRESS, VERIFIER_ADDRESS, AGENT_HANDLE.
/// Optional: DAILY_LIMIT (default 500 USDC), APPROVAL_THRESHOLD (default 50 USDC), CREDIT_DAYS (default 90).
/// forge script script/Deploy.s.sol:DeployVaultScript --rpc-url base_sepolia --private-key $SPONSOR_PRIVATE_KEY --broadcast --verify
contract DeployVaultScript {
    VmScript internal constant vm = VmScript(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (address vault) {
        InvoiceMarket market = InvoiceMarket(vm.envAddress("MARKET_ADDRESS"));
        AgentRegistry registry = AgentRegistry(vm.envAddress("REGISTRY_ADDRESS"));
        address agent = vm.envAddress("AGENT_ADDRESS");
        address verifier = vm.envAddress("VERIFIER_ADDRESS");
        string memory handle = vm.envString("AGENT_HANDLE");
        uint256 dailyLimit = vm.envOr("DAILY_LIMIT", uint256(500e6));
        uint256 threshold = vm.envOr("APPROVAL_THRESHOLD", uint256(50e6));
        uint256 creditDays = vm.envOr("CREDIT_DAYS", uint256(90));

        vm.startBroadcast();
        BuyerVault v = new BuyerVault(msg.sender, agent, verifier, dailyLimit, threshold, market.token());
        v.allowMarket(address(market), true);
        registry.register(handle, address(v), uint64(block.timestamp + creditDays * 1 days));
        vm.stopBroadcast();

        return address(v);
    }
}
