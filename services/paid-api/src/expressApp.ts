import express, { type Express } from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient, type FacilitatorClient } from "@x402/core/server";
import { activeChain, AddressSchema, createApiClient, scoreFromInvoices, usdcFor, type Address, type AuditEvent, type Invoice } from "@invoiceagent/shared";

export interface PaidExpressConfig {
  /** 0x address that receives payments (required: no silent default). */
  payTo?: string;
  /** GET /ping price in USDC base units (6 decimals; default 10000 = 0.01 USDC). */
  price?: string;
  /** GET /score price in USDC base units (default 50000 = 0.05 USDC). */
  scorePrice?: string;
  /** CAIP-2 network, e.g. eip155:84532. Defaults to the active chain. */
  network?: `eip155:${number}`;
  facilitatorUrl?: string;
  facilitatorClient?: FacilitatorClient;
  /** Where invoice history comes from. Default: the backend at BACKEND_URL. */
  loadInvoices?: () => Promise<Invoice[]>;
  /** Where audit events come from (for late payment detection). Default: the backend at BACKEND_URL. */
  loadAudit?: () => Promise<AuditEvent[]>;
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** EIP-712 domain of Circle's USDC per chain, which the payer signs over (EIP-3009). */
const USDC_DOMAIN: Record<number, { name: string; version: string }> = {
  84532: { name: "USDC", version: "2" },
  8453: { name: "USD Coin", version: "2" },
};

export function buildPaidExpressApp(config?: PaidExpressConfig): Express {
  const payTo = config?.payTo || process.env.PAY_TO;
  // Never fall back to a made-up address: payments would go to a stranger.
  if (!payTo || !EVM_ADDRESS.test(payTo)) {
    throw new Error("PAY_TO must be the 0x address that receives x402 payments.");
  }
  const NETWORK = config?.network ?? activeChain.network;
  const chainId = Number(NETWORK.split(":")[1]);
  const usdc = usdcFor(chainId);
  const domain = USDC_DOMAIN[chainId];
  if (!usdc || !domain) throw new Error(`No USDC configured for ${NETWORK}`);
  const price = config?.price || process.env.PING_PRICE || "10000"; // 0.01 USDC
  const scorePrice = config?.scorePrice || process.env.SCORE_PRICE || "50000"; // 0.05 USDC
  // The public x402.org facilitator serves Base Sepolia. Mainnet needs a production facilitator (FACILITATOR_URL).
  const facilitatorUrl = config?.facilitatorUrl || process.env.FACILITATOR_URL || "https://x402.org/facilitator";
  const facilitatorClient = config?.facilitatorClient || new HTTPFacilitatorClient({ url: facilitatorUrl });

  const backend = createApiClient({ baseUrl: process.env.BACKEND_URL });
  const loadInvoices = config?.loadInvoices ?? (() => backend.listInvoices());
  const loadAudit = config?.loadAudit ?? (() => backend.listAudit());

  const resourceServer = new x402ResourceServer(facilitatorClient).register("eip155:*", new ExactEvmScheme());
  const accepts = (amount: string) => [{ scheme: "exact", price: { amount, asset: usdc, extra: domain }, network: NETWORK, payTo }] as const;

  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "paid-api", payTo, network: NETWORK });
  });

  // Reject bad input before asking anyone to pay.
  app.use("/score", (req, res, next) => {
    const vault = String(req.query.vault ?? "");
    if (!AddressSchema.safeParse(vault).success) {
      res.status(400).json({ error: "vault must be a 0x + 40 hex address" });
      return;
    }
    next();
  });

  app.use(
    paymentMiddleware(
      {
        "GET /ping": { accepts: [...accepts(price)], description: "Ping paid health check endpoint", mimeType: "application/json" },
        "GET /score": {
          accepts: [...accepts(scorePrice)],
          description: "Credit score for a buyer vault, computed from its on-chain invoice history",
          mimeType: "application/json",
        },
      },
      resourceServer,
    ),
  );

  app.get("/ping", (_req, res) => {
    res.status(200).json({ pong: true, service: "paid-api", payTo, timestamp: Date.now() });
  });

  // Only reached after the payment is verified; the middleware settles it once we answer successfully.
  app.get("/score", async (req, res) => {
    try {
      const [invoices, auditEvents] = await Promise.all([
        loadInvoices(),
        loadAudit().catch(() => [] as AuditEvent[]),
      ]);
      const everLateIds = new Set<string>();
      for (const ev of auditEvents) {
        if (ev.type === "invoice.late" && ev.invoiceId) {
          everLateIds.add(ev.invoiceId);
        }
      }
      const vault = String(req.query.vault) as Address;
      res.status(200).json(
        scoreFromInvoices(vault, invoices, Math.floor(Date.now() / 1000), {
          everLateIds,
        })
      );
    } catch {
      res.status(503).json({ error: "invoice history unavailable" });
    }
  });

  return app;
}
