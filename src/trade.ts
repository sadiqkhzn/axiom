// Alibaba-style Trade Assurance — clear the supplier and reconcile the invoice before escrow releases.
//
// A buyer funds escrow against a purchase order; the funds release to the supplier only when two independent
// checks pass: (1) the supplier clears on Telegraph (legal identity + sanctions + site safety → GO/REVIEW/STOP),
// and (2) the invoice reconciles arithmetically against the PO (every line total, the subtotal, and the grand
// total). A failed either way holds or splits the escrow instead of paying. The verdict can be anchored on EAS
// so the trade decision is publicly re-readable on-chain.
//
// Env: EVM_PRIVATE_KEY (for Telegraph x402 and, with --anchor, the EAS attestation). Testnet only.
//
// Usage:
//   node src/trade.ts                       # built-in demo: clean, arithmetic-mismatch, sanctioned-supplier
//   node src/trade.ts --anchor              # same, and anchor each verdict on EAS

import { ClearanceAgent, type Decision, type EvidencePack } from './agent.ts';

export type InvoiceLine = { description?: string; quantity: number; unitPrice: number; lineTotal: number };
export type Invoice = { lines: InvoiceLine[]; subtotal: number; tax?: number; shipping?: number; total: number };
export type Deal = { supplier: string; buyer?: string; poUsd: number; invoice: Invoice; website?: string };

export type Reconciliation = { ok: boolean; problems: string[]; computedSubtotal: number; computedTotal: number };

const CENTS = (n: number) => Math.round(n * 100);

// Deterministic arithmetic check: each line total, the subtotal, and the grand total must add up to the cent.
export function reconcile(inv: Invoice): Reconciliation {
  const problems: string[] = [];
  let sum = 0;
  for (const [i, l] of inv.lines.entries()) {
    const expected = CENTS(l.quantity * l.unitPrice);
    if (expected !== CENTS(l.lineTotal)) {
      problems.push(`line ${i + 1}: ${l.quantity} x ${l.unitPrice} = ${(expected / 100).toFixed(2)}, invoice says ${l.lineTotal.toFixed(2)}`);
    }
    sum += CENTS(l.lineTotal);
  }
  if (sum !== CENTS(inv.subtotal)) problems.push(`subtotal: lines sum to ${(sum / 100).toFixed(2)}, invoice says ${inv.subtotal.toFixed(2)}`);
  const computedTotal = CENTS(inv.subtotal) + CENTS(inv.tax ?? 0) + CENTS(inv.shipping ?? 0);
  if (computedTotal !== CENTS(inv.total)) problems.push(`grand total: subtotal+tax+shipping = ${(computedTotal / 100).toFixed(2)}, invoice says ${inv.total.toFixed(2)}`);
  return { ok: problems.length === 0, problems, computedSubtotal: sum / 100, computedTotal: computedTotal / 100 };
}

export type EscrowAction = 'RELEASE' | 'HOLD' | 'REVIEW';
export type TradeVerdict = {
  supplier: string;
  buyer: string | null;
  poUsd: number;
  escrowAction: EscrowAction;
  reason: string;
  clearance: Decision;
  reconciliation: Reconciliation;
  evidence: EvidencePack;
  attestation?: { uid: string; url: string };
};

// RELEASE only when the supplier clears (GO) AND the invoice reconciles. A sanctioned/unknown supplier HOLDs;
// a clean supplier with a bad invoice goes to REVIEW (the arithmetic, not the counterparty, is the problem).
export async function tradeAssurance(deal: Deal, opts?: { settle?: boolean; anchor?: boolean }): Promise<TradeVerdict> {
  const agent = new ClearanceAgent({ settle: opts?.settle ?? false });
  const evidence = await agent.clear({ counterparty: deal.supplier, order: { amountUsd: deal.poUsd, currency: 'USD' }, website: deal.website });
  const rec = reconcile(deal.invoice);

  let escrowAction: EscrowAction;
  let reason: string;
  if (evidence.decision === 'STOP') {
    escrowAction = 'HOLD';
    reason = 'Supplier failed clearance (sanctions/identity) — hold escrow, do not pay.';
  } else if (!rec.ok) {
    escrowAction = 'REVIEW';
    reason = `Invoice does not reconcile — ${rec.problems.join('; ')}. Hold for buyer review before release.`;
  } else if (evidence.decision === 'REVIEW') {
    escrowAction = 'REVIEW';
    reason = 'Supplier clearance is REVIEW (possible match) — confirm before releasing escrow.';
  } else {
    escrowAction = 'RELEASE';
    reason = 'Supplier cleared (GO) and invoice reconciles exactly — release escrow to the supplier.';
  }

  const verdict: TradeVerdict = {
    supplier: deal.supplier, buyer: deal.buyer ?? null, poUsd: deal.poUsd,
    escrowAction, reason, clearance: evidence.decision, reconciliation: rec, evidence,
  };
  if (opts?.anchor) {
    const { anchorDecision } = await import('./attest.ts');
    const receipts = evidence.steps.map((s) => s.receiptHash).filter((h): h is string => Boolean(h));
    const a = await anchorDecision({ subject: `${deal.supplier} / PO $${deal.poUsd}`, decision: `${escrowAction} (${evidence.decision})`, receipts });
    verdict.attestation = { uid: a.uid, url: a.url };
  }
  return verdict;
}

const DEMO: Deal[] = [
  {
    supplier: 'Siemens AG', buyer: 'Acme Robotics', poUsd: 48000, website: 'siemens.com',
    invoice: { lines: [{ description: 'Edge gateway', quantity: 20, unitPrice: 1800, lineTotal: 36000 }, { description: 'Install kit', quantity: 40, unitPrice: 250, lineTotal: 10000 }], subtotal: 46000, tax: 1500, shipping: 500, total: 48000 },
  },
  {
    supplier: 'Siemens AG', buyer: 'Acme Robotics', poUsd: 48000, website: 'siemens.com',
    invoice: { lines: [{ description: 'Edge gateway', quantity: 20, unitPrice: 1800, lineTotal: 40000 }], subtotal: 40000, tax: 0, shipping: 0, total: 48000 }, // 20x1800=36000, not 40000; total wrong
  },
  {
    supplier: 'Rosoboronexport', buyer: 'Acme Robotics', poUsd: 48000,
    invoice: { lines: [{ quantity: 1, unitPrice: 48000, lineTotal: 48000 }], subtotal: 48000, total: 48000 },
  },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  const anchor = process.argv.includes('--anchor');
  for (const deal of DEMO) {
    const v = await tradeAssurance(deal, { anchor });
    const mark = v.escrowAction === 'RELEASE' ? 'RELEASE ✅' : v.escrowAction === 'HOLD' ? 'HOLD ⛔' : 'REVIEW ⚠️';
    console.log(`\n${deal.supplier}  PO $${deal.poUsd}  ->  clearance ${v.clearance}, invoice ${v.reconciliation.ok ? 'reconciles' : 'MISMATCH'}  ->  escrow ${mark}`);
    console.log(`    ${v.reason}`);
    if (v.attestation) console.log(`    EAS: ${v.attestation.url}`);
  }
}
