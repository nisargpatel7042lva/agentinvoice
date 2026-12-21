import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "./env.js";

const ADDR = "0x2222222222222222222222222222222222222222";
const KEY = `0x${"ab".repeat(32)}`;

const message = (env: Record<string, string>): string => {
  try {
    loadEnv(env);
  } catch (err) {
    if (err instanceof EnvError) return err.message;
    throw err;
  }
  return "";
};

describe("loadEnv", () => {
  it("starts with defaults and every optional feature disabled when nothing is set", () => {
    const c = loadEnv({});

    expect(c).toMatchObject({ port: 3001, dbPath: "agentinvoice.db", appUrl: "http://localhost:3000" });
    expect(c.disabled).toEqual(["World approvals", "Chain indexer", "Invoice issuer (POST /api/invoices)", "Agent registry mirror", "Base Builder Code attribution"]);
  });

  it("enables a feature only when its whole group is set", () => {
    const c = loadEnv({
      WORLD_CLIENT_ID: "c",
      WORLD_CLIENT_SECRET: "s",
      WORLD_REDIRECT_URI: "https://api.example.test/api/world/callback",
      INVOICE_MARKET_ADDRESS: ADDR,
      INDEXER_START_BLOCK: "123",
      AGENT_REGISTRY_ADDRESS: ADDR,
      BUILDER_CODE: "invoiceagent",
    });

    expect(c.world).toMatchObject({ clientId: "c", redirectUri: "https://api.example.test/api/world/callback" });
    expect(c.indexer).toEqual({ market: ADDR, startBlock: 123n, rpcUrl: undefined });
    expect(c.registry).toEqual({ address: ADDR, startBlock: undefined });
    expect(c.builderCode).toBe("invoiceagent");
    expect(c.disabled).toEqual(["Invoice issuer (POST /api/invoices)"]);
  });

  it("fails fast listing every missing variable of a half-configured group", () => {
    const m = message({ AGENT_REGISTRY_ADDRESS: ADDR, WORLD_CLIENT_ID: "c" });

    expect(m).toContain("Agent registry: set INVOICE_MARKET_ADDRESS");
    expect(m).toContain("World approvals: set WORLD_CLIENT_SECRET, WORLD_REDIRECT_URI");
  });

  it("reports bad values by name and never echoes the value", () => {
    const m = message({ PORT: "99999", INVOICE_MARKET_ADDRESS: "not-an-address", SUPPLIER_PRIVATE_KEY: "supersecretvalue" });

    expect(m).toContain("PORT");
    expect(m).toContain("INVOICE_MARKET_ADDRESS");
    expect(m).toContain("SUPPLIER_PRIVATE_KEY");
    expect(m).not.toContain("supersecretvalue");
    expect(m).not.toContain("not-an-address");
  });

  it("turns the invoice issuer on with a supplier key and the market address, and refuses a key without a market", () => {
    const c = loadEnv({ INVOICE_MARKET_ADDRESS: ADDR, SUPPLIER_PRIVATE_KEY: KEY });
    expect(c.issuer).toEqual({ privateKey: KEY });
    expect(c.disabled).not.toContain("Invoice issuer (POST /api/invoices)");

    const m = message({ SUPPLIER_PRIVATE_KEY: KEY });
    expect(m).toContain("Invoice issuer: set INVOICE_MARKET_ADDRESS");
    expect(m).not.toContain(KEY);
    expect(message({ INVOICE_MARKET_ADDRESS: ADDR, SUPPLIER_PRIVATE_KEY: "short" })).toContain("SUPPLIER_PRIVATE_KEY");
  });

  it("treats empty strings (a copied .env.example) as unset", () => {
    const c = loadEnv({ WORLD_CLIENT_ID: "", BUILDER_CODE: "", PORT: "", DB_PATH: "" });
    expect(c.port).toBe(3001);
    expect(c.disabled).toContain("Base Builder Code attribution");
  });
});
