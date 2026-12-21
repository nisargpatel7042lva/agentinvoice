"use client";

import { useAccount, useConnect, useSwitchChain } from "wagmi";
import { USDC, contracts, erc20Abi, invoiceMarketAbi, isDeployed } from "@invoiceagent/shared";
import { toast } from "@/components/ToastHost";
import { Button } from "@/components/ui";
import { copy } from "@/lib/copy";
import { useChainTx } from "@/lib/useChainTx";
import { appChain } from "@/lib/wagmi";

/** The investor's main button: approves the price in USDC, then sends InvoiceMarket.fund(id) from the connected wallet and waits for the receipts. */
export function FundButton({ id, price, priceLabel }: { id: string; price: string; priceLabel: string }) {
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connect, isPending: connecting } = useConnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { send, busy } = useChainTx();
  const cls = "mt-4 w-full";

  if (!isConnected || !address) {
    const target = connectors.find((c) => c.id !== "injected") ?? connectors[0];
    return (
      <Button size="lg" className={cls} disabled={connecting} onClick={() => target && connect({ connector: target, chainId: appChain.id })}>
        {connecting ? "Check your wallet…" : copy.wallet.connectToFund}
      </Button>
    );
  }
  if (chainId !== appChain.id) {
    return (
      <Button size="lg" variant="outline" className={cls} disabled={switching} onClick={() => switchChain({ chainId: appChain.id })}>
        {switching ? "Switching…" : `Switch to ${appChain.name} to fund`}
      </Button>
    );
  }


  function fundOnChain() {
    if (!isDeployed(contracts.invoiceMarket)) return toast("error", "The InvoiceMarket contract is not deployed yet.");
    return send({
      address: contracts.invoiceMarket,
      abi: invoiceMarketAbi,
      functionName: "fund",
      args: [BigInt(id)],
      // The market pulls the price in USDC straight to the seller, so it needs an allowance first.
      before: [{ address: USDC.address, abi: erc20Abi as never, functionName: "approve", args: [contracts.invoiceMarket, BigInt(price)] }],
      success: `Invoice #${id} funded. You hold the receivable NFT.`,
    });
  }

  return (
    <Button size="lg" className={cls} disabled={busy} onClick={fundOnChain}>
      {busy ? "Confirm in your wallet…" : `Fund invoice for ${priceLabel}`}
    </Button>
  );
}
