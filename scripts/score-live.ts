import { payAndGet } from "@invoiceagent/shared/payAndGet";
import { activeChain } from "@invoiceagent/shared";

async function main() {
  const paidApiUrl = process.env.PAID_API_URL || "http://localhost:4020/score";
  // Default: the deployed demo BuyerVault. Payer: INVESTOR_PRIVATE_KEY (or BASE_INVESTOR_PRIVATE_KEY), paying USDC on Base.
  const { contracts } = await import("@invoiceagent/shared");
  const targetVault = (process.env.TARGET_VAULT || contracts.buyerVault) as `0x${string}`;

  const queryUrl = `${paidApiUrl}?vault=${targetVault}`;
  console.log(`[score-live] Fetching x402 credit score from: ${queryUrl}`);

  const result = await payAndGet(queryUrl, {
    privateKey: process.env.INVESTOR_PRIVATE_KEY || process.env.BASE_INVESTOR_PRIVATE_KEY,
    policy: {
      perCallCap: "500000", // 0.50 USDC
      dailyBudget: "5000000", // 5 USDC
    },
    onAudit: (evt) => {
      console.log(`[score-live audit] ${evt.type}: ${JSON.stringify(evt)}`);
    },
  });

  if (!result.ok) {
    console.error(`[score-live error] ${result.reason}`);
    process.exit(1);
  }

  console.log(`[score-live success] Received score report:`, result.data);
  if (result.txId) {
    console.log(`[score-live Basescan] ${activeChain.explorerUrl}/tx/${result.txId}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

