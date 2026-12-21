import { EnsReadError, readAgentFromRegistry, scoreFromInvoices, type Address, type EnsAgent, type BuyerScore } from "@invoiceagent/shared";
import type { EnsState } from "@/components/EnsPanel";
import { loadAllInvoices, loadEverLateIds, readDailyLimit } from "./credit";

/** Paid, late and defaulted counts for a vault, from the indexed InvoiceMarket events. A failed read counts as no history. */
async function historyFor(vault: string) {
  const all = (await loadAllInvoices().catch(() => null)) ?? [];
  const mine = all.filter((i) => i.buyerVault.toLowerCase() === vault.toLowerCase());
  const count = (...s: string[]) => mine.filter((i) => s.includes(i.status)).length;
  return { paid: count("Paid", "Claimed"), late: count("Late"), defaulted: count("Defaulted") };
}

/** Live AgentRegistry read on Base; any failure is "unreachable", never a guess. */
export async function loadEnsByName(name: string): Promise<EnsState> {
  try {
    const first = await readAgentFromRegistry(name);
    return toState(await readAgentFromRegistry(name, await historyFor(first.vault)));
  } catch (e) {
    return e instanceof EnsReadError ? { kind: "missing" } : { kind: "unreachable" };
  }
}

// vault -> registered handle, from the backend's mirror of AgentRegistry. Short cache: the list is tiny and read on every page.
const NAMES_TTL_MS = 30_000;
let namesCache: { at: number; byVault: Map<string, string> } | null = null;

/** Handles registered for vaults. A failed read is an empty list, never a guess. */
export async function registeredNames(): Promise<Map<string, string>> {
  if (namesCache && Date.now() - namesCache.at < NAMES_TTL_MS) return namesCache.byVault;
  const base = (process.env.NEXT_PUBLIC_BACKEND_URL ?? "").replace(/\/$/, "");
  const byVault = new Map<string, string>();
  if (base) {
    try {
      const r = await fetch(`${base}/api/agents`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      const j = (await r.json()) as { agents?: { vault: string; name: string }[] };
      for (const a of j.agents ?? []) byVault.set(a.vault.toLowerCase(), a.name);
    } catch {
      return namesCache?.byVault ?? byVault; // keep the last list if the backend blips
    }
  }
  namesCache = { at: Date.now(), byVault };
  return byVault;
}

export async function loadEnsByVault(vault: string): Promise<EnsState> {
  // Candidates: the handle the backend mirrored for this vault, then the configured demo handle. A handle is accepted only if the registry points it at this vault.
  const registered = (await registeredNames()).get(vault.toLowerCase());
  const candidates = [...new Set([registered, process.env.NEXT_PUBLIC_DEMO_AGENT_HANDLE].filter((n): n is string => Boolean(n)))];
  if (candidates.length === 0) return { kind: "unreachable" };
  let sawUnreachable = false;
  for (const name of candidates) {
    try {
      const agent = await readAgentFromRegistry(name, await historyFor(vault));
      if (agent.vault.toLowerCase() === vault.toLowerCase()) return toState(agent);
    } catch (e) {
      if (!(e instanceof EnsReadError)) sawUnreachable = true;
    }
  }
  return sawUnreachable ? { kind: "unreachable" } : { kind: "missing" };
}

export function toState(agent: EnsAgent, now = Date.now() / 1000): EnsState {
  if (agent.status === "defaulted" || agent.status === "paused") return { kind: "present", agent };
  if (agent.expiresAt <= now) return { kind: "expired", agent };
  return { kind: "present", agent };
}

/** Buyer score loader backed by invoices, audit events, and credit report. */
export async function loadScore(vault: string): Promise<BuyerScore | null> {
  const invoices = await loadAllInvoices();
  if (!invoices) return null;
  const addr = vault.toLowerCase() as Address;
  const [everLateIds, dailyLimit] = await Promise.all([loadEverLateIds(), readDailyLimit(addr)]);
  return scoreFromInvoices(addr, invoices, Math.floor(Date.now() / 1000), {
    everLateIds,
    dailyLimit,
  });
}
