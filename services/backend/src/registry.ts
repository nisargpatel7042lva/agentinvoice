import type Database from "better-sqlite3";
import { agentRegistryAbi } from "@invoiceagent/shared";
import { decodeEventLog, type Hex } from "viem";
import { getMeta, setMeta } from "./db.js";
import type { RawLog } from "./indexer.js";

// Mirrors AgentRegistry (handle -> vault) into the agents table so GET /api/agents is one cheap query. The chain stays the
// source of truth: a name is trusted only after the website reads isActive from the registry.

export interface RegistryReader {
  getBlockNumber(): Promise<bigint>;
  getLogs(fromBlock: bigint, toBlock: bigint): Promise<RawLog[]>;
}

export interface RegistrySyncOptions {
  db: Database.Database;
  reader: RegistryReader;
  startBlock?: bigint;
  maxRange?: bigint;
  now?: () => number;
}

export async function syncRegistry({ db, reader, startBlock, maxRange = 2000n, now = () => Math.floor(Date.now() / 1000) }: RegistrySyncOptions): Promise<number> {
  const head = await reader.getBlockNumber();
  const last = getMeta(db, "registry_last_block");
  let from = last !== null ? BigInt(last) + 1n : (startBlock ?? head);
  if (from < 0n) from = 0n;
  let applied = 0;
  for (let start = from; start <= head; start += maxRange) {
    const end = start + maxRange - 1n < head ? start + maxRange - 1n : head;
    const logs = await reader.getLogs(start, end);
    db.transaction(() => {
      for (const l of logs) applied += apply(db, l, now());
    })();
  }
  setMeta(db, "registry_last_block", head.toString());
  return applied;
}

function apply(db: Database.Database, log: RawLog, ts: number): number {
  let ev;
  try {
    ev = decodeEventLog({ abi: agentRegistryAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
  } catch {
    return 0; // not one of ours
  }
  const a = ev.args as unknown as Record<string, unknown>;
  if (ev.eventName === "AgentRegistered") {
    db.prepare("DELETE FROM agents WHERE vault = ? OR handle = ?").run(a.vault, a.handle);
    db.prepare("INSERT INTO agents (handle, vault, sponsor, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(a.handle, a.vault, a.sponsor, Number(a.expiresAt), ts);
    return 1;
  }
  if (ev.eventName === "AgentRenewed") {
    return db.prepare("UPDATE agents SET expires_at = ?, updated_at = ? WHERE handle = ?").run(Number(a.expiresAt), ts, a.handle).changes;
  }
  if (ev.eventName === "AgentRevoked") {
    return db.prepare("DELETE FROM agents WHERE handle = ?").run(a.handle).changes;
  }
  return 0;
}
