"use client";

import { builderDataSuffix } from "@invoiceagent/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Abi, Address } from "viem";
import { useWriteContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { toast } from "@/components/ToastHost";
import { appChain, wagmiConfig } from "@/lib/wagmi";

/** Turns wallet and contract errors into a sentence a person can act on. */
export function explainTxError(e: unknown): string {
  const m = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? "Unknown error";
  if (/rejected|denied/i.test(m)) return "You cancelled in your wallet. Nothing was sent.";
  if (/insufficient/i.test(m)) return "Your wallet does not have enough ETH for gas (Base Sepolia ETH is free from a faucet) or enough USDC for this action.";
  const custom = m.match(/reverted with the following reason:\s*\n?\s*([^\n]+)|Error: ([A-Za-z]+)\(\)/);
  if (custom) return `The contract refused: ${custom[1] ?? custom[2]}.`;
  return m.split("\n")[0];
}

export interface ChainCall {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

/**
 * The Base Builder Code suffix (ERC-8021) for a transaction we send, or undefined while no code is configured.
 * wagmi does not apply a config-level `dataSuffix` to transactions a connector sends, so every write passes this itself.
 * A test checks that no component calls writeContract without it.
 */
export const builderSuffix = () => builderDataSuffix(process.env.NEXT_PUBLIC_BUILDER_CODE);

/**
 * Sends contract calls from the connected wallet, one after the other (for example a USDC approval, then the fund call),
 * waits for each receipt, shows a toast with the Basescan link, then refreshes the page. The backend indexer picks up the
 * event within a few seconds, so we refresh twice.
 */
export function useChainTx() {
  const router = useRouter();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState(false);

  async function write(call: ChainCall) {
    const hash = await writeContractAsync({
      address: call.address,
      abi: call.abi,
      functionName: call.functionName,
      args: call.args ?? [],
      chainId: appChain.id,
      dataSuffix: builderSuffix(),
    });
    const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: appChain.id });
    if (receipt.status !== "success") throw new Error("The transaction was reverted.");
    return hash;
  }

  /** `before` runs first, for example [approve USDC]; the last call is the one the toast reports. */
  async function send(args: ChainCall & { success: string; before?: ChainCall[] }) {
    setBusy(true);
    try {
      toast("pending", "Confirm in your wallet, then wait for the network…");
      for (const pre of args.before ?? []) await write(pre);
      const hash = await write(args);
      toast("success", `${args.success} View on Basescan: ${appChain.blockExplorers.default.url}/tx/${hash}`);
      router.refresh();
      setTimeout(() => router.refresh(), 5000);
      return hash;
    } catch (e) {
      toast("error", explainTxError(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { send, busy };
}
