/**
 * scripts/x402-pay.ts
 *
 * A live paid request on Base Sepolia over x402:
 * 1. Starts the paid-api locally (payments go to PAY_TO, default BASE_DEPLOYER_ADDRESS).
 * 2. GET /ping without payment -> HTTP 402 with a USDC requirement.
 * 3. payAndGet signs an EIP-3009 USDC authorization with the investor key (no gas needed by the payer).
 * 4. Retries; the facilitator (https://x402.org/facilitator by default) verifies and settles on Base Sepolia.
 * 5. Prints the settlement tx and its Basescan link.
 *
 * Usage (bun loads .env; keys are never printed):
 *   bun scripts/x402-pay.ts
 * Env: BASE_INVESTOR_PRIVATE_KEY (payer), PAY_TO or BASE_DEPLOYER_ADDRESS (receiver), optional FACILITATOR_URL, PING_PRICE.
 */
import type { Server } from "node:http";
import { activeChain } from "../packages/shared/src/chain.js";
import { payAndGet } from "../packages/shared/src/payAndGet.js";
import { buildPaidExpressApp } from "../services/paid-api/src/expressApp.js";

async function main() {
  const payer = process.env.INVESTOR_PRIVATE_KEY || process.env.BASE_INVESTOR_PRIVATE_KEY;
  const payTo = process.env.PAY_TO || process.env.BASE_DEPLOYER_ADDRESS;
  if (!payer) throw new Error("Set BASE_INVESTOR_PRIVATE_KEY (the payer) in .env");
  if (!payTo) throw new Error("Set PAY_TO or BASE_DEPLOYER_ADDRESS (the receiver) in .env");

  const app = buildPaidExpressApp({ payTo, loadInvoices: async () => [] });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const url = `http://127.0.0.1:${port}/ping`;
  console.log(`paid-api on ${url} · ${activeChain.name} · payTo ${payTo}`);

  try {
    const unpaid = await fetch(url);
    console.log(`unpaid request -> HTTP ${unpaid.status}`);

    const result = await payAndGet<{ pong: boolean }>(url, {
      privateKey: payer,
      policy: { perCallCap: "100000", allowedPayTo: [payTo as `0x${string}`] }, // never more than 0.10 USDC, only to payTo
      onAudit: (e) => console.log(`audit ${e.type}${e.amount ? ` amount=${e.amount}` : ""}${e.reason ? ` reason="${e.reason}"` : ""}`),
    });
    if (!result.ok) throw new Error(result.reason);
    console.log(`paid request -> ${JSON.stringify(result.data)}`);
    console.log(`amount: ${result.amount} USDC base units`);
    console.log(`settlement tx: ${result.txId ?? "(no receipt header)"}`);
    if (result.txId) console.log(`${activeChain.explorerUrl}/tx/${result.txId}`);
  } finally {
    server.close();
  }
}

main().catch((e) => {
  console.error(`x402-pay failed: ${(e as Error).message}`);
  process.exit(1);
});
