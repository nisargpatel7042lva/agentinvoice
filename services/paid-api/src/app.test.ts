import { describe, expect, it, vi } from "vitest";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import type { SettleResponse, SupportedResponse, VerifyResponse } from "@x402/core/types";
import { invoiceFixtures, type BuyerScore } from "@invoiceagent/shared";
import { buildPaidExpressApp, computeBand } from "./app.js";
import { dispatch, makeMockReq, makeMockRes } from "./testUtils.js";

const VAULT = "0x2222222222222222222222222222222222222222";
const PAY_TO = "0x5005000000000000000000000000000000005005";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const NET = "eip155:84532";
const TX = `0x${"9a".repeat(32)}`;
const PAYER = "0x9001000000000000000000000000000000009001";

function facilitator(valid: boolean): FacilitatorClient & { settle: ReturnType<typeof vi.fn> } {
  return {
    getSupported: async (): Promise<SupportedResponse> => ({
      kinds: [{ x402Version: 2, scheme: "exact", network: NET }],
      extensions: [],
      signers: { "eip155:*": [] },
    }),
    verify: async (): Promise<VerifyResponse> => (valid ? { isValid: true, payer: PAYER } : { isValid: false, invalidReason: "invalid_exact_evm_payload_signature" }),
    settle: vi.fn(async (): Promise<SettleResponse> => ({ success: true, transaction: TX, network: NET, payer: PAYER })),
  } as never;
}

// A payment for exactly what the server asked for (the facilitator is mocked, so the signature content is not checked here;
// packages/shared/src/payAndGet.test.ts signs a real EIP-3009 authorization).
async function paymentFor(app: unknown, url: string) {
  const challenge = await get(app, url);
  const accepted = decodePaymentRequiredHeader(challenge.getHeader("payment-required")!).accepts[0];
  return Buffer.from(
    JSON.stringify({ x402Version: 2, accepted, payload: { signature: `0x${"11".repeat(65)}`, authorization: { from: PAYER, to: PAY_TO, value: accepted.amount, validAfter: "0", validBefore: "9999999999", nonce: `0x${"22".repeat(32)}` } } }),
  ).toString("base64");
}

async function get(app: unknown, url: string, headers: Record<string, string> = {}) {
  const { res, done } = makeMockRes();
  dispatch(app, makeMockReq({ url, headers: { host: "localhost:4020", ...headers } }), res);
  return done;
}

describe("paid-api GET /score (real x402)", () => {
  it("refuses to start without a real payTo address", () => {
    expect(() => buildPaidExpressApp({ payTo: "0.0.5005", facilitatorClient: facilitator(true) })).toThrow(/PAY_TO/);
    expect(() => buildPaidExpressApp({ facilitatorClient: facilitator(true) })).toThrow(/PAY_TO/);
  });

  it("returns 400 for a bad vault before asking for payment", async () => {
    const app = buildPaidExpressApp({ payTo: PAY_TO, facilitatorClient: facilitator(true), loadInvoices: async () => [] });
    expect((await get(app, "/score?vault=nope")).statusCode).toBe(400);
  });

  it("answers 402 asking for USDC on Base Sepolia when unpaid", async () => {
    const app = buildPaidExpressApp({ payTo: PAY_TO, facilitatorClient: facilitator(true), loadInvoices: async () => [] });
    const res = await get(app, `/score?vault=${VAULT}`);
    expect(res.statusCode).toBe(402);
    const req = decodePaymentRequiredHeader(res.getHeader("payment-required")!).accepts[0];
    expect(req).toMatchObject({ scheme: "exact", network: NET, asset: USDC, amount: "50000", payTo: PAY_TO, extra: { name: "USDC", version: "2" } });
  });

  it("rejects an invalid payment and never computes the score", async () => {
    const load = vi.fn(async () => invoiceFixtures);
    const app = buildPaidExpressApp({ payTo: PAY_TO, facilitatorClient: facilitator(false), loadInvoices: load });
    const payment = await paymentFor(app, `/score?vault=${VAULT}`);
    expect((await get(app, `/score?vault=${VAULT}`, { "payment-signature": payment })).statusCode).toBe(402);
    expect(load).not.toHaveBeenCalled();
  });

  // Settlement (facilitator /settle) is not observable with the in-memory response; the live testnet run covers it.
  it("after a verified payment, returns the score computed from real invoice history", async () => {
    const f = facilitator(true);
    const app = buildPaidExpressApp({ payTo: PAY_TO, facilitatorClient: f, loadInvoices: async () => invoiceFixtures });
    const payment = await paymentFor(app, `/score?vault=${VAULT}`);
    const res = await get(app, `/score?vault=${VAULT}`, { "payment-signature": payment });
    expect(res.statusCode).toBe(200);
    // Fixtures: one invoice per status for this vault → Paid and Claimed count as repaid (2), plus 1 late and 1 defaulted = 50% on time → band C.
    expect(res.body).toMatchObject({ vault: VAULT, paid: 2, late: 1, defaulted: 1, band: "C", onTimeRate: 50, openExposure: "2000000000" });
    const body = res.body as BuyerScore;
    expect(typeof body.creditScore).toBe("number");
    expect(body.credit).toBeDefined();
    expect(body.credit?.score).toBe(body.creditScore);
    expect(body.credit?.factors).toHaveLength(5);
  });
});

describe("computeBand", () => {
  it("bands by on-time rate once there are 3+ settled invoices", () => {
    expect(computeBand(2, 0, 0).band).toBe("New");
    expect(computeBand(10, 0, 0).band).toBe("A");
    expect(computeBand(95, 5, 0).band).toBe("A");
    expect(computeBand(90, 10, 0).band).toBe("B");
    expect(computeBand(70, 30, 0).band).toBe("C");
  });
});
