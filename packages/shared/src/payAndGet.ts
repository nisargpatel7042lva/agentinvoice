// Real x402 on Base: request -> 402 challenge -> check our spending policy -> sign a USDC authorization -> retry -> settled.
// Exact scheme on EVM: the payer signs an EIP-3009 transferWithAuthorization for USDC (no gas, no approve), and the
// facilitator submits it. Amounts are USDC base units (6 decimals); networks are CAIP-2 ids (eip155:84532 / eip155:8453).
// Import from "@invoiceagent/shared/payAndGet" (agents and scripts only).
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import { activeChain } from "./chain";
import type { PayPolicy } from "./types";
import { USDC_BY_CHAIN } from "./usdc";

type PaymentRequired = ReturnType<x402HTTPClient["getPaymentRequiredResponse"]>;
type Requirement = PaymentRequired["accepts"][number];

export interface PayAndGetOptions {
  /** Spending rules. Amounts in USDC base units (6 decimals); allowedPayTo are 0x addresses. */
  policy?: Partial<PayPolicy>;
  /** The payer's private key (0x + 64 hex). Only used to sign the payment authorization. */
  privateKey?: string;
  /** CAIP-2 network to pay on. Defaults to the active chain. */
  network?: string;
  onAudit?: (event: { type: string; url: string; amount?: string; reason?: string; txId?: string }) => Promise<void> | void;
  /** Injection points for tests. */
  fetch?: typeof fetch;
  signPayment?: (paymentRequired: PaymentRequired) => Promise<Record<string, string>>;
}

export type PayAndGetResult<T> = { ok: true; data: T; txId?: string; amount?: string } | { ok: false; reason: string; status?: number };

let spend = { day: Math.floor(Date.now() / 86_400_000), spent: 0n };
export function getSpentToday(): bigint {
  const day = Math.floor(Date.now() / 86_400_000);
  if (day !== spend.day) spend = { day, spent: 0n };
  return spend.spent;
}
export function resetSpentTodayForTesting(): void {
  spend = { day: Math.floor(Date.now() / 86_400_000), spent: 0n };
}

function makeSigner(opts: PayAndGetOptions) {
  if (!opts.privateKey || !/^0x[0-9a-fA-F]{64}$/.test(opts.privateKey)) return null;
  const account = privateKeyToAccount(opts.privateKey as `0x${string}`);
  const http = new x402HTTPClient(new x402Client().register("eip155:*", new ExactEvmScheme(account)));
  return async (pr: PaymentRequired) => http.encodePaymentSignatureHeader(await http.createPaymentPayload(pr));
}

function usdcOn(network: string): string | undefined {
  const id = Number(network.split(":")[1]);
  return USDC_BY_CHAIN[id];
}

/** Policy check on the real requirement, before anything is signed. Returns a refusal reason or null. */
function refuse(req: Requirement, url: URL, policy: Partial<PayPolicy> | undefined, network: string): string | null {
  if (req.network !== network) return `Network ${req.network} is not ${network}`;
  const usdc = usdcOn(network);
  if (!usdc || req.asset.toLowerCase() !== usdc.toLowerCase()) return `Asset ${req.asset} is not USDC on ${network}`;
  const amount = BigInt(req.amount);
  if (policy?.allowedHosts?.length && !policy.allowedHosts.some((h) => h === url.host || h === url.hostname)) return `Host ${url.hostname} not allowed by policy`;
  if (policy?.perCallCap && amount > BigInt(policy.perCallCap)) return `Requested payment ${amount} exceeds per-call cap ${policy.perCallCap}`;
  if (policy?.dailyBudget && getSpentToday() + amount > BigInt(policy.dailyBudget)) return `Daily budget exhausted (${getSpentToday()} + ${amount} > ${policy.dailyBudget})`;
  if (policy?.allowedPayTo?.length && !policy.allowedPayTo.some((a) => a.toLowerCase() === req.payTo.toLowerCase())) return `Recipient ${req.payTo} not allowed`;
  return null;
}

export async function payAndGet<T>(url: string, opts: PayAndGetOptions = {}): Promise<PayAndGetResult<T>> {
  const f = opts.fetch ?? fetch;
  const network = opts.network ?? activeChain.network;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return { ok: false, reason: `Invalid URL: ${url}` };
  }
  if (opts.policy?.allowedHosts?.length && !opts.policy.allowedHosts.some((h) => h === target.host || h === target.hostname)) {
    const reason = `Host ${target.hostname} not allowed by policy`;
    await opts.onAudit?.({ type: "x402.refusal", url, reason });
    return { ok: false, reason };
  }

  let first: Response;
  try {
    first = await f(url);
  } catch (e) {
    return { ok: false, reason: `Network request failed: ${(e as Error).message}` };
  }
  if (first.ok) return { ok: true, data: (await first.json()) as T };
  if (first.status !== 402) return { ok: false, status: first.status, reason: `HTTP ${first.status}: ${await first.text().catch(() => "")}` };

  // Read the 402 challenge with the official client (PAYMENT-REQUIRED header, JSON body as fallback).
  const reader = new x402HTTPClient(new x402Client());
  let pr: PaymentRequired;
  try {
    pr = reader.getPaymentRequiredResponse((h) => first.headers.get(h), await first.clone().json().catch(() => undefined));
  } catch {
    return { ok: false, status: 402, reason: "The server answered 402 without valid x402 payment requirements" };
  }
  const req = pr.accepts.find((a) => a.network === network) ?? pr.accepts[0];
  if (!req) return { ok: false, status: 402, reason: "No payment option offered" };

  const reason = refuse(req, target, opts.policy, network);
  if (reason) {
    await opts.onAudit?.({ type: "x402.refusal", url, amount: req.amount, reason });
    return { ok: false, reason };
  }

  const sign = opts.signPayment ?? makeSigner(opts);
  if (!sign) return { ok: false, reason: "No payer configured: set the payer's private key" };

  let headers: Record<string, string>;
  try {
    headers = await sign({ ...pr, accepts: [req] });
  } catch (e) {
    return { ok: false, reason: `Could not sign the payment: ${(e as Error).message}` };
  }

  const paid = await f(url, { headers });
  if (!paid.ok) {
    // A refused payment comes back as a fresh 402 whose challenge carries the facilitator's reason.
    const body = await paid.clone().json().catch(() => undefined);
    const why = (() => {
      try {
        return reader.getPaymentRequiredResponse((h) => paid.headers.get(h), body).error ?? "";
      } catch {
        return "";
      }
    })();
    const reason = `Paid request failed with HTTP ${paid.status}${why ? `: ${why}` : ""}`;
    await opts.onAudit?.({ type: "x402.failed", url, amount: req.amount, reason });
    return { ok: false, status: paid.status, reason };
  }

  let txId: string | undefined;
  try {
    txId = reader.getPaymentSettleResponse((h) => paid.headers.get(h)).transaction || undefined;
  } catch {
    txId = undefined; // settled resource without a receipt header: still paid, just no tx hash to show
  }
  spend.spent = getSpentToday() + BigInt(req.amount);
  await opts.onAudit?.({ type: "x402.payment", url, amount: req.amount, txId });
  return { ok: true, data: (await paid.json()) as T, txId, amount: req.amount };
}
