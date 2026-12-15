import type { Abi, Address } from "viem";
import deployed from "./addresses.json";
import { activeChain } from "./chain";
import buyerVaultAbiJson from "./abi/BuyerVault.json";
import invoiceMarketAbiJson from "./abi/InvoiceMarket.json";
import buyerEscrowAbiJson from "./abi/BuyerEscrow.json";
import agentRegistryAbiJson from "./abi/AgentRegistry.json";
import invoiceReceivableAbiJson from "./abi/InvoiceReceivable.json";
import atsFactoryAbiJson from "./abi/AtsFactory.json";
import atsBondAbiJson from "./abi/AtsBond.json";
export { buyerVaultBytecode } from "./abi/buyerVaultBytecode";

export interface Deployment {
  chainId: number;
  invoiceMarket: Address;
  invoiceReceivable: Address;
  agentRegistry: Address;
  buyerEscrow: Address;
  /** The demo buyer's vault (acme-buyer). Each real buyer deploys their own. */
  buyerVault: Address;
  usdc: Address;
  /** First block to index from. */
  startBlock: number;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

/** Deployed addresses for a chain (written from contracts/deployments/*.json). Unknown chains get zero addresses. */
export function deploymentFor(chainId: number): Deployment {
  const d = (deployed as Record<string, Record<string, unknown>>)[String(chainId)];
  const a = (k: string) => ((d?.[k] as Address | undefined) ?? ZERO_ADDRESS);
  return {
    chainId,
    invoiceMarket: a("invoiceMarket"),
    invoiceReceivable: a("invoiceReceivable"),
    agentRegistry: a("agentRegistry"),
    buyerEscrow: a("buyerEscrow"),
    buyerVault: a("buyerVault"),
    usdc: a("usdc"),
    startBlock: Number(d?.startBlock ?? 0),
  };
}

/** Contracts on the active chain. */
export const contracts: Deployment = deploymentFor(activeChain.id);

export const invoiceMarketAbi = invoiceMarketAbiJson as Abi;
export const buyerVaultAbi = buyerVaultAbiJson as Abi;
export const buyerEscrowAbi = buyerEscrowAbiJson as Abi;
export const agentRegistryAbi = agentRegistryAbiJson as Abi;
export const invoiceReceivableAbi = invoiceReceivableAbiJson as Abi;
/** @deprecated Hedera Asset Tokenization Studio, replaced by InvoiceReceivable. Removed with services/backend/src/bond in P3. */
export const atsFactoryAbi = atsFactoryAbiJson as Abi;
/** @deprecated See atsFactoryAbi. */
export const atsBondAbi = atsBondAbiJson as Abi;

const ZERO = /^0x0{40}$/i;
/** False until the deploy script has written real addresses. */
export const isDeployed = (a: string) => !ZERO.test(a);
