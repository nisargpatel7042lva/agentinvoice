import { describe, expect, it } from "vitest";
import { activeChain, baseMainnet, baseSepolia, chainFor, contracts, deploymentFor, hederaTestnet } from "./index";

describe("chain", () => {
  it("defaults to Base Sepolia", () => {
    expect(chainFor(undefined).id).toBe(84532);
    expect(chainFor("nonsense").id).toBe(84532);
    expect(activeChain.id).toBe(84532);
  });

  it("picks Base mainnet for 8453", () => {
    expect(chainFor("8453")).toBe(baseMainnet);
    expect(baseMainnet.network).toBe("eip155:8453");
    expect(baseSepolia.network).toBe("eip155:84532");
  });

  it("keeps the old name pointing at the active chain until P3", () => {
    expect(hederaTestnet).toBe(activeChain);
  });
});

describe("deployments", () => {
  it("has the Base Sepolia contracts and Circle USDC", () => {
    const d = deploymentFor(84532);
    expect(d.invoiceMarket).toBe("0x5c69894d30E2dcB9A222ecf51f215485B56B126d");
    expect(d.usdc).toBe("0x036CbD53842c5426634e7929541eC2318f3dCF7e");
    expect(contracts.chainId).toBe(84532);
  });

  it("has Circle mainnet USDC but no mainnet contracts yet", () => {
    const d = deploymentFor(8453);
    expect(d.usdc).toBe("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
    expect(d.invoiceMarket).toBe("0x0000000000000000000000000000000000000000");
  });
});
