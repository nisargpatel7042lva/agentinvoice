import { activeChain } from "@invoiceagent/shared";
import { sweepExpired } from "./approval/store.js";
import { createApprovalSigner } from "./approval/sign.js";
import { auditEventForStatus } from "./audit/audit.js";
import { buildApp } from "./app.js";
import { baseIssuer } from "./chain/issuer.js";
import { logReader, marketReader } from "./chain/reader.js";
import { setMeta } from "./db.js";
import { errorMessage } from "./errors.js";
import { EnvError, loadEnv, type Config } from "./env.js";
import { createIndexer } from "./indexer.js";
import { syncRegistry } from "./registry.js";

// Starts the API, the chain indexer, the AgentRegistry mirror and the approval sweeper (each optional one only when its
// environment group is set), and shuts them down cleanly on SIGINT/SIGTERM.

// Large-payment approvals are signed by the vault's verifier key, only after World ID approval.
function approvalSignerFromEnv() {
  const key = process.env.APPROVAL_SIGNER_PRIVATE_KEY || process.env.SPONSOR_PRIVATE_KEY;
  return key ? createApprovalSigner(key as `0x${string}`, activeChain.id) : undefined;
}

let config: Config;
try {
  config = loadEnv();
} catch (err) {
  if (err instanceof EnvError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const app = buildApp({
  dbPath: config.dbPath,
  world: config.world ? { ...config.world, appUrl: config.appUrl, ttlSeconds: config.approvalTtlSeconds } : null,
  issuer:
    config.issuer && config.indexer
      ? baseIssuer({ market: config.indexer.market, privateKey: config.issuer.privateKey, rpcUrl: config.indexer.rpcUrl, builderCode: config.builderCode })
      : undefined,
  approvalSigner: approvalSignerFromEnv(),
  trustProxy: process.env.TRUST_PROXY === "1",
  features: { indexer: Boolean(config.indexer), registry: Boolean(config.registry) },
});

for (const feature of config.disabled) app.log.warn(`${feature} is off (its environment variables are not set)`);

if (config.indexer) {
  const indexer = createIndexer({
    db: app.db,
    reader: marketReader(config.indexer.market, config.indexer.rpcUrl),
    startBlock: config.indexer.startBlock,
    onError: (err) => app.log.error({ err }, "indexer poll failed"),
    onChange: (changes) => {
      for (const c of changes) {
        if (c.from !== c.to) app.audit({ type: auditEventForStatus(c.to), invoiceId: c.invoiceId, data: { from: c.from, to: c.to } });
      }
    },
  });
  indexer.start(5000);
  app.addHook("onClose", async () => indexer.stop());
}

if (config.registry && config.indexer) {
  const reader = logReader(config.registry.address, config.indexer.rpcUrl);
  let running = false;
  const timer = setInterval(async () => {
    if (running) return; // never overlap syncs
    running = true;
    try {
      await syncRegistry({ db: app.db, reader, startBlock: config.registry?.startBlock });
      setMeta(app.db, "registry_last_synced_at", String(Math.floor(Date.now() / 1000)));
    } catch (err) {
      app.log.warn({ message: errorMessage(err) }, "registry sync failed"); // message only
    } finally {
      running = false;
    }
  }, 15_000);
  app.addHook("onClose", async () => clearInterval(timer));
}

// Expire approvals nobody used, every 30 seconds.
const sweeper = setInterval(() => {
  try {
    for (const id of sweepExpired(app.db, Math.floor(Date.now() / 1000))) {
      app.audit({ type: "approval.expired", invoiceId: null, data: { approvalId: id } });
    }
  } catch (err) {
    app.log.error({ err }, "approval sweep failed");
  }
}, 30_000);
app.addHook("onClose", async () => clearInterval(sweeper));

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} received: shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  try {
    await app.close(); // stops the indexer, registry sync and sweeper, then closes the database
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, "error during shutdown");
    process.exit(1);
  }
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ port: config.port, host: "0.0.0.0" });
