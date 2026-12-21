import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// wagmi ignores a config-level `dataSuffix` for transactions a connector sends, so the Base Builder Code (ERC-8021) has to be
// passed on every write. useChainTx does it for everything that goes through it; this test makes sure no other file sends
// a transaction without it.

const SRC = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });

describe("Builder Code on every transaction", () => {
  const all = files(SRC).map((p) => ({ path: p.slice(SRC.length + 1), text: readFileSync(p, "utf8") }));

  it("only useChainTx and SupplierForm call writeContractAsync or sendTransaction, and both pass dataSuffix", () => {
    const senders = all.filter((f) => /writeContractAsync\(|writeContract\(|sendTransactionAsync\(|sendTransaction\(/.test(f.text));
    expect(senders.map((f) => f.path.replaceAll("\\", "/")).sort()).toEqual(["app/(app)/supplier/SupplierForm.tsx", "lib/useChainTx.ts"]);
    for (const f of senders) expect(f.text, f.path).toMatch(/dataSuffix:\s*(builderSuffix\(\)|builderDataSuffix\()/);
  });

  it("does not deploy or write anywhere else", () => {
    const others = all.filter((f) => !["lib/useChainTx.ts", "app/(app)/supplier/SupplierForm.tsx"].includes(f.path.replaceAll("\\", "/")));
    for (const f of others) expect(f.text, f.path).not.toMatch(/useWriteContract|useSendTransaction/);
  });
});
