// Entry point: bun run --cwd agents/investor-agent start
// Env: BACKEND_URL, SCORE_API_URL, MARKET_ADDRESS, INVESTOR_PRIVATE_KEY, BASE_RPC_URL,
//      MIN_BAND, MIN_DISCOUNT_BPS, MAX_PRICE, MAX_OPEN_EXPOSURE, DRY_RUN=1, INVESTOR_AGENT_POLL_INTERVAL_MS
import * as shared from "@invoiceagent/shared";
import { payAndGet } from "@invoiceagent/shared/payAndGet";
import { createPublicClient, createWalletClient, http, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createInvestorAgent } from "./agent.js";
import { rulesFromEnv } from "./decide.js";
import { createScoreReader, type PayAndGet } from "./score.js";

// fund(id) pulls the invoice price in USDC from the caller, so the market needs an allowance first.
const MARKET_ABI = parseAbi(["function fund(uint256 id)"]);

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

async function main() {
  // Mann's x402 helper, bound to the investor key and a spending policy limited to the score API host.
  const scoreApi = need("SCORE_API_URL");
  const payKey = need("INVESTOR_PRIVATE_KEY") as Hex;
  // Real x402: pays the score API in USDC on Base from the investor's key (a signed EIP-3009 authorization),
  // never more than these caps (USDC base units, 6 decimals). The facilitator submits the transfer.
  const payScore: PayAndGet = (url) =>
    payAndGet(url, {
      privateKey: payKey,
      policy: {
        allowedHosts: [new URL(scoreApi).host],
        perCallCap: process.env.SCORE_MAX_PRICE_USDC_UNITS ?? "100000", // 0.10 USDC
        dailyBudget: process.env.SCORE_DAILY_BUDGET_USDC_UNITS ?? "1000000", // 1 USDC
      },
      onAudit: (e) => console.log(`x402 ${e.type} amount=${e.amount ?? "?"}${e.txId ? ` tx=${e.txId}` : ""}${e.reason ? ` reason="${e.reason}"` : ""}`),
    });

  const dryRun = process.env.DRY_RUN === "1";
  const active = shared.activeChain;
  const chain = {
    id: active.id,
    name: active.name,
    nativeCurrency: active.nativeCurrency,
    rpcUrls: { default: { http: [process.env.BASE_RPC_URL ?? active.rpcUrl] } },
  } as const;
  const market = (process.env.MARKET_ADDRESS ?? shared.contracts.invoiceMarket) as Address;
  const usdc = shared.USDC.address;
  const account = dryRun ? undefined : privateKeyToAccount(payKey);
  // Every transaction carries our Base Builder Code (ERC-8021) as a calldata suffix when BUILDER_CODE is set.
  const wallet = account ? createWalletClient({ account, chain, transport: http(), dataSuffix: shared.builderDataSuffix() }) : undefined;
  const reader = createPublicClient({ chain, transport: http() });

  const agent = createInvestorAgent({
    api: shared.createApiClient({ baseUrl: need("BACKEND_URL") }),
    getScore: createScoreReader(scoreApi, payScore),
    rules: rulesFromEnv(),
    dryRun,
    txUrl: (h) => `${active.explorerUrl}/tx/${h}`,
    buy: async (id, price) => {
      if (!wallet || !account) throw new Error("no wallet (DRY_RUN?)");
      const send = async (hash: Hex) => {
        const receipt = await reader.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`tx reverted ${hash}`);
        return hash;
      };
      const allowance = await reader.readContract({ address: usdc, abi: shared.erc20Abi, functionName: "allowance", args: [account.address, market] });
      if (allowance < price) {
        await send(await wallet.writeContract({ address: usdc, abi: shared.erc20Abi, functionName: "approve", args: [market, price], account, chain }));
      }
      return send(await wallet.writeContract({ address: market, abi: MARKET_ABI, functionName: "fund", args: [id], account, chain }));
    },
  });

  process.on("SIGINT", () => { console.log("stopping after this loop"); agent.stop(); });
  console.log(`investor agent started dryRun=${dryRun}`);
  await agent.run(Number(process.env.INVESTOR_AGENT_POLL_INTERVAL_MS ?? 20_000));
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
