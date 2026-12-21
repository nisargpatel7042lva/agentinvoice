<div align="center">

# Invoice Agent

### Get paid today for invoices due next month.

**Invoice factoring for the agent economy, settled in USDC on Base.** AI buyer agents pay invoices from on-chain vaults, investors fund those invoices early for a fixed return and hold the claim as a **receivable NFT**, every agent has a handle in an on-chain **AgentRegistry**, and big payments need a **World ID** human approval.

[Demo script](docs/DEMO_SCRIPT.md) · [Deploy guide](docs/DEPLOY.md) · [Live Base Sepolia run](docs/notes/base-sepolia-e2e-run.md)

`Base` · `USDC` · `ERC-721 receivables` · `ERC-8021 Builder Code` · `x402` · `World ID`

</div>

---

## The problem

Small suppliers wait 30 to 90 days to be paid. Factoring (selling an invoice early at a discount) fixes that, but it relies on trusting the buyer. Buyers are increasingly **AI agents** that pay on someone's behalf, which raises three questions:

1. **Who is this agent, and who is responsible for it?** It needs a public identity with limits that its owner sets and nobody else can change.
2. **Will it pay?** Investors need a payment record they can verify without trusting a platform.
3. **What stops it doing something big on its own?** Large payments need a real human to approve them, at that moment.

## What it does

| Role | What they do | What they get |
|---|---|---|
| **Supplier** | Creates an invoice to a buyer agent | USDC **today** from an investor, instead of in 30 days |
| **Investor** | Funds an invoice at a discount, after checking the buyer's credit score | A **receivable NFT** and a fixed return on the due date |
| **Buyer agent** | Accepts valid invoices and repays from its own vault, within limits | A public handle and a credit score that grows with every on-time payment |
| **Sponsor (human)** | Owns the agent's vault, sets its limits, approves large payments with **World ID** | Accountability without micromanaging the agent |

The **BuyerVault** contract enforces daily limits, supplier allowlists and the approval threshold on-chain. Above the threshold it only pays with a signature from the vault's verifier, which the backend produces after World ID approves a human.

### Invoice lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending: supplier creates
    Pending --> Open: buyer vault accepts
    Open --> Funded: investor funds (price in USDC to supplier, receivable NFT minted to investor)
    Funded --> Paid: vault repays the face amount
    Funded --> Late: due date passes unpaid
    Late --> Paid: repaid late
    Late --> Defaulted: grace period passes
    Paid --> Claimed: NFT holder claims, NFT burned
    Defaulted --> [*]
    Claimed --> [*]
```

The receivable is an ERC-721 whose token id is the invoice id. `claim` pays the **current owner**, so the right to be paid moves with the token.

## Architecture

| Part | What it does |
|---|---|
| `contracts` | Foundry: `InvoiceMarket`, `InvoiceReceivable` (ERC-721), `BuyerVault`, `AgentRegistry`, `BuyerEscrow` |
| `services/backend` | Fastify + SQLite: API, chain indexer, AgentRegistry mirror, World ID approvals, audit log |
| `services/paid-api` | x402 paid credit-score API, paid in USDC |
| `agents/buyer-agent` | Accepts and pays invoices from a BuyerVault within its on-chain rules |
| `agents/investor-agent` | Funds invoices that meet its rules; pays x402 for scores |
| `apps/web` | Next.js app: marketplace, invoice, create, network, agent, profile, approval |
| `packages/shared` | Types, ABIs, deployments, credit score, x402 client, Builder Code helper |

Every transaction we send (web, agents, backend, scripts) carries our **Base Builder Code** as an ERC-8021 calldata suffix once `BUILDER_CODE` is set.

## Deployed on Base Sepolia (84532)

All verified on Basescan and Sourcify. Record: [`contracts/deployments/base-sepolia.json`](contracts/deployments/base-sepolia.json).

| What | Address |
|---|---|
| InvoiceMarket | [`0x5c69894d30E2dcB9A222ecf51f215485B56B126d`](https://sepolia.basescan.org/address/0x5c69894d30E2dcB9A222ecf51f215485B56B126d) |
| InvoiceReceivable (NFT) | [`0x58f5d5611E09C2b656162d6a80254161393BEFa0`](https://sepolia.basescan.org/address/0x58f5d5611E09C2b656162d6a80254161393BEFa0) |
| AgentRegistry | [`0x17E03d7008661d0CC88ffdCB74ED98Fdb4aC6957`](https://sepolia.basescan.org/address/0x17E03d7008661d0CC88ffdCB74ED98Fdb4aC6957) |
| BuyerEscrow | [`0x0d3ECe26108fBf1dC58ef7AcDf64d2eCef1669F4`](https://sepolia.basescan.org/address/0x0d3ECe26108fBf1dC58ef7AcDf64d2eCef1669F4) |
| `acme-buyer` vault | [`0xD01A56Ad0e6626D48D199f093AC11623f9989722`](https://sepolia.basescan.org/address/0xD01A56Ad0e6626D48D199f093AC11623f9989722) |
| USDC (Circle) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |

A full lifecycle (create, accept, fund, pay with approval, claim) ran live on these contracts, and every transaction carried the ERC-8021 marker: [docs/notes/base-sepolia-e2e-run.md](docs/notes/base-sepolia-e2e-run.md).

## Run it yourself

Requirements: Node 20+, Bun 1.3+, git, and [Foundry](https://getfoundry.sh) (on Windows, in WSL).

```bash
git clone https://github.com/nisargpatel7042lva/agentinvoice.git
cd agentinvoice
bun install
bun run verify          # typecheck, lint, TypeScript tests, contract tests
```

```bash
cp .env.example .env    # names only; features stay off until configured
bun run dev:backend     # API, indexer, approvals (http://localhost:3001/health)
bun run dev             # web app (http://localhost:3000)
```

Live lifecycle on Base Sepolia (needs funded keys in `.env`, see [docs/DEPLOY.md](docs/DEPLOY.md)): `bun scripts/lifecycle.ts`. Agents: `bun run --cwd agents/buyer-agent dev` and `bun run --cwd agents/investor-agent start` (`DRY_RUN=1` never sends a transaction). Contracts: `cd contracts && forge test`.

## Status and honest notes

- **Base Sepolia only.** Nothing is deployed on Base mainnet. [docs/DEPLOY.md](docs/DEPLOY.md) has the mainnet checklist.
- **Testnet USDC, not financial advice, not audited.**
- **Builder Code:** the live run used a stand-in code; the real one is set through `BUILDER_CODE`.
- **World ID** step-up needs World App; our scripted run signs the approval with the verifier key.
- The audit log is a database table with payload hashes, not a public ledger.
- Some documents under `docs/` still describe the earlier Hedera and ENS version and are being updated.
- **Contributing:** `main` is protected. Open a pull request; CI must pass. Never commit `.env` or keys.

## Team

| | Focus |
|---|---|
| **Nisarg Patel** ([@nisargpatel7042lva](https://github.com/nisargpatel7042lva)) | Product, web app and design, agents and integration |
| **Siddharth Panchal** ([@siddharth-09](https://github.com/siddharth-09)) | Backend, World ID approvals, deployment |
| **Mann Shah** ([@mannshah24](https://github.com/mannshah24)) | Smart contracts, x402 paid API, escrow |
| **Dhruv** ([@Dhruv26052005](https://github.com/Dhruv26052005)) | On-chain credit score |
| **Rishita** ([@Pixie-19](https://github.com/Pixie-19)) | Buyer agent |
