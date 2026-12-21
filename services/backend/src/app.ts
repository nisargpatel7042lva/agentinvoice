import rateLimit from "@fastify/rate-limit";
import type Database from "better-sqlite3";
import Fastify from "fastify";
import { getMeta, openDb, SCHEMA_VERSION } from "./db.js";
import { recordAudit, type AuditInput } from "./audit/audit.js";
import { approvalRoutes, worldFromEnv, type WorldOptions } from "./routes/approvals.js";
import { auditRoutes } from "./routes/audit.js";
import { agentRoutes } from "./routes/agents.js";
import type { InvoiceIssuer } from "./chain/issuer.js";
import { roleRoutes } from "./routes/roles.js";
import { approvalSignatureRoutes } from "./routes/approvalSignature.js";
import type { ApprovalSigner } from "./approval/sign.js";
import { descriptionRoutes } from "./routes/descriptions.js";
import { invoiceCreateRoutes, invoiceRoutes } from "./routes/invoices.js";

declare module "fastify" {
  interface FastifyInstance {
    db: Database.Database;
    // Records an important event in the audit log. Never throws and never blocks the caller.
    audit: (event: AuditInput) => void;
  }
}

// Requests per minute per client IP. Behind a proxy or tunnel every client shares the proxy's IP unless trustProxy is configured.
export interface RateLimits {
  approvalStartPerMinute: number; // POST /api/approvals
  callbackPerMinute: number; // GET /api/world/callback
  approvalReadPerMinute: number; // GET /api/approvals/:id
  invoiceCreatePerMinute: number; // POST /api/invoices (each call spends gas)
  roleWritePerMinute: number; // POST /api/roles and PUT descriptions
}
export const DEFAULT_LIMITS: RateLimits = { approvalStartPerMinute: 10, callbackPerMinute: 30, approvalReadPerMinute: 120, invoiceCreatePerMinute: 10, roleWritePerMinute: 3 };
const MAX_BODY_BYTES = 16 * 1024;

export interface AppOptions {
  dbPath: string;
  world?: WorldOptions | null; // null = not configured; undefined = read from env
  onAudit?: (event: AuditInput) => void; // optional observer, called after the event is written to the audit log
  features?: { indexer?: boolean; registry?: boolean }; // which background jobs run, for /health
  limits?: Partial<RateLimits>; // per-client requests per minute on the rate-limited endpoints
  issuer?: InvoiceIssuer; // creates invoices on-chain for POST /api/invoices; without it the route answers 503
  trustProxy?: boolean; // behind Caddy or a load balancer: use X-Forwarded-For so rate limits apply per visitor, not to the proxy
  approvalSigner?: ApprovalSigner; // signs World-approved large payments for BuyerVault; without it GET /api/invoices/:id/approval answers 503
}

export function buildApp({ dbPath, world, onAudit, features = {}, limits, issuer, approvalSigner, trustProxy }: AppOptions) {
  const db = openDb(dbPath);

  const app = Fastify({ logger: process.env.NODE_ENV !== "test" && !process.env.VITEST, bodyLimit: MAX_BODY_BYTES, trustProxy: Boolean(trustProxy) });
  app.decorate("db", db);
  app.decorate("audit", (event: AuditInput) => {
    recordAudit(db, event); // never throws: an audit failure must never break the main action
    try {
      onAudit?.(event);
    } catch {
      // an observer failure must never break the main action either
    }
  });
  app.addHook("onClose", async () => {
    db.close();
  });

  const INDEXER_STALE_SECONDS = 60;
  const numberMeta = (key: string) => {
    const v = getMeta(db, key);
    return v === null ? null : Number(v);
  };

  // db: can the database answer. indexer.lagSeconds: seconds since the last successful chain poll (the mirror/RPC lag).
  // registry.lastSyncedAt: last time the AgentRegistry mirror ran. degraded means a background job looks stuck; ok means the API itself works.
  app.get("/health", async (_req, reply) => {
    try {
      db.prepare("SELECT 1").get();
    } catch {
      return reply.code(503).send({ ok: false, db: "error" });
    }
    const now = Math.floor(Date.now() / 1000);
    const lastSyncedAt = numberMeta("last_synced_at");
    const lagSeconds = lastSyncedAt === null ? null : now - lastSyncedAt;
    return {
      ok: true,
      db: "ok",
      schemaVersion: SCHEMA_VERSION,
      degraded: Boolean(features.indexer) && (lagSeconds === null || lagSeconds > INDEXER_STALE_SECONDS),
      indexer: { enabled: Boolean(features.indexer), lastSyncedAt, lagSeconds },
      registry: { enabled: Boolean(features.registry), lastSyncedAt: numberMeta("registry_last_synced_at") },
    };
  });

  invoiceRoutes(app);
  auditRoutes(app);
  agentRoutes(app);
  // Rate limiting is opt-in per route (global: false), so only the approval endpoints are limited. The plugin must finish
  // loading before the routes are added, so they are registered inside this scope. POST /api/invoices spends gas, so it is limited too.
  const approvalWorld = world === null ? undefined : (world ?? worldFromEnv());
  void app.register(async (scope) => {
    await scope.register(rateLimit, { global: false });
    const rates = { ...DEFAULT_LIMITS, ...limits };
    approvalRoutes(scope, approvalWorld, rates);
    invoiceCreateRoutes(scope, { issuer }, rates.invoiceCreatePerMinute);
    roleRoutes(scope, rates.roleWritePerMinute);
    approvalSignatureRoutes(scope, approvalSigner, world?.now);
    descriptionRoutes(scope, rates.roleWritePerMinute);
  });

  return app;
}
