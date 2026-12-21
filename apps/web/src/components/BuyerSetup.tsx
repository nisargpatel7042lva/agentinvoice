"use client";

import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useAccount, useDeployContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { toast } from "@/components/ToastHost";
import { Button, Card } from "@/components/ui";
import { USDC, agentRegistryAbi, buyerVaultAbi, buyerVaultBytecode, contracts, parseUsdc } from "@invoiceagent/shared";
import { explainTxError, useChainTx } from "@/lib/useChainTx";
import { appChain, wagmiConfig } from "@/lib/wagmi";

const input = "mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:outline-2 focus:outline-accent";
const AGENT = process.env.NEXT_PUBLIC_AGENT_ADDRESS; // the wallet of the buyer agent that pays from the vault
const VERIFIER = process.env.NEXT_PUBLIC_VERIFIER_ADDRESS; // the World-verified approver contract or wallet

/**
 * A buyer's setup: deploy their own BuyerVault from their wallet (or paste one they already own), let it pay through the market,
 * then register its handle in AgentRegistry so the whole network can go from the vault to its agent.
 */
export function BuyerSetup({ onDone }: { onDone: () => void }) {
  const { address } = useAccount();
  const { deployContractAsync } = useDeployContract();
  const { send } = useChainTx();
  const [vault, setVault] = useState("");
  const [limit, setLimit] = useState("500");
  const [threshold, setThreshold] = useState("50");
  const [label, setLabel] = useState("");
  const [agentWallet, setAgentWallet] = useState(AGENT ?? ""); // who may spend from the vault; ours by default, or the buyer's own agent wallet
  const [busy, setBusy] = useState<"" | "deploy" | "name">("");
  const configured = Boolean(VERIFIER);

  async function deploy() {
    if (!address || !VERIFIER) return;
    if (!isAddress(agentWallet)) return toast("error", "Enter the agent wallet address (0x…).");
    let args: readonly [Address, Address, Address, bigint, bigint, Address];
    try {
      args = [address, agentWallet as Address, VERIFIER as Address, parseUsdc(limit), parseUsdc(threshold), USDC.address];
    } catch {
      return toast("error", "Limits must be numbers like 500 or 50.5.");
    }
    setBusy("deploy");
    try {
      toast("pending", "Confirm the deployment in your wallet…");
      const hash = await deployContractAsync({ abi: buyerVaultAbi, bytecode: buyerVaultBytecode, args, chainId: appChain.id });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: appChain.id });
      if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("The deployment was reverted.");
      setVault(receipt.contractAddress);
      toast("success", `Your vault is deployed at ${receipt.contractAddress}. Next, let it pay through the market.`);
      // The vault only pays markets its owner has allowed.
      const ok = await send({ address: receipt.contractAddress, abi: buyerVaultAbi, functionName: "allowMarket", args: [contracts.invoiceMarket, true], success: "The vault can now pay invoices from the market." });
      if (!ok) toast("error", "The vault is deployed but not yet allowed to pay. Press 'Allow market' to retry.");
    } catch (e) {
      toast("error", explainTxError(e));
    } finally {
      setBusy("");
    }
  }

  async function allow() {
    if (isAddress(vault)) await send({ address: vault, abi: buyerVaultAbi, functionName: "allowMarket", args: [contracts.invoiceMarket, true], success: "The vault can now pay invoices from the market." });
  }

  async function name() {
    if (!address || !isAddress(vault)) return toast("error", "Deploy a vault or paste the address of one you own.");
    const handle = label.trim().toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]{1,30})[a-z0-9]$/.test(handle)) return toast("error", "Use 3 to 32 letters, numbers or dashes, not starting or ending with a dash.");
    setBusy("name");
    try {
      const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 365 * 24 * 3600);
      const hash = await send({ address: contracts.agentRegistry, abi: agentRegistryAbi, functionName: "register", args: [handle, vault, expiresAt], success: `Registered ${handle} for your vault.` });
      if (hash) onDone();
    } finally {
      setBusy("");
    }
  }

  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">
        Set up your <span className="pl-serif text-accent">buyer agent</span>
      </h2>
      <p className="mt-2 max-w-xl text-sm text-ink-soft">
        Your vault holds the USDC your agent pays invoices from, and enforces your daily limit on-chain. You own it. Then you register a public handle in AgentRegistry that points at it.
      </p>
      <div className="mt-4 grid max-w-xl gap-4">
        <div className="grid gap-3 rounded-xl border border-line p-4">
          <span className="text-sm font-medium">1. Your vault</span>
          {configured ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm">Daily limit (USDC)<input className={input} value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="decimal" /></label>
                <label className="block text-sm">Human approval above (USDC)<input className={input} value={threshold} onChange={(e) => setThreshold(e.target.value)} inputMode="decimal" /></label>
              </div>
              <label className="block text-sm">
                Agent wallet
                <input className={input + " font-mono"} value={agentWallet} onChange={(e) => setAgentWallet(e.target.value.trim())} placeholder="0x…" autoComplete="off" />
                <span className="mt-1 block text-xs text-ink-muted">The wallet that signs your payments. The default is ours, so we pay for you inside your limits. If you run your own agent, put its wallet here.</span>
              </label>
              <Button className="w-fit" onClick={() => void deploy()} disabled={busy !== ""} aria-busy={busy === "deploy"}>{busy === "deploy" ? "Deploying…" : "Deploy my vault"}</Button>
            </>
          ) : (
            <p className="text-sm text-ink-muted">Deploying here is not set up (NEXT_PUBLIC_VERIFIER_ADDRESS). You can still paste a vault you already own.</p>
          )}
          <label className="block text-sm">
            Vault address
            <input className={input + " font-mono"} value={vault} onChange={(e) => setVault(e.target.value.trim())} placeholder="0x…" autoComplete="off" />
          </label>
          {isAddress(vault) && <Button variant="outline" size="sm" className="w-fit" onClick={() => void allow()}>Allow market</Button>}
        </div>
        <div className="grid gap-3 rounded-xl border border-line p-4">
          <span className="text-sm font-medium">2. Your public handle</span>
          <span className="flex items-center gap-2">
            <input className={input + " mt-0"} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="acme-buyer" autoComplete="off" />
          </span>
          <Button className="w-fit" onClick={() => void name()} disabled={busy !== "" || !isAddress(vault) || label.trim().length < 3} aria-busy={busy === "name"}>{busy === "name" ? "Registering…" : "Register my agent handle"}</Button>
        </div>
      </div>
    </Card>
  );
}
