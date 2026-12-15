import { describe, expect, it } from "vitest";
import { createWalletClient, custom, encodeFunctionData, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia as viemBaseSepolia } from "viem/chains";
import { builderCodesIn, builderDataSuffix, dataSuffixFor, ERC8021_MARKER, hasBuilderSuffix } from "./builderCode";
import { invoiceMarketAbi } from "./contracts";

const CODE = "invoiceagent"; // stand-in until the real code from Base Dashboard is set in BUILDER_CODE
// Anvil's first public dev key: local test only, holds nothing.
const DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;

describe("builder code suffix (ERC-8021)", () => {
  it("ends with the 16-byte 8021 marker and round-trips the code", () => {
    const suffix = dataSuffixFor([CODE]);
    expect(suffix.toLowerCase().endsWith(ERC8021_MARKER)).toBe(true);
    expect(builderCodesIn(suffix)).toEqual([CODE]);
  });

  it("is absent when no code is configured", () => {
    expect(builderDataSuffix("")).toBeUndefined();
    expect(builderDataSuffix(CODE)).toBe(dataSuffixFor([CODE]));
  });

  it("is appended to the calldata a wallet client actually sends", async () => {
    let sent: Hex | undefined;
    const transport = custom({
      async request({ method, params }) {
        if (method === "eth_chainId") return "0x14a34"; // 84532
        if (method === "eth_sendRawTransaction") {
          sent = (params as Hex[])[0];
          return `0x${"ab".repeat(32)}`;
        }
        if (method === "eth_getTransactionCount") return "0x0";
        if (method === "eth_estimateGas") return "0x30000";
        if (method === "eth_maxPriorityFeePerGas") return "0x1";
        if (method === "eth_getBlockByNumber") return { baseFeePerGas: "0x1", number: "0x1" };
        if (method === "eth_gasPrice") return "0x1";
        throw new Error(`unexpected RPC ${method}`);
      },
    });
    const wallet = createWalletClient({ account: privateKeyToAccount(DEV_KEY), chain: viemBaseSepolia, transport, dataSuffix: builderDataSuffix(CODE) });
    await wallet.writeContract({ address: "0x5c69894d30E2dcB9A222ecf51f215485B56B126d", abi: invoiceMarketAbi, functionName: "fund", args: [1n] });

    expect(sent).toBeDefined();
    const { parseTransaction } = await import("viem");
    const tx = parseTransaction(sent!);
    const plain = encodeFunctionData({ abi: invoiceMarketAbi, functionName: "fund", args: [1n] });
    expect(tx.data!.startsWith(plain)).toBe(true);
    expect(hasBuilderSuffix(tx.data!)).toBe(true);
    expect(builderCodesIn(tx.data!)).toEqual([CODE]);
  });
});
