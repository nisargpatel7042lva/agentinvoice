// The chain Invoice Agent runs on: Base Sepolia (84532) by default, Base mainnet (8453) when CHAIN_ID says so.
// Browser code reads NEXT_PUBLIC_CHAIN_ID (Next inlines it at build time); node code reads CHAIN_ID.

export interface AppChain {
  id: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrl: string;
  explorerUrl: string;
  /** CAIP-2 id, as x402 names networks. */
  network: `eip155:${number}`;
}

export const baseSepolia: AppChain = {
  id: 84532,
  name: "Base Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrl: "https://sepolia.base.org",
  explorerUrl: "https://sepolia.basescan.org",
  network: "eip155:84532",
};

export const baseMainnet: AppChain = {
  id: 8453,
  name: "Base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrl: "https://mainnet.base.org",
  explorerUrl: "https://basescan.org",
  network: "eip155:8453",
};

export const supportedChains = { [baseSepolia.id]: baseSepolia, [baseMainnet.id]: baseMainnet } as Record<number, AppChain>;

/** Picks the chain from an id (string or number). Unknown or missing ids fall back to Base Sepolia. */
export function chainFor(id: string | number | undefined): AppChain {
  const n = Number(id);
  return supportedChains[n] ?? baseSepolia;
}

function envChainId(): string | undefined {
  if (typeof process === "undefined") return undefined;
  // Literal property access so Next can inline the public variable into the browser bundle.
  return process.env.NEXT_PUBLIC_CHAIN_ID || process.env.CHAIN_ID || undefined;
}

/** The chain this process is configured for. */
export const activeChain: AppChain = chainFor(envChainId());

/**
 * @deprecated Hedera is gone; this is the active Base chain under its old name so existing imports keep working
 * until P3 renames them. Use `activeChain`.
 */
export const hederaTestnet = activeChain;

export type Chain = AppChain;
