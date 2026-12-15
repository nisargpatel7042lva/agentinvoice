import type { Address } from "viem";
import { activeChain } from "./chain";

/** Circle's native USDC on Base (developers.circle.com/stablecoins/usdc-contract-addresses). Everything settles in it. */
export const USDC_BY_CHAIN: Record<number, Address> = {
  84532: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
};

export const USDC = {
  address: USDC_BY_CHAIN[activeChain.id] ?? USDC_BY_CHAIN[84532],
  decimals: 6,
  symbol: "USDC",
  label: activeChain.id === 8453 ? "USDC on Base" : "USDC on Base Sepolia (Circle testnet)",
} as const;

export function usdcFor(chainId: number): Address | undefined {
  return USDC_BY_CHAIN[chainId];
}

/** Minimal ERC-20 ABI for balance, allowance and approve. */
export const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;

/**
 * @deprecated Hedera/SaucerSwap, removed in P3 with its 4 users. Use `USDC`.
 * Display metadata for Hedera testnet USDC used by Invoice Agent / SaucerSwap.
 * Safe for the web bundle (no Hedera SDK).
 *
 * Invoice market contracts still settle in native HBAR. This describes the
 * optional SaucerSwap treasury token agents may hold after an HBAR→USDC swap.
 */
export const SAUCERSWAP_TESTNET_USDC = {
  /** SaucerSwap-listed testnet USDC (swap target). */
  tokenId: "0.0.5449",
  decimals: 6,
  symbol: "USDC",
  label: "SaucerSwap testnet USDC",
  /**
   * Circle's official Hedera testnet USDC. Exists as an HTS token but is NOT
   * listed on SaucerSwap testnet (no pool / QuoterV2 reverts). Do not use as a
   * swap target until SaucerSwap lists it.
   */
  circleOfficialTokenId: "0.0.429274",
  caveat:
    "SaucerSwap testnet USDC (0.0.5449) is not Circle's official testnet USDC (0.0.429274). Circle's token has no SaucerSwap testnet pool.",
} as const;

export type SaucerSwapTestnetUsdc = typeof SAUCERSWAP_TESTNET_USDC;
