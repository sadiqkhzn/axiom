// Visa use case #12 — verified autonomous procurement.
//
// Before paying, the agent investigates the merchant (identity + sanctions + website) and blocks an unsuitable
// one; for a suitable one it makes the payment under a Trusted Agent Protocol authorisation (no real money moves),
// and after delivery it independently verifies the merchant delivered as the entity it claimed to be. It reuses
// the clearance agent, the Visa TAP authorisation (src/visa.ts) and the verifier (src/verify.ts).
//
// Usage:
//   node src/procure.ts                                   # demo: one blocked merchant + one completed+verified
//   node src/procure.ts "Siemens AG" --order 250000       # one merchant

import { ClearanceAgent, renderReport, type EvidencePack } from './agent.ts';
import { authorizePayment } from './visa.ts';
import { verify, renderVerification, type VerificationReport, type Submission } from './verify.ts';

export type ProcurementOutcome = 'BLOCKED_PRE_PROCUREMENT' | 'DELIVERED_AND_VERIFIED' | 'DELIVERY_DISPUTED' | 'DELIVERY_UNCONFIRMED';

export type ProcurementResult = {
  merchant: string;
  orderUsd: number;
  outcome: ProcurementOutcome;
  clearance: EvidencePack;
  payment?: { via: string; keyid: string; signature: string; idempotencyKey: string };
  verification?: VerificationReport;
  summary: string;
};

export async function procure(merchant: string, orderUsd: number, website?: string | null): Promise<ProcurementResult> {
  // 1) Investigate the merchant before any payment is authorised.
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty: merchant, website: website ?? null, order: { amountUsd: orderUsd, currency: 'USD' } });
  if (clearance.decision !== 'GO') {
    return { merchant, orderUsd, outcome: 'BLOCKED_PRE_PROCUREMENT', clearance, summary: `Payment of $${orderUsd.toLocaleString('en-US')} to ${merchant} was BLOCKED before procurement — the pre-payment investigation returned ${clearance.decision}.` };
  }
  // 2) Authorise the payment under the Trusted Agent Protocol (TAP). No real money is moved.
  const payment = authorizePayment({ merchant, amountUsd: orderUsd, purpose: 'procurement payment' });
  // 3) After delivery, independently verify the merchant delivered as the registered entity it claimed to be.
  const verification = await verify({
    task: `${merchant} delivered the order as the registered entity`,
    requiredChecks: ['identity'],
    claims: [{ kind: 'identity', subject: merchant, expect: 'registered', statement: `${merchant} is the registered active entity that fulfilled the order` }],
  } as Submission);
  const outcome: ProcurementOutcome = verification.verdict === 'COMPLETE' ? 'DELIVERED_AND_VERIFIED' : verification.verdict === 'INCORRECT' ? 'DELIVERY_DISPUTED' : 'DELIVERY_UNCONFIRMED';
  return { merchant, orderUsd, outcome, clearance, payment, verification, summary: `Cleared ${merchant}, authorised $${orderUsd.toLocaleString('en-US')} (TAP ${payment.via}), delivery ${outcome}.` };
}

export function renderProcurement(r: ProcurementResult): string {
  const indent = (s: string) => s.split('\n').map((l) => '   ' + l).join('\n');
  const L: string[] = [];
  L.push(`Verified autonomous procurement — ${r.merchant} · order $${r.orderUsd.toLocaleString('en-US')}`);
  L.push(`Outcome: ${r.outcome}`);
  L.push('');
  L.push('1) Pre-payment investigation:');
  L.push(indent(renderReport(r.clearance)));
  if (r.payment) {
    L.push('');
    L.push(`2) Authorised payment — TAP ${r.payment.via} · keyid ${r.payment.keyid} · sig ${r.payment.signature.slice(0, 22)}… · idem ${r.payment.idempotencyKey.slice(0, 8)}`);
  }
  if (r.verification) {
    L.push('');
    L.push('3) Post-delivery verification:');
    L.push(indent(renderVerification(r.verification)));
  }
  L.push('');
  L.push(r.summary);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--order');
  const order = oi >= 0 ? Number(args[oi + 1]) : 250000;
  if (oi >= 0) args.splice(oi, 2);
  const merchant = args.join(' ').trim();
  if (merchant) {
    console.log(renderProcurement(await procure(merchant, order)));
  } else {
    const cases: [string, number, string | null][] = [
      ['Rosoboronexport', 50000, null],
      ['Siemens AG', 250000, 'siemens.com'],
    ];
    for (const [m, amt, site] of cases) {
      console.log('\n' + '='.repeat(72));
      console.log(renderProcurement(await procure(m, amt, site)));
    }
  }
}
