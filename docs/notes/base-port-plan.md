# Base port plan (P0)

Branch: `feat/base-port`, cut from `main` at `710442e`. Target: Base Sepolia (84532) first, then Base mainnet (8453) only when told.

## Facts checked (2026-12-07)

- USDC, from Circle's address page: Base Sepolia `0x036CbD53842c5426634e7929541eC2318f3dCF7e` (matches the brief). Base mainnet is `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`. **The mainnet address in the brief is wrong; do not use it.**
- Builder Code: registered on Base Dashboard (dashboard.base.org → Settings → Project Settings → Builder Code). `Attribution.toDataSuffix({ codes: [code] })` from `ox/erc8021`. The suffix ends with the 16-byte marker `0x8021…8021`, preceded by a 1-byte schema and a 1-byte length. Needs viem ≥ 2.45 (we have 2.57.16).
- **Wagmi gotcha:** a `dataSuffix` in `createConfig` is NOT applied to transactions sent through wallet connectors. It must be passed on every `writeContract`/`sendTransaction` call. We route all web writes through one helper (`useChainTx`), so it is added there, plus a lint-style test that no component calls `writeContract` directly.
- Viem wallet clients (agents, backend) accept `dataSuffix` at creation and append it automatically.
- x402 v2 on Base: `@x402/evm` (exact scheme) + `@x402/express` (seller) + `@x402/fetch` (buyer). Networks `eip155:84532` / `eip155:8453`. Mainnet needs a production facilitator (CDP keys or self-hosted). The testnet facilitator URL is still to be confirmed against docs.x402.org in P2.
- Basenames live on Base and use ENS technology, but the docs we read do not confirm project subnames or text records. This is unverified.

## Open-PR overlaps

| PR | Overlap | Plan |
|---|---|---|
| #58 USDC settlement (draft, ours, conflicting) | Its contract work (`TokenLib.sol`, `IERC20.sol`, token-aware `InvoiceMarket`/`BuyerVault`, `MockUSDC`, 68 tests) is exactly what P1 needs. | Port those contract files into this branch rather than rewriting, and drop all SaucerSwap/HBAR swap parts. Close #58 as superseded once this PR lands. |
| #62 ATS configure-bond (Siddharth) | Touches `services/backend/src/bond/*`, which this port deletes. | Conflict. Ask Siddharth to hold it, or merge it first and we delete it here. |
| #61 World diagnostics (Siddharth) | `world/callback.ts`, `routes/approvals.ts`. World ID stays. | No clash expected; we only touch the EIP-712 chain id. Fine to merge first. |
| #36 buyer agent (Rishita, conflicting) | `agents/buyer-agent/src/{agent,decide,index}.ts`. We change chain config and wallet client there. | Small overlap. Merge #36 first, or rebase it after. |
| #64 submission docs (Rishita) | README, DEMO_SCRIPT, RUNBOOK. P5 rewrites README and DEPLOY. | Merge #64 first so P5 builds on it. |
| #53 Mann money rails | Docs and package.json only. | No clash. |

## Identity decision (item 8): needs your pick

- **A. Onchain identity on Base (recommended).** A small `AgentRegistry` on Base maps a human-readable handle to the vault. The sponsor-only limits are already enforced in `BuyerVault`, and paid/late history comes from `InvoiceMarket` events through our indexer. No ENS publisher, no Sepolia, everything on Base. Basenames can be added later as a display alias.
- **B. Basenames with text records.** Closest to today's ENS design, but project subnames and text-record permissions are unconfirmed, and it depends on Base mainnet names (cost and setup per agent).
- **C. Keep ENS on Sepolia as optional.** Least work, but breaks "built only on Base".

## Phases and files

**P1 contracts (Foundry)**
- `contracts/src/InvoiceMarket.sol`: USDC via TokenLib (fund = transferFrom investor→supplier, payInvoice = transferFrom payer→market, claim pays the receivable-NFT holder). Remove `payable`/`msg.value`, tinybar comments, `IBondIssuer` hook.
- New `contracts/src/InvoiceReceivable.sol`: ERC-721, one token per funded invoice, minted to the funder, burned on claim. Payment goes to `ownerOf(tokenId)`, so transferring the token moves the right to be paid. Written minimal and dependency-free like the rest (no OpenZeppelin today), or add OpenZeppelin v5 if you prefer audited code (recommended for mainnet).
- `contracts/src/BuyerVault.sol`: holds USDC; `deposit` via transferFrom; `payInvoice` approves the market for the exact amount. Limits, allowlist, threshold and EIP-712 approval unchanged (domain already uses `block.chainid`).
- `contracts/src/BuyerEscrow.sol` (Mann): collateral in USDC.
- `contracts/src/interfaces/*`, `contracts/script/Deploy.s.sol` (Base Sepolia + Base, USDC address per chain, Basescan verification via `foundry.toml` etherscan config).
- Tests: port #58's suites plus new receivable tests (transfer moves payout, burn on claim, no double claim).

**P2 shared package**
- `chain.ts`: `base`/`baseSepolia` from `viem/chains`, picked by `CHAIN=base-sepolia|base`. `addresses.json`: one entry per chain id.
- `units.ts`: USDC 6 decimals; delete tinybar/weibar helpers.
- `payAndGet.ts` + `services/paid-api`: `@x402/evm` exact scheme, USDC, `eip155:84532`.
- New `builderCode.ts`: `DATA_SUFFIX` from env + `hasBuilderSuffix(calldata)` checker.
- Delete `saucerswap/`, `usdc.ts` (Hedera), the Hedera provider in `agentAccount.ts`; drop `@hashgraph/sdk`, `@x402/hedera`.
- Regenerate ABIs; update `contracts.ts`, `fixtures.ts`, `schemas.ts`, `types.ts`.

**P3 apps**
- Backend: `chain/reader.ts`, `chain/issuer.ts`, `indexer.ts`, `env.ts`, `server.ts`. Delete `audit/` (HCS), `bond/` (ATS), `routes/saucerswap.ts`, `ens/*` (per decision). World approval signer uses the Base chain id.
- Agents: buyer and investor `config.ts`/`main.ts`/`agent.ts` → Base wallet clients with `dataSuffix`, USDC approve + fund. Delete `investor-agent/src/swap.ts`.
- Web: `wagmi.ts`, `useChainTx.ts` (per-call `dataSuffix`), `credit.ts`, `actions.ts`, `copy.ts`, `TxLink.tsx` (Basescan), `FundButton.tsx` (approve then fund), treasury page (no swaps), ENS panels per decision, all HBAR/HashScan copy.

**P4 end to end on Base Sepolia:** create → accept → fund in USDC → pay (World approval above threshold) → claim. Report tx hashes and check each calldata ends with the ERC-8021 marker.

**P5 docs:** README, `docs/DEPLOY.md`, `.env.example`, mainnet deploy checklist. No mainnet deploy until told.

## What I need from you

1. Identity pick (A, B or C).
2. Receivable NFT: minimal own ERC-721, or add OpenZeppelin v5.
3. Before P1's Base Sepolia deploy: I generate 3 new keys (deployer, sponsor, agent) into `.env` and give you only the addresses to fund with Base Sepolia ETH (gas) and test USDC (Circle faucet).
4. The Builder Code from Base Dashboard (needed by P3).
5. How to handle #62 and #36 (merge first, or hold).
