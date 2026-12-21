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
