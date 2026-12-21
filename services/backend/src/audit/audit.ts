import type { AuditEvent, Status } from "@invoiceagent/shared";
import { createHash } from "node:crypto";
import type Database from "better-sqlite3";

// Every important event is written to the audit log (a table in the backend database) so anyone can audit what the agents did.
// Each row carries a sha256 of its canonical JSON. Rows carry ids and counts only: no personal data, no subjects, no tokens or keys.

export const AUDIT_TYPES = [
  "invoice.created",
  "invoice.accepted",
  "invoice.funded",
  "invoice.paid",
  "invoice.late",
  "invoice.defaulted",
  "invoice.claimed",
  "approval.started",
  "approval.approved",
  "approval.rejected", // the spec calls a refused approval "rejected" (the older plan said "denied")
  "approval.expired",
  "x402.payment",
  "agent.decision",
] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

export interface AuditInput {
  type: AuditType;
  invoiceId: string | null;
  data: Record<string, unknown>;
}

export interface AuditMessage extends AuditInput {
  ts: number; // unix seconds
  payloadHash: string; // sha256 of the canonical JSON of { type, invoiceId, data, ts }
}

const STATUS_EVENT: Record<Status, AuditType> = {
  Pending: "invoice.created",
  Open: "invoice.accepted",
  Funded: "invoice.funded",
  Paid: "invoice.paid",
  Late: "invoice.late",
  Defaulted: "invoice.defaulted",
  Claimed: "invoice.claimed",
};
export const auditEventForStatus = (status: Status): AuditType => STATUS_EVENT[status];

const FORBIDDEN_KEY = /(email|subject|token|secret|private|password|mnemonic|seed)/i;

function assertNoForbidden(value: unknown): void {
  if (Array.isArray(value)) return value.forEach(assertNoForbidden);
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(k)) throw new Error(`forbidden audit field: ${k}`);
      assertNoForbidden(v);
    }
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export const hashPayload = (p: { type: string; invoiceId: string | null; data: Record<string, unknown>; ts: number }): string =>
  createHash("sha256").update(canonical(p)).digest("hex");

export function buildMessage(input: AuditInput, ts: number): AuditMessage {
  assertNoForbidden(input.data);
  const body = { type: input.type, invoiceId: input.invoiceId, data: input.data, ts };
  return { ...body, payloadHash: hashPayload(body) };
}

/** Appends one event to the audit log. Never throws: an audit failure must not break the main action. Returns the row's seq, or null. */
export function recordAudit(db: Database.Database, input: AuditInput, now = Math.floor(Date.now() / 1000)): number | null {
  try {
    const m = buildMessage(input, now);
    const res = db
      .prepare("INSERT INTO audit_events (ts, type, invoice_id, data, payload_hash) VALUES (?, ?, ?, ?, ?)")
      .run(m.ts, m.type, m.invoiceId, JSON.stringify(m.data), m.payloadHash);
    return Number(res.lastInsertRowid);
  } catch {
    return null;
  }
}

/** Newest first, as GET /api/audit returns them. */
export function readAuditEvents(db: Database.Database, limit = 50): AuditEvent[] {
  const rows = db.prepare("SELECT seq, ts, type, invoice_id, data, payload_hash FROM audit_events ORDER BY seq DESC LIMIT ?").all(limit) as {
    seq: number;
    ts: number;
    type: string;
    invoice_id: string | null;
    data: string;
    payload_hash: string;
  }[];
  return rows.map((r) => ({ seq: r.seq, ts: r.ts, payloadHash: r.payload_hash, type: r.type, invoiceId: r.invoice_id, data: JSON.parse(r.data) as Record<string, unknown> }));
}
