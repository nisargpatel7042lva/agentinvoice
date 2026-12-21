// Amounts are integer base units. Everything on Base settles in USDC, which has 6 decimals, so that is the default here.

export const USDC_DECIMALS = 6;

/** "1.5" -> 1500000n. Rejects more decimals than allowed. */
export function parseUnits(value: string, decimals = USDC_DECIMALS): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error(`not a decimal amount: ${value}`);
  const [whole, frac = ""] = value.split(".");
  if (frac.length > decimals) throw new Error(`too many decimals (max ${decimals}): ${value}`);
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

/** 1500000n -> "1.5". */
export function formatUnits(amount: bigint | string, decimals = USDC_DECIMALS): string {
  const v = BigInt(amount);
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** "12.5" -> 12500000n (USDC base units). */
export const parseUsdc = (value: string): bigint => parseUnits(value, USDC_DECIMALS);

/** 12500000n -> "12.5". */
export const formatUsdc = (amount: bigint | string): string => formatUnits(amount, USDC_DECIMALS);
