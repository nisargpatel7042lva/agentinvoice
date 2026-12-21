import { describe, expect, it } from "vitest";
import { formatUnits, formatUsdc, parseUnits, parseUsdc, USDC_DECIMALS } from "./units";

describe("USDC units", () => {
  it("uses 6 decimals", () => {
    expect(USDC_DECIMALS).toBe(6);
    expect(parseUsdc("12.5")).toBe(12_500_000n);
    expect(formatUsdc(12_500_000n)).toBe("12.5");
    expect(() => parseUsdc("0.0000001")).toThrow();
  });

  it("defaults parseUnits and formatUnits to 6 decimals and round-trips", () => {
    expect(parseUnits("1.5")).toBe(1_500_000n);
    expect(formatUnits(1_500_000n)).toBe("1.5");
    expect(formatUnits(-250_000n)).toBe("-0.25");
    expect(formatUnits(parseUnits("1234.567891"))).toBe("1234.567891");
    expect(() => parseUnits("abc")).toThrow();
  });
});
