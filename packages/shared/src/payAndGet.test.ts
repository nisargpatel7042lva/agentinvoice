import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { payAndGet, getSpentToday, resetSpentTodayForTesting } from "./payAndGet";

const URL_ = "http://score.test/score?vault=0x2222222222222222222222222222222222222222";
const PAY_TO = "0x5005000000000000000000000000000000005005";
const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const TX = `0x${"9a".repeat(32)}`;

// A real x402 v2 challenge, as @x402/express sends it (PAYMENT-REQUIRED header).
function challenge(amount: string, over: Record<string, unknown> = {}) {
  const pr = {
    x402Version: 2,
    error: "Payment required",
    resource: { url: URL_, description: "score", mimeType: "application/json" },
    accepts: [{ scheme: "exact", network: "eip155:84532", asset: USDC, amount, payTo: PAY_TO, maxTimeoutSeconds: 60, extra: { name: "USDC", version: "2" }, ...over }],
  };
  return new Response(JSON.stringify({}), { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr as never) } });
}

function settled(body: unknown) {
  const receipt = { success: true, transaction: TX, network: "eip155:84532", payer: "0x9001000000000000000000000000000000009001" };
  return new Response(JSON.stringify(body), { status: 200, headers: { "PAYMENT-RESPONSE": encodePaymentResponseHeader(receipt as never) } });
}

const signPayment = vi.fn(async () => ({ "PAYMENT-SIGNATURE": "signed-by-test" }));

beforeEach(() => {
  resetSpentTodayForTesting();
  signPayment.mockClear();
});

describe("payAndGet: real x402 flow with spending controls", () => {
  it("refuses a host outside the policy without sending anything", async () => {
    const f = vi.fn();
    const r = await payAndGet(URL_, { fetch: f, policy: { allowedHosts: ["other.test"] }, signPayment });
    expect(r).toEqual({ ok: false, reason: "Host score.test not allowed by policy" });
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses above the per-call cap before signing", async () => {
    const f = vi.fn(async () => challenge("20000000"));
    const r = await payAndGet(URL_, { fetch: f, policy: { perCallCap: "10000000" }, signPayment });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/exceeds per-call cap/);
    expect(signPayment).not.toHaveBeenCalled();
  });

  it("refuses a recipient that is not allowed, a non-USDC asset, or another network", async () => {
    const run = (res: Response, policy = {}) => payAndGet(URL_, { fetch: vi.fn(async () => res), policy, signPayment });
    expect(await run(challenge("1000"), { allowedPayTo: ["0x0000000000000000000000000000000000000001"] })).toMatchObject({ ok: false, reason: `Recipient ${PAY_TO} not allowed` });
    expect(await run(challenge("1000", { asset: "0x0000000000000000000000000000000000000123" }))).toMatchObject({ ok: false, reason: "Asset 0x0000000000000000000000000000000000000123 is not USDC on eip155:84532" });
    expect(await run(challenge("1000", { network: "eip155:1" }))).toMatchObject({ ok: false });
    expect(signPayment).not.toHaveBeenCalled();
  });

  it("signs, retries with the payment header, returns data and the settlement tx, and tracks the daily budget", async () => {
    const calls: RequestInit[] = [];
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      calls.push(init ?? {});
      return init?.headers ? settled({ band: "A" }) : challenge("5000000");
    });
    const audit = vi.fn();
    const r = await payAndGet<{ band: string }>(URL_, { fetch: f as never, policy: { dailyBudget: "8000000" }, signPayment, onAudit: audit });
    expect(r).toEqual({ ok: true, data: { band: "A" }, txId: TX, amount: "5000000" });
    expect(calls[1].headers).toEqual({ "PAYMENT-SIGNATURE": "signed-by-test" });
    expect(getSpentToday()).toBe(5_000_000n);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ type: "x402.payment", amount: "5000000" }));

    const second = await payAndGet(URL_, { fetch: f as never, policy: { dailyBudget: "8000000" }, signPayment });
    expect(second.ok).toBe(false);
    expect(!second.ok && second.reason).toMatch(/Daily budget exhausted/);
  });

  it("refuses to pay with no payer configured, and passes free responses through", async () => {
    const noPayer = await payAndGet(URL_, { fetch: vi.fn(async () => challenge("1000")) });
    expect(noPayer).toMatchObject({ ok: false, reason: expect.stringMatching(/No payer configured/) });
    const free = await payAndGet(URL_, { fetch: vi.fn(async () => new Response(JSON.stringify({ hi: 1 }), { status: 200 })) });
    expect(free).toEqual({ ok: true, data: { hi: 1 } });
  });

  it("signs a real EIP-3009 USDC authorization with a plain private key", async () => {
    let header: Record<string, string> | undefined;
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.headers) {
        header = init.headers as Record<string, string>;
        return settled({ band: "B" });
      }
      return challenge("10000");
    });
    // Anvil's first public dev key: local test only, holds nothing.
    const r = await payAndGet(URL_, { fetch: f as never, privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" });
    expect(r.ok).toBe(true);
    const value = Object.values(header ?? {})[0];
    const payload = JSON.parse(Buffer.from(value, "base64").toString());
    expect(payload.accepted.network).toBe("eip155:84532");
    expect(payload.payload.authorization.from.toLowerCase()).toBe("0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");
    expect(payload.payload.authorization.to).toBe(PAY_TO);
    expect(payload.payload.authorization.value).toBe("10000");
    expect(payload.payload.signature).toMatch(/^0x[0-9a-f]{130}$/);
  });

  it("reports the facilitator's reason when a signed payment is refused", async () => {
    const refused = () => {
      const pr = { x402Version: 2, error: "invalid_exact_evm_payload_signature", resource: { url: URL_, description: "score", mimeType: "application/json" }, accepts: [] };
      return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr as never) } });
    };
    const f = vi.fn(async (_u: string, init?: RequestInit) => (init?.headers ? refused() : challenge("1000")));
    const r = await payAndGet(URL_, { fetch: f as never, signPayment });
    expect(r).toEqual({ ok: false, status: 402, reason: "Paid request failed with HTTP 402: invalid_exact_evm_payload_signature" });
    expect(getSpentToday()).toBe(0n);
  });
});
