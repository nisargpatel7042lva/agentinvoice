// Base Builder Code (ERC-8021): every transaction we send carries our code at the end of its calldata, so Base can
// attribute the activity to Invoice Agent. Register the code at dashboard.base.org (Settings > Builder Code).
//
// Wallet clients (viem): pass `dataSuffix: builderDataSuffix()` to createWalletClient.
// Wagmi: a config-level dataSuffix is NOT applied to connector-sent transactions, so pass it on every
// writeContract / sendTransaction call (the web app does this in one place, useChainTx).
import { Attribution } from "ox/erc8021";
import type { Hex } from "viem";

/** The 16-byte marker every ERC-8021 suffix ends with. */
export const ERC8021_MARKER = "80218021802180218021802180218021" as const;

function envBuilderCode(): string | undefined {
  if (typeof process === "undefined") return undefined;
  // Literal property access so Next can inline the public variable into the browser bundle.
  return (process.env.NEXT_PUBLIC_BUILDER_CODE || process.env.BUILDER_CODE || "").trim() || undefined;
}

/** Builds the calldata suffix for one or more builder codes. */
export function dataSuffixFor(codes: readonly string[]): Hex {
  if (codes.length === 0 || codes.some((c) => !c)) throw new Error("dataSuffixFor needs at least one non-empty builder code");
  return Attribution.toDataSuffix({ codes }) as Hex;
}

/**
 * The suffix for the configured builder code (NEXT_PUBLIC_BUILDER_CODE / BUILDER_CODE), or undefined when none is
 * set (local dev and tests), in which case transactions go out unattributed.
 */
export function builderDataSuffix(code: string | undefined = envBuilderCode()): Hex | undefined {
  return code ? dataSuffixFor([code]) : undefined;
}

/** True when calldata ends with an ERC-8021 suffix. */
export function hasBuilderSuffix(data: Hex): boolean {
  return data.toLowerCase().endsWith(ERC8021_MARKER);
}

/** The builder codes in a transaction's calldata, or [] if it carries none. */
export function builderCodesIn(data: Hex): string[] {
  if (!hasBuilderSuffix(data)) return [];
  return [...(Attribution.fromData(data as `0x${string}`)?.codes ?? [])];
}
