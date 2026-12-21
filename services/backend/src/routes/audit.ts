import { AuditListSchema } from "@invoiceagent/shared";
import type { FastifyInstance } from "fastify";
import { readAuditEvents } from "../audit/audit.js";

// GET /api/audit from spec v2: the audit log's events, newest first.
export function auditRoutes(app: FastifyInstance) {
  app.get("/api/audit", async () => AuditListSchema.parse(readAuditEvents(app.db)));
}
