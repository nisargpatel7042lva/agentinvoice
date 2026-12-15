// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HowItWorks } from "./HowItWorks";
import { Section } from "./Section";
import { Term } from "./Term";
import { THEME_KEY, ThemeToggle } from "./ThemeToggle";
import { STATUSES, approvalFixture, ensAgentFixture, invoiceFixtures, payPolicyFixture } from "@invoiceagent/shared";
import { ApprovalCard } from "./ApprovalCard";
import { EmptyState } from "./EmptyState";
import { EnsPanel, PermissionsPanel } from "./EnsPanel";
import { Stepper } from "./Stepper";
import { InvoiceCard } from "./InvoiceCard";
import { PolicyPanel } from "./PolicyPanel";
import { ScoreBadge } from "./ScoreBadge";
import { CreditScoreCard } from "./CreditScoreCard";
import { PartyDialog } from "./PartyDialog";
import { StatusBadge } from "./StatusBadge";
import { Toast } from "./Toast";
import { TxLink } from "./TxLink";
import { copy } from "@/lib/copy";
import { computeCreditReport } from "@invoiceagent/shared";

afterEach(cleanup);

describe("components render", () => {
  it("PartyDialog links the ENS name and address to public verifiers and closes on Escape", () => {
    const vault = "0x2222222222222222222222222222222222222222";
    let closed = false;
    render(
      <PartyDialog
        node={{ id: vault, name: "buyer.agentinvoicenf71.eth", role: "buyer", band: "A", volume: 42, invoices: 3 }}
        links={[{ id: "owes:a->b", source: "0x1111111111111111111111111111111111111111", target: vault, kind: "owes", count: 2, hbar: 20, health: "good" }]}
        nameOf={(id) => (id === vault ? "buyer" : "acme.eth")}
        onClose={() => (closed = true)}
      />,
    );
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("https://sepolia.app.ens.domains/buyer.agentinvoicenf71.eth");
    expect(hrefs).toContain("https://sepolia.etherscan.io/address/" + vault);
    expect(hrefs).toContain("/agent/" + vault);
    expect(screen.getByRole("dialog").textContent).toContain("acme.eth");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closed).toBe(true);
  });

  it("StatusBadge shows every status as text", () => {
    for (const s of STATUSES) render(<StatusBadge status={s} />);
    for (const s of STATUSES) expect(screen.getByText(s)).toBeTruthy();
  });

  it("ScoreBadge shows band and value, but no value for New", () => {
    render(<ScoreBadge band="A" value={86} />);
    render(<ScoreBadge band="New" value={null} />);
    expect(screen.getByText("A · 86")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
  });

  it("ScoreBadge supports score prop", () => {
    render(<ScoreBadge band="A" score={782} />);
    render(<ScoreBadge band="New" score={null} />);
    expect(screen.getByText("782 · A")).toBeTruthy();
    expect(screen.getByText("— · New")).toBeTruthy();
  });

  it("CreditScoreCard renders gauge, score, factors, and proof links", () => {
    const report = computeCreditReport({
      vault: ensAgentFixture.vault,
      invoices: invoiceFixtures,
      now: 1_794_500_000,
    });
    render(<CreditScoreCard report={report} />);
    expect(screen.getByRole("region", { name: "Buyer credit score" })).toBeTruthy();
    expect(screen.getByText("Payment history")).toBeTruthy();
    expect(screen.getByText("Defaults & recency")).toBeTruthy();
    expect(screen.getByText("Exposure vs limit")).toBeTruthy();
    expect(screen.getByText("History length")).toBeTruthy();
    expect(screen.getByText("Track record size")).toBeTruthy();
    expect(screen.getByText(copy.creditScore.howItWorks.title)).toBeTruthy();
  });

  it("InvoiceCard, PolicyPanel, TxLink, EmptyState, Toast", () => {
    render(<InvoiceCard invoice={invoiceFixtures[1]} band="B" />);
    render(<PolicyPanel policy={payPolicyFixture} dailyLimit="5000000000" threshold="1000000000" spentToday="0" allowedSuppliers={2} />);
    render(<TxLink address={ensAgentFixture.vault} />);
    render(<EmptyState message={copy.empty.market} />);
    render(<Toast kind="error" message={copy.error.generic} />);
    expect(screen.getByText(copy.invoice.title("2"))).toBeTruthy();
    expect(screen.getByText(copy.policy.title)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toContain("sepolia.basescan.org/address/");
    expect(screen.getByText(copy.empty.market)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(copy.error.generic);
  });

  it("EnsPanel present, missing, expired, revoked, unreachable", () => {
    const { unmount } = render(<EnsPanel state={{ kind: "present", agent: ensAgentFixture }} vaultOnChain={ensAgentFixture.vault} />);
    expect(screen.getByText(copy.ens.addrMatch)).toBeTruthy();
    expect(screen.getAllByText(copy.ens.setBy.sponsor).length).toBe(3);
    unmount();
    const cases = [
      [{ kind: "missing" }, copy.ens.missing],
      [{ kind: "expired", agent: { ...ensAgentFixture, expiresAt: 1 } }, copy.ens.expired],
      [{ kind: "revoked" }, copy.ens.revoked],
      [{ kind: "unreachable" }, copy.ens.unreachable],
    ] as const;
    for (const [state, text] of cases) {
      const r = render(<EnsPanel state={state} />);
      expect(screen.getByText(text)).toBeTruthy();
      r.unmount();
    }
  });

  it("PermissionsPanel is built from ENS_ROLES", () => {
    render(<PermissionsPanel />);
    expect(screen.getByText("addr, limit, threshold")).toBeTruthy();
    expect(screen.getByText("paid, late, status")).toBeTruthy();
    expect(screen.getByText("expires")).toBeTruthy();
  });

  it("HowItWorks shows three steps and hides once dismissed", async () => {
    localStorage.clear();
    render(<HowItWorks />);
    expect(await screen.findByText(copy.onboarding.steps[0].title)).toBeTruthy();
    fireEvent.click(screen.getByText(copy.onboarding.dismiss));
    expect(screen.queryByText(copy.onboarding.title)).toBeNull();
    expect(localStorage.getItem("ai.onboarding.dismissed")).toBe("1");
  });

  it("Section starts closed and Term explains jargon", () => {
    render(<Section title="Details">hidden body</Section>);
    expect(screen.getByText("Details").closest("details")?.open).toBe(false);
    render(<Term explain="sponsor">Sponsor</Term>);
    expect(screen.getByRole("tooltip").textContent).toBe(copy.glossary.sponsor);
  });

  it("ThemeToggle flips data-theme and remembers the choice", async () => {
    localStorage.clear();
    document.documentElement.dataset.theme = "light";
    render(<ThemeToggle />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("Stepper marks Late in place of Paid", () => {
    render(<Stepper status="Late" />);
    expect(screen.getByText("Late")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
  });

  it("ApprovalCard shows buttons only while pending", () => {
    const r = render(<ApprovalCard approval={approvalFixture} agentName="buyer-agent.eth" amount="1200000000" threshold="1000000000" />);
    expect(screen.getByText(copy.approval.approve)).toBeTruthy();
    r.unmount();
    render(<ApprovalCard approval={{ ...approvalFixture, state: "expired" }} agentName="x" amount="1" threshold="1" />);
    expect(screen.queryByText(copy.approval.approve)).toBeNull();
    expect(screen.getByText(copy.approval.expired)).toBeTruthy();
  });
});
