import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import type { SupportedResponse, VerifyResponse, SettleResponse } from "@x402/core/types";
import type { FacilitatorClient } from "@x402/core/server";
import { buildPaidExpressApp } from "./expressApp.js";

// Helper to invoke Express middleware in-memory without loopback network restrictions
interface MockRes extends EventEmitter {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  setHeader: (k: string, v: string) => void;
  getHeader: (k: string) => string | undefined;
  status: (code: number) => MockRes;
  json: (data: unknown) => MockRes;
  send: (data: unknown) => MockRes;
  end: (data?: unknown) => MockRes;
}

function makeMockRes(): { res: MockRes; done: Promise<MockRes> } {
  let resolve: (res: MockRes) => void;
  const done = new Promise<MockRes>((r) => {
    resolve = r;
  });

  const res = new EventEmitter() as MockRes;
  res.statusCode = 200;
  res.headers = {};
  res.setHeader = (k, v) => {
    res.headers[k.toLowerCase()] = v;
  };
  res.getHeader = (k) => res.headers[k.toLowerCase()];
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.body = data;
    resolve(res);
    return res;
  };
  res.send = (data) => {
    res.body = data;
    resolve(res);
    return res;
  };
  res.end = (data) => {
    if (data && !res.body) res.body = data;
    resolve(res);
    return res;
  };

  return { res, done };
}

function makeMockReq(options: { url?: string; headers?: Record<string, string> }) {
  return {
    method: "GET",
    url: options.url || "/ping",
    headers: options.headers || { host: "localhost:4020" },
    connection: { encrypted: false },
    socket: { encrypted: false },
    get(name: string) {
      return (this.headers as Record<string, string>)[name.toLowerCase()];
    },
  };
}

function dispatch(app: unknown, req: unknown, res: unknown): void {
  (app as { handle: (req: unknown, res: unknown) => void }).handle(req, res);
}

describe("x402 Express GET /ping (Prompt 4)", () => {
  const mockFacilitator: FacilitatorClient = {
    getSupported: async (): Promise<SupportedResponse> => ({
      kinds: [
        {
          x402Version: 2,
          scheme: "exact",
          network: "eip155:84532",
        },
      ],
      extensions: [],
      signers: { "eip155:*": [] },
    }),
    verify: async (): Promise<VerifyResponse> => ({
      isValid: false,
      invalidReason: "invalid_exact_evm_payload_signature",
      invalidMessage: "Payer signature verification failed",
    }),
    settle: async (): Promise<SettleResponse> => ({
      success: false,
      transaction: "",
      network: "eip155:84532",
      errorReason: "settlement_failed",
    }),
  };

  const app = buildPaidExpressApp({
    payTo: "0x5001000000000000000000000000000000005001",
    price: "10000", // 0.01 USDC
    facilitatorClient: mockFacilitator,
  });

  it("returns 402 with correct PaymentRequired header when unpaid", async () => {
    const req = makeMockReq({ url: "/ping" });
    const { res, done } = makeMockRes();
    dispatch(app, req, res);
    const result = await done;

    expect(result.statusCode).toBe(402);

    const paymentRequiredHeader = result.getHeader("payment-required");
    expect(paymentRequiredHeader).toBeTruthy();

    const paymentRequired = decodePaymentRequiredHeader(paymentRequiredHeader!);
    expect(paymentRequired.x402Version).toBe(2);
    expect(paymentRequired.accepts).toHaveLength(1);

    const requirement = paymentRequired.accepts[0];
    expect(requirement.scheme).toBe("exact");
    expect(requirement.network).toBe("eip155:84532");
    expect(requirement.asset).toBe("0x036CbD53842c5426634e7929541eC2318f3dCF7e"); // Circle USDC on Base Sepolia
    expect(requirement.amount).toBe("10000"); // 0.01 USDC
    expect(requirement.payTo).toBe("0x5001000000000000000000000000000000005001");
    expect(requirement.extra).toMatchObject({ name: "USDC", version: "2" }); // EIP-712 domain the payer signs over
  });

  it("rejects malformed payment header with 402 Payment Required", async () => {
    const req = makeMockReq({
      url: "/ping",
      headers: {
        host: "localhost:4020",
        "payment-signature": "not-valid-base64-json!!!",
      },
    });
    const { res, done } = makeMockRes();
    dispatch(app, req, res);
    const result = await done;

    expect(result.statusCode).toBe(402);
  });

  it("rejects forged or invalid payment payload with 402", async () => {
    const fakePayload = Buffer.from(
      JSON.stringify({
        x402Version: 2,
        accepted: {
          scheme: "exact",
          network: "eip155:84532",
          asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
          amount: "10000",
          payTo: "0x5001000000000000000000000000000000005001",
          extra: { name: "USDC", version: "2" },
        },
        payload: { signature: "0xdead", authorization: {} },
      }),
    ).toString("base64");

    const req = makeMockReq({
      url: "/ping",
      headers: {
        host: "localhost:4020",
        "payment-signature": fakePayload,
      },
    });
    const { res, done } = makeMockRes();
    dispatch(app, req, res);
    const result = await done;

    expect(result.statusCode).toBe(402);
  });
});
