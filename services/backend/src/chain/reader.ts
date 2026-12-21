import { activeChain } from "@invoiceagent/shared";
import { createPublicClient, defineChain, http, parseAbi, type Address } from "viem";
import type { ChainInvoice, ChainReader } from "../indexer.js";

// getInvoice mirrors contracts/src/interfaces/IInvoiceMarket.sol. `holder` is the current owner of the receivable NFT.
export const marketAbi = parseAbi([
  "function createInvoice(address buyerVault, uint256 faceAmount, uint256 price, uint64 dueDate, bytes32 evidenceHash) returns (uint256 id)",
  "function getInvoice(uint256 id) view returns ((uint256 id, address supplier, address buyerVault, uint256 faceAmount, uint256 price, uint64 dueDate, uint8 status, address holder, bytes32 evidenceHash))",
]);

export const baseChain = defineChain({
  id: activeChain.id,
  name: activeChain.name,
  nativeCurrency: activeChain.nativeCurrency,
  rpcUrls: { default: { http: [activeChain.rpcUrl] } },
  blockExplorers: { default: { name: "Basescan", url: activeChain.explorerUrl } },
});

export function marketReader(market: Address, rpcUrl: string = activeChain.rpcUrl): ChainReader {
  const client = createPublicClient({ chain: baseChain, transport: http(rpcUrl) });
  return {
    getBlockNumber: () => client.getBlockNumber(),
    getLogs: async (fromBlock, toBlock) => {
      const logs = await client.getLogs({ address: market, fromBlock, toBlock });
      return logs.map((l) => ({
        txHash: l.transactionHash,
        logIndex: l.logIndex,
        blockNumber: l.blockNumber,
        topics: l.topics,
        data: l.data,
      }));
    },
    getInvoice: async (id): Promise<ChainInvoice> => {
      const inv = await client.readContract({ address: market, abi: marketAbi, functionName: "getInvoice", args: [id] });
      return {
        supplier: inv.supplier,
        buyerVault: inv.buyerVault,
        faceAmount: inv.faceAmount,
        price: inv.price,
        dueDate: BigInt(inv.dueDate),
        status: inv.status,
        holder: inv.holder,
        evidenceHash: inv.evidenceHash,
      };
    },
  };
}

/** Block number and raw logs of any one contract (used for the AgentRegistry mirror). */
export function logReader(address: Address, rpcUrl: string = activeChain.rpcUrl) {
  const client = createPublicClient({ chain: baseChain, transport: http(rpcUrl) });
  return {
    getBlockNumber: () => client.getBlockNumber(),
    getLogs: async (fromBlock: bigint, toBlock: bigint) => {
      const logs = await client.getLogs({ address, fromBlock, toBlock });
      return logs.map((l) => ({ txHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, topics: l.topics, data: l.data }));
    },
  };
}
