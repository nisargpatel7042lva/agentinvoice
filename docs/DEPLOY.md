# Deploy guide (Base Sepolia now, Base mainnet later)

Never commit `.env` or keys. Never paste secrets into chat or tickets. Use fresh keys for Base: the keys used for the old Hedera testnet deployment are burned.

## What runs where

| Part | Where | Notes |
| --- | --- | --- |
| Contracts | Base Sepolia (84532) | Addresses and tx hashes in `contracts/deployments/base-sepolia.json`. Verified on Basescan and Sourcify. |
| Backend (API, indexer, registry mirror, approvals, audit log) | A server you control, for example a small VM with systemd | SQLite file at `DB_PATH`; back it up. |
| Paid score API (x402) | Same server | Pays out in USDC to `PAY_TO`. |
| Buyer agent, investor agent | Same server, or anywhere with the keys | `DRY_RUN=1` never sends a transaction. |
| Web app | Vercel, root directory `apps/web` | Talks to the backend from the server side only; wallets talk to the Base RPC directly. |

The Base Sepolia addresses are also read at build time from `packages/shared` (`deploymentFor(chainId)`), so the web app and backend need no address env vars for the default deployment.

## 1. Backend

1. `cp .env.example .env` and fill in what you need (names only in the example). Features stay off until their whole variable group is set; the backend prints what is missing at boot.
2. Minimum for a working market: `INVOICE_MARKET_ADDRESS`, `INDEXER_START_BLOCK` (71953894 for the current deployment), `RPC_URL`, `APP_URL`, `TRUST_PROXY=1` behind a proxy.
3. Agent handles: `AGENT_REGISTRY_ADDRESS` and `REGISTRY_START_BLOCK` (needs the indexer).
4. `POST /api/invoices`: `SUPPLIER_PRIVATE_KEY` (the wallet that creates invoices on-chain).
5. Large-payment approvals: `WORLD_CLIENT_ID`, `WORLD_CLIENT_SECRET`, `WORLD_REDIRECT_URI` (must match the World portal exactly, no trailing slash), and `APPROVAL_SIGNER_PRIVATE_KEY` for the vault's verifier wallet. Optionally `WORLD_ALLOWED_SUBJECT_HASHES`.
6. Builder Code: `BUILDER_CODE` (see below).
7. Check: `curl -s https://<backend>/health` should show `ok: true`, `degraded: false`, and `registry.enabled: true`.

Code that opens the database must run under Node (`tsx`, `vitest`), because `better-sqlite3` crashes under Bun 1.3.

## 2. Web on Vercel

1. Import the GitHub repo, root directory `apps/web`, framework Next.js, and include source files outside the root directory (the shared package lives in `packages/shared`).
2. Production environment variables: `NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_CHAIN_ID` (84532), `NEXT_PUBLIC_BASE_RPC_URL` (optional, a dedicated RPC), `NEXT_PUBLIC_BUILDER_CODE`, `NEXT_PUBLIC_DEMO_AGENT_HANDLE` (`acme-buyer`), `NEXT_PUBLIC_AGENT_ADDRESS`, `NEXT_PUBLIC_VERIFIER_ADDRESS`. Do not set `NEXT_PUBLIC_MOCK`.
3. Deploy, then set `APP_URL` on the backend to the site address.
4. Check `/market`, `/invoice/1`, `/profile`, `/network`.

## 3. Base Builder Code (ERC-8021)

1. Register the app in the Base Dashboard and copy the Builder Code.
2. Set `BUILDER_CODE` (backend, agents, scripts) and `NEXT_PUBLIC_BUILDER_CODE` (web). Without it, attribution is off and nothing else changes.
3. Check: `bun scripts/lifecycle.ts` runs the whole invoice lifecycle with the same wallets and prints, for every transaction, whether its calldata ends with the `8021…` marker and which code it carries.

Every wallet client passes the suffix itself. The web app does it on each `writeContract` call, because wagmi ignores a config-level suffix for transactions a connector sends. A test fails if a component writes without it. The one exception is a buyer deploying their own vault from the Profile page: that is a contract deployment, and we do not append a suffix to constructor data.

## 4. Contracts (only to redeploy)

Foundry lives in `contracts/` and runs in WSL or Linux/macOS (not native Windows).

```bash
cd contracts && forge test
```

Deploy with fresh keys, fund the deployer with Base Sepolia ETH, then verify on Basescan (`BASESCAN_API_KEY`) and Sourcify, and record the addresses, start block and tx hashes in `contracts/deployments/<network>.json`. USDC on Base Sepolia is Circle's `0x036CbD53842c5426634e7929541eC2318f3dCF7e`; testnet USDC comes from the Circle faucet.

## 5. Pre-demo checklist

- `/health` ok; the buyer agent log shows polling.
- The vault holds enough USDC for the demo invoices (the demo vault has a 15 USDC daily limit and a 5 USDC approval threshold).
- The investor wallet holds USDC and a little ETH for gas. The investor approves the market for the price before funding; the web app and the agent both do this.
- `bun scripts/lifecycle.ts` passes end to end (create, accept, fund, pay with approval, claim, attribution check). Last run: `docs/notes/base-sepolia-e2e-run.md`.
- World ID: the redirect URL in the portal matches `WORLD_REDIRECT_URI`.

## 6. Base mainnet checklist (do not start until told)

Mainnet moves real money. Nothing below has been done.

- [ ] Fresh deployer, sponsor, agent, verifier and investor keys, generated offline; the verifier and sponsor ideally on hardware wallets or a multisig.
- [ ] Independent review of the contracts (`InvoiceMarket`, `InvoiceReceivable`, `BuyerVault`, `AgentRegistry`, `BuyerEscrow`). The current tests are ours: 67 forge tests, including fuzz and invariants.
- [ ] Decide who owns each contract and any admin keys; document them.
- [ ] Deploy to 8453 with USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`; verify on Basescan and Sourcify; commit `contracts/deployments/base.json`.
- [ ] Set `CHAIN_ID=8453` and `NEXT_PUBLIC_CHAIN_ID=8453` everywhere, with a paid RPC provider (the public RPC is rate limited).
- [ ] x402: the public `https://x402.org/facilitator` supports Base Sepolia only. Use a production facilitator (for example Coinbase CDP) for `FACILITATOR_URL`, and set `PAY_TO` to a wallet you control.
- [ ] Builder Code set on every service and in the web build; re-run the attribution check on mainnet with a small invoice.
- [ ] World: production app and redirect URL; restrict `WORLD_ALLOWED_SUBJECT_HASHES` to the real approvers.
- [ ] Start with low vault limits and invoice caps; raise them after the first real settlements.
- [ ] Backups for the SQLite database, monitoring on `/health`, and a runbook for pausing the agents (`DRY_RUN=1`, or freezing a vault).
- [ ] Legal review: factoring invoices and issuing receivables can be a regulated activity depending on jurisdiction.

## 7. Known gaps (say them out loud)

- A vault's verifier is a single wallet, so one key signs approvals for every vault it verifies. A real product would let each buyer name their own verifier.
- The receivable NFT is freely transferable ERC-721: whoever holds it when `claim` is called gets paid. There are no transfer restrictions or KYC.
- The audit log lives in the backend database, not on a public ledger. Each row carries a sha256 payload hash, but anyone running the backend could rewrite it.
- The World ID step-up needs World App on a phone; the automated lifecycle script signs the approval with the verifier key directly.
- The identity type is still named `EnsAgent` in the code, and some docs under `docs/` (`RUNBOOK-testnet.md`, `SELF_HOSTING.md`, `DEMO_SCRIPT.md`, most of `docs/notes/`) still describe the old Hedera and ENS setup.
