import type { FastifyInstance } from "fastify";

// GET /api/agents: the vault -> handle pairs registered in AgentRegistry (mirrored by registry.ts). Expired and revoked
// names stay listed until revoked on-chain; the website reads isActive from the registry before trusting one.
export function agentRoutes(app: FastifyInstance) {
  app.get("/api/agents", async () => ({
    agents: (app.db.prepare("SELECT vault, handle AS name, sponsor AS owner FROM agents ORDER BY updated_at").all() as { vault: string; name: string; owner: string }[]),
  }));
}
