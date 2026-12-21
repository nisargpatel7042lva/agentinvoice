import { defineChain } from "viem";
import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { activeChain } from "@invoiceagent/shared";

/** The Base chain this build talks to (Base Sepolia by default, Base mainnet with NEXT_PUBLIC_CHAIN_ID=8453). The RPC can be overridden. */
export const appChain = defineChain({
  id: activeChain.id,
  name: activeChain.name,
  nativeCurrency: activeChain.nativeCurrency,
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_BASE_RPC_URL || activeChain.rpcUrl] } },
  blockExplorers: { default: { name: "Basescan", url: activeChain.explorerUrl } },
  testnet: activeChain.id !== 8453,
});

// Browser wallets (MetaMask, Rabby, Coinbase Wallet extension…) through EIP-6963 discovery.
// A `dataSuffix` set here would NOT reach transactions a connector sends, so the Base Builder Code (ERC-8021) is added
// per call in useChainTx and in the few places that send transactions directly.
export const wagmiConfig = createConfig({
  chains: [appChain],
  connectors: [injected()],
  multiInjectedProviderDiscovery: true,
  transports: { [appChain.id]: http() },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
