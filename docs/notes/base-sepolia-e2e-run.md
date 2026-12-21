# Base Sepolia end-to-end run

Run with `bun scripts/lifecycle.ts` against the verified deployment in `contracts/deployments/base-sepolia.json`.
Invoice 1: face 6 USDC, price 5.7 USDC (above the vault's 5 USDC approval threshold, so payment needed a verifier-signed approval).
Builder Code used: the stand-in `invoiceagent` (not the real code).

| Step | Tx |
|---|---|
| Sponsor allows supplier | 0x596d567d5bb5cb344cac4e884d22bf126c44eb4b902189ead03da397c0603dc7 |
| Sponsor approves USDC for vault | 0xd0e18b6a8c4156a22c3b9beda635c71d13f1bbc1325457442050d808b8f1a8b2 |
| Sponsor deposits USDC in vault | 0x139b9fcca091d0d81a0b3d78d7fa6a9861c0520aef19dd55e63b4445f130d21a |
| 1 Supplier creates invoice | 0x9be1cffb456e72c484920da1e60495b11f4b38ed6223feb4043402a968da5136 |
| 2 Buyer agent accepts | 0xc2ca0dbe084ff7ae67485666514e22ecdffefc3a52aca40f50e956c86f50d2f7 |
| 3a Investor approves USDC | 0xbbf45a657848ff19a0bf98a81fe93d33766111eeefab7a28a0367954a853e1f5 |
| 3b Investor funds (receivable NFT #1 minted) | 0xd82fa6aa09b7d83c30444edfd3277ae403fca3a0408ac73a52eaaaa99d935624 |
| 4 Buyer agent pays (with approval) | 0x2d179bdf77c15d4f3b69967d6e03091541805c1b2115e9ca74b96ec59c615bd5 |
| 5 Investor claims (NFT burned) | 0xd100c34f286eaf07b20f2209fb6a8f7634c6b5f950806cccdc50f29c5232493a |

Result: status Claimed; supplier +5.7 USDC, investor +0.3 USDC.
Every one of the 9 transactions ends in the ERC-8021 marker `80218021802180218021802180218021`, with code `invoiceagent`.

Not covered: the World ID step-up (needs World App; the verifier key signed the approval directly), and the indexer, backend and web UI against this invoice.
