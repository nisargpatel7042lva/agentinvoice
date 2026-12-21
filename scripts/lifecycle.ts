/**
 * scripts/lifecycle.ts: the whole invoice lifecycle on Base Sepolia, with real transactions.
 *
 *   supplier creates -> buyer agent accepts -> investor funds in USDC (gets the receivable NFT)
 *   -> buyer agent pays from the vault (above the approval threshold, so it needs a verifier-signed approval)
 *   -> investor claims. Then every transaction's calldata is checked for the ERC-8021 Builder Code suffix.
 *
 * Usage (bun loads .env; keys are never printed):  bun scripts/lifecycle.ts
 * Keys: BASE_{DEPLOYER,SPONSOR,AGENT,VERIFIER,INVESTOR}_PRIVATE_KEY. The deployer plays the supplier.
 * BUILDER_CODE sets the code (default "invoiceagent", a stand-in until the real code is issued).
 * The verifier signs the large-payment approval directly: the World ID step-up that normally gates it needs a human
 * with World App, so this script does not run that step.
 */
import { createPublicClient, createWalletClient, http, keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { activeChain } from "../packages/shared/src/chain.js";
import { builderCodesIn, builderDataSuffix, hasBuilderSuffix } from "../packages/shared/src/builderCode.js";
import { buyerVaultAbi, contracts, invoiceMarketAbi, invoiceReceivableAbi } from "../packages/shared/src/contracts.js";
import { USDC, erc20Abi } from "../packages/shared/src/usdc.js";
import { formatUsdc, parseUsdc } from "../packages/shared/src/units.js";
import { contractNonce, createApprovalSigner, encodeApproval } from "../services/backend/src/approval/sign.js";

const key = (n: string) => {
  const v = process.env[`BASE_${n}_PRIVATE_KEY`];
  if (!v) throw new Error(`Set BASE_${n}_PRIVATE_KEY in .env`);
  return v as Hex;
};
const code = process.env.BUILDER_CODE || "invoiceagent";
const dataSuffix = builderDataSuffix(code);
const transport = http(process.env.BASE_RPC_URL || activeChain.rpcUrl);
const chain = { id: activeChain.id, name: activeChain.name, nativeCurrency: activeChain.nativeCurrency, rpcUrls: { default: { http: [process.env.BASE_RPC_URL || activeChain.rpcUrl] } } } as const;
const pub = createPublicClient({ chain, transport });
const who = (n: string) => {
  const account = privateKeyToAccount(key(n));
  return { account, wallet: createWalletClient({ account, chain, transport, dataSuffix }) };
};
const sponsor = who("SPONSOR"), agent = who("AGENT"), investor = who("INVESTOR"), supplier = who("DEPLOYER");
const verifier = privateKeyToAccount(key("VERIFIER"));

const market = contracts.invoiceMarket, vault = contracts.buyerVault;
const hashes: { step: string; hash: Hex }[] = [];
const link = (h: Hex) => `${activeChain.explorerUrl}/tx/${h}`;

async function send(step: string, w: ReturnType<typeof who>, address: `0x${string}`, abi: unknown, functionName: string, args: readonly unknown[] = []) {
  const hash = await w.wallet.writeContract({ address, abi: abi as never, functionName, args: args as never, account: w.account, chain });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${step} reverted: ${link(hash)}`);
  hashes.push({ step, hash });
  console.log(`${step.padEnd(34)} ${link(hash)}`);
  return r;
}
const bal = (a: `0x${string}`) => pub.readContract({ address: USDC.address, abi: erc20Abi, functionName: "balanceOf", args: [a] }) as Promise<bigint>;

async function main() {
  if (!contracts.invoiceMarket || !vault) throw new Error("No deployment for this chain");
  console.log(`chain ${activeChain.name} (${activeChain.id}), builder code "${code}"${process.env.BUILDER_CODE ? "" : " (stand-in)"}`);
  const face = parseUsdc("6"), price = parseUsdc("5.7"); // 6 USDC is above the vault's 5 USDC approval threshold
  const before = { supplier: await bal(supplier.account.address), investor: await bal(investor.account.address), vault: await bal(vault) };

  // Setup by the sponsor (vault owner): the supplier is allowed, and the vault holds enough USDC to repay.
  const allowed = await pub.readContract({ address: vault, abi: buyerVaultAbi, functionName: "allowedSupplier", args: [supplier.account.address] });
  if (!allowed) await send("sponsor allows supplier", sponsor, vault, buyerVaultAbi, "allowSupplier", [supplier.account.address, parseUsdc("10")]);
  if (before.vault < face) {
    await send("sponsor approves USDC for vault", sponsor, USDC.address, erc20Abi, "approve", [vault, face]);
    await send("sponsor deposits USDC in vault", sponsor, vault, buyerVaultAbi, "deposit", [face]);
  }

  const evidence = keccak256(toHex(`lifecycle-${Date.now()}`));
  const due = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const { result: id } = await pub.simulateContract({ account: supplier.account, address: market, abi: invoiceMarketAbi, functionName: "createInvoice", args: [vault, face, price, due, evidence] });
  await send("1 supplier creates invoice", supplier, market, invoiceMarketAbi, "createInvoice", [vault, face, price, due, evidence]);
  console.log(`   invoice id ${id}`);

  await send("2 buyer agent accepts", agent, vault, buyerVaultAbi, "accept", [market, id]);

  await send("3a investor approves USDC", investor, USDC.address, erc20Abi, "approve", [market, price]);
  await send("3b investor funds", investor, market, invoiceMarketAbi, "fund", [id]);
  const owner = await pub.readContract({ address: contracts.invoiceReceivable, abi: invoiceReceivableAbi, functionName: "ownerOf", args: [id] });
  console.log(`   receivable NFT #${id} owner = investor: ${owner === investor.account.address}`);

  // The verifier's signature is the approval a World-verified human would trigger.
  const nonce = contractNonce(`lifecycle-${id}-${Date.now()}`);
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 600);
  const sig = await createApprovalSigner(key("VERIFIER"), activeChain.id).sign({ vault, invoiceId: id, amount: face, nonce, expiry });
  console.log(`   approval signed by verifier ${verifier.address}`);
  await send("4 buyer agent pays (approved)", agent, vault, buyerVaultAbi, "payInvoice", [market, id, encodeApproval(nonce, expiry, sig)]);

  await send("5 investor claims", investor, market, invoiceMarketAbi, "claim", [id]);

  const inv = (await pub.readContract({ address: market, abi: invoiceMarketAbi, functionName: "getInvoice", args: [id] })) as { status: number };
  const after = { supplier: await bal(supplier.account.address), investor: await bal(investor.account.address), vault: await bal(vault) };
  const d = (a: bigint, b: bigint) => `${a >= b ? "+" : "-"}${formatUsdc(a >= b ? a - b : b - a)}`;
  console.log(`\nfinal status ${inv.status} (6 = Claimed)`);
  console.log(`USDC change: supplier ${d(after.supplier, before.supplier)}, investor ${d(after.investor, before.investor)}, vault ${d(after.vault, before.vault)}`);

  console.log("\nERC-8021 attribution (calldata of every transaction above):");
  let ok = true;
  for (const { step, hash } of hashes) {
    const tx = await pub.getTransaction({ hash });
    const has = hasBuilderSuffix(tx.input);
    ok &&= has;
    console.log(`${has ? "OK  " : "MISSING"} ${step.padEnd(34)} ends ...${tx.input.slice(-40)} codes=${JSON.stringify(builderCodesIn(tx.input))}`);
  }
  if (!ok || inv.status !== 6) process.exit(1);
}

main().catch((e) => {
  console.error((e as Error).message.split("\n")[0]);
  process.exit(1);
});
