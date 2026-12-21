import { EnsReadError } from "@invoiceagent/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ impl: (async () => undefined) as (name: string) => Promise<unknown>, calls: [] as string[] }));
vi.mock("@invoiceagent/shared", async (orig) => ({ ...(await orig<typeof import("@invoiceagent/shared")>()), readAgentFromRegistry: async (name: string) => { state.calls.push(name); return state.impl(name); } }));

const { lookupBuyer } = await import("./buyerLookup");
const VAULT = "0xbc792de2be972434a996f222da426b590e858056";

describe("lookupBuyer (real mode)", () => {
  beforeEach(() => { state.calls.length = 0; });

  it("uses a 0x vault address as typed, without reading the registry", async () => {
    expect(await lookupBuyer(VAULT)).toEqual({ kind: "ok", vault: VAULT });
    expect(state.calls).toEqual([]);
  });

  it("reads a handle live and returns its vault and record", async () => {
    const agent = { name: "buyer-x", vault: VAULT, limit: "1", threshold: "1", paid: 0, late: 0, status: "active", expiresAt: 2e9 };
    state.impl = async () => agent;
    expect(await lookupBuyer(" Buyer-X ")).toEqual({ kind: "ok", vault: VAULT, name: "buyer-x", agent });
    expect(state.calls).toEqual(["buyer-x"]);
  });

  it("says notfound for a name with no registry entry", async () => {
    state.impl = async () => {
      throw new EnsReadError("not_found", "not registered");
    };
    expect(await lookupBuyer("not-registered")).toEqual({ kind: "notfound" });
  });

  it("says unreachable, never a guess, when the registry cannot be read", async () => {
    state.impl = async () => {
      throw new Error("fetch failed");
    };
    expect(await lookupBuyer("buyer-x")).toEqual({ kind: "unreachable" });
  });

  it("rejects empty input and text that is not a handle", async () => {
    expect(await lookupBuyer("")).toEqual({ kind: "notfound" });
    expect(await lookupBuyer("a")).toEqual({ kind: "notfound" });
  });
});
