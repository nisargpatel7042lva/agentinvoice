import { contracts, type Invoice } from "@invoiceagent/shared";
import { Card } from "@/components/ui";
import { TxLink } from "@/components/TxLink";
import { formatAmount, formatDate } from "@/lib/format";

/** Proof of the claim: an ERC-721 receivable NFT (token id = invoice id) minted to the investor who funded the invoice. */
export function ProofCard({ inv }: { inv: Invoice }) {
  if (!["Funded", "Late", "Paid", "Defaulted"].includes(inv.status) || !inv.holder) return null;
  const closing =
    inv.status === "Paid" ? "Repaid. The holder can claim the money, and the NFT is burned when they do."
    : inv.status === "Defaulted" ? "Defaulted. The receivable stays with its holder while the claim is sorted out."
    : `Whoever holds this NFT is owed ${formatAmount(inv.faceAmount)} on ${formatDate(inv.dueDate)}. It can be sold or moved like any NFT, and the claim moves with it.`;
  return (
    <Card className="p-6">
      <h2 className="text-base font-semibold">Proof of ownership</h2>
      <p className="mt-1 text-sm text-ink-soft">{closing}</p>
      <dl className="mt-4 grid gap-2 text-sm">
        <div className="flex justify-between gap-4"><dt className="text-ink-muted">Owed to</dt><dd className="m-0"><TxLink address={inv.holder} /></dd></div>
        <div className="flex justify-between gap-4"><dt className="text-ink-muted">Amount owed</dt><dd className="m-0">{formatAmount(inv.faceAmount)}</dd></div>
        <div className="flex justify-between gap-4">
          <dt className="text-ink-muted">Receivable NFT</dt>
          <dd className="m-0"><TxLink address={contracts.invoiceReceivable} label={`Token #${inv.id}`} /></dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-ink-muted">The NFT is an ERC-721 on Base. The market contract pays the USDC to whoever owns it when the claim is made.</p>
    </Card>
  );
}
