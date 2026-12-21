import { createPublicClient, http, zeroAddress, type Address } from "viem";
import { activeChain } from "./chain";
import { agentRegistryAbi, buyerVaultAbi, contracts } from "./contracts";
import { EnsAgentSchema } from "./schemas";
import type { EnsAgent } from "./types";

// An agent's public record lives on Base: AgentRegistry maps a handle (like "acme-buyer") to a BuyerVault, and the vault
// itself holds the limits. Nothing is copied into text records, so there is nothing to keep in sync and nothing a third
// party can set. `EnsAgent` is the name the UI already uses for this record; it is no longer tied to ENS.

export type EnsSetter = "sponsor" | "publisher" | "registry";

/** Who may change each field of the agent record. UI permission panels render from this, never hand-typed. */
export const ENS_ROLES: { record: keyof EnsAgent; ens: string; setBy: EnsSetter }[] = [
  { record: "vault", ens: "AgentRegistry vault", setBy: "sponsor" },
  { record: "limit", ens: "BuyerVault dailyLimit", setBy: "sponsor" },
  { record: "threshold", ens: "BuyerVault approvalThreshold", setBy: "sponsor" },
  { record: "paid", ens: "from InvoiceMarket events", setBy: "publisher" },
  { record: "late", ens: "from InvoiceMarket events", setBy: "publisher" },
  { record: "status", ens: "from InvoiceMarket events", setBy: "publisher" },
  { record: "expiresAt", ens: "AgentRegistry expiry", setBy: "registry" },
];

export type EnsReadErrorCode = "missing_record" | "invalid_record" | "not_found";

export class EnsReadError extends Error {
  constructor(
    readonly code: EnsReadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "EnsReadError";
  }
}

export interface AgentRegistryReader {
  /** The registry entry for a handle, or null when the handle is not registered. */
  resolve(handle: string): Promise<{ vault: Address; sponsor: Address; expiresAt: number } | null>;
  /** The handle registered for a vault, or "" when it has none. */
  handleOf(vault: Address): Promise<string>;
  limits(vault: Address): Promise<{ dailyLimit: bigint; approvalThreshold: bigint }>;
}

export function baseRegistryReader(rpcUrl: string = activeChain.rpcUrl, registry: Address = contracts.agentRegistry): AgentRegistryReader {
  const client = createPublicClient({ chain: { id: activeChain.id, name: activeChain.name, nativeCurrency: activeChain.nativeCurrency, rpcUrls: { default: { http: [rpcUrl] } } }, transport: http(rpcUrl) });
  return {
    resolve: async (handle) => {
      const r = (await client.readContract({ address: registry, abi: agentRegistryAbi, functionName: "resolve", args: [handle] })) as { vault: Address; sponsor: Address; expiresAt: bigint | number };
      return r.vault === zeroAddress ? null : { vault: r.vault, sponsor: r.sponsor, expiresAt: Number(r.expiresAt) };
    },
    handleOf: async (vault) => (await client.readContract({ address: registry, abi: agentRegistryAbi, functionName: "handleOf", args: [vault] })) as string,
    limits: async (vault) => {
      const [dailyLimit, approvalThreshold] = await Promise.all([
        client.readContract({ address: vault, abi: buyerVaultAbi, functionName: "dailyLimit" }),
        client.readContract({ address: vault, abi: buyerVaultAbi, functionName: "approvalThreshold" }),
      ]);
      return { dailyLimit: dailyLimit as bigint, approvalThreshold: approvalThreshold as bigint };
    },
  };
}

/** What the invoice history says about the agent: counted from InvoiceMarket events, not typed in by anyone. */
export interface AgentHistory {
  paid: number;
  late: number;
  defaulted: number;
}

export async function readAgentFromRegistry(handle: string, history: AgentHistory = { paid: 0, late: 0, defaulted: 0 }, reader: AgentRegistryReader = baseRegistryReader()): Promise<EnsAgent> {
  const entry = await reader.resolve(handle);
  if (!entry) throw new EnsReadError("not_found", `${handle} is not registered`);
  const { dailyLimit, approvalThreshold } = await reader.limits(entry.vault);
  const parsed = EnsAgentSchema.safeParse({
    name: handle,
    vault: entry.vault,
    limit: dailyLimit.toString(),
    threshold: approvalThreshold.toString(),
    paid: history.paid,
    late: history.late,
    status: history.defaulted > 0 ? "defaulted" : "active",
    expiresAt: entry.expiresAt,
  });
  if (!parsed.success) throw new EnsReadError("invalid_record", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", "));
  return parsed.data;
}

// A handle that was revoked or has passed its expiry is revoked: the agent has no credit line.
export function isRevoked(agent: Pick<EnsAgent, "expiresAt">, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return agent.expiresAt <= nowSeconds;
}
