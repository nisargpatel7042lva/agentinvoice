import { AuditListSchema } from "@invoiceagent/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { openDb } from "../db.js";
import { auditEventForStatus, buildMessage, hashPayload, readAuditEvents, recordAudit } from "./audit.js";

const NOW = 1_800_000_000;

describe("buildMessage", () => {
  it("builds a typed message with a payload hash and no extra fields", () => {
    const m = buildMessage({ type: "invoice.funded", invoiceId: "7", data: { holder: "0xabc" } }, NOW);

    expect(m).toMatchObject({ type: "invoice.funded", invoiceId: "7", data: { holder: "0xabc" }, ts: NOW });
    expect(m.payloadHash).toBe(hashPayload({ type: "invoice.funded", invoiceId: "7", data: { holder: "0xabc" }, ts: NOW }));
    expect(m.payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashes the same content to the same value regardless of key order", () => {
    const a = hashPayload({ type: "x.y", invoiceId: null, data: { a: 1, b: 2 }, ts: 1 });
    const b = hashPayload({ type: "x.y", invoiceId: null, data: { b: 2, a: 1 }, ts: 1 });
    expect(a).toBe(b);
  });

  it("refuses fields that look like personal data or secrets", () => {
    for (const data of [{ email: "a@b.c" }, { subject: "sub-1" }, { token: "x" }, { nested: { privateKey: "0x1" } }]) {
      expect(() => buildMessage({ type: "approval.started", invoiceId: "1", data }, NOW)).toThrow(/forbidden/);
    }
  });
});

describe("auditEventForStatus", () => {
  it.each([
    ["Pending", "invoice.created"],
    ["Open", "invoice.accepted"],
    ["Funded", "invoice.funded"],
    ["Paid", "invoice.paid"],
    ["Late", "invoice.late"],
    ["Defaulted", "invoice.defaulted"],
    ["Claimed", "invoice.claimed"],
  ] as const)("%s -> %s", (status, type) => {
    expect(auditEventForStatus(status)).toBe(type);
  });
});

describe("recordAudit / readAuditEvents", () => {
  it("stores events, returns them newest first, and they validate against the shared schema", () => {
    const db = openDb(":memory:");
    expect(recordAudit(db, { type: "invoice.paid", invoiceId: "7", data: { n: 1 } }, NOW)).toBe(1);
    expect(recordAudit(db, { type: "x402.payment", invoiceId: null, data: {} }, NOW + 1)).toBe(2);

    const events = readAuditEvents(db);
    expect(AuditListSchema.safeParse(events).success).toBe(true);
    expect(events.map((e) => [e.seq, e.type, e.invoiceId, e.ts])).toEqual([
      [2, "x402.payment", null, NOW + 1],
      [1, "invoice.paid", "7", NOW],
    ]);
    expect(events[1]?.payloadHash).toBe(hashPayload({ type: "invoice.paid", invoiceId: "7", data: { n: 1 }, ts: NOW }));
  });

  it("never throws: a forbidden payload is refused and nothing is stored", () => {
    const db = openDb(":memory:");
    expect(recordAudit(db, { type: "approval.started", invoiceId: "1", data: { subject: "x" } }, NOW)).toBeNull();
    expect(readAuditEvents(db)).toEqual([]);
  });
});

describe("GET /api/audit", () => {
  it("returns an empty list on a fresh database", async () => {
    const app = buildApp({ dbPath: ":memory:", world: null });
    const res = await app.inject({ method: "GET", url: "/api/audit" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
    await app.close();
  });

  it("returns what app.audit recorded", async () => {
    const app = buildApp({ dbPath: ":memory:", world: null });
    app.audit({ type: "invoice.paid", invoiceId: "7", data: {} });
    const res = await app.inject({ method: "GET", url: "/api/audit" });

    expect(res.statusCode).toBe(200);
    expect(AuditListSchema.parse(res.json())[0]).toMatchObject({ seq: 1, type: "invoice.paid", invoiceId: "7" });
    await app.close();
  });

  it("calls the optional observer after recording, and survives it throwing", async () => {
    const seen: string[] = [];
    const app = buildApp({ dbPath: ":memory:", world: null, onAudit: (e) => { seen.push(e.type); throw new Error("observer"); } });
    app.audit({ type: "invoice.paid", invoiceId: "1", data: {} });
    expect(seen).toEqual(["invoice.paid"]);
    expect(readAuditEvents(app.db)).toHaveLength(1);
    await app.close();
  });
});
