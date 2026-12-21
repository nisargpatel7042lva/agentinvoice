import { EnsReadError, readAgentFromRegistry, type Address, type EnsAgent } from "@invoiceagent/shared";

/** What the create form learns about the buyer the supplier typed. Never a guess: a failed read is "unreachable". */
export type BuyerLookup =
  | { kind: "ok"; vault: Address; name?: string; agent?: EnsAgent }
  | { kind: "notfound" }
  | { kind: "unreachable" };

const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);
const isHandle = (v: string) => /^[a-z0-9]([a-z0-9-]{1,30})[a-z0-9]$/.test(v);

/** A 0x vault address is used as typed. A handle (like acme-buyer) is read live from AgentRegistry on Base. */
export async function lookupBuyer(input: string): Promise<BuyerLookup> {
  const v = input.trim().toLowerCase();
  if (!v) return { kind: "notfound" };
  if (isAddress(v)) return { kind: "ok", vault: v as Address };
  if (!isHandle(v)) return { kind: "notfound" };
  try {
    const agent = await readAgentFromRegistry(v);
    return { kind: "ok", vault: agent.vault, name: agent.name, agent };
  } catch (e) {
    // The handle is not registered: the supplier typed something that is not a buyer agent.
    if (e instanceof EnsReadError) return { kind: "notfound" };
    return { kind: "unreachable" };
  }
}
