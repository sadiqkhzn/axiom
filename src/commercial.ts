// Visa use case #11 — autonomous paid commercial work.
//
// An agent that runs a paid service: it accepts a commercial task (a counterparty due-diligence report), charges
// the customer a fixed price, purchases the intelligence needed to complete it under a Trusted Agent Protocol
// authorisation and an authorised budget, verifies its own work, delivers the report, and books the economics —
// what the customer paid, what the intelligence cost, and the profit. Run across several jobs it is a P&L for the
// service. Reuses the clearance agent, the Visa TAP authorisation (src/visa.ts) and the verifier.
//
// Usage:
//   node src/commercial.ts                 # run the default batch of paid jobs and print the P&L
//   node src/commercial.ts --price 0.50 "Siemens AG" "Rosoboronexport"

import { ClearanceAgent, renderReport, type EvidencePack } from './agent.ts';
import { authorizePayment } from './visa.ts';
import { verify, type VerificationReport, type Submission } from './verify.ts';

export type Job = {
  counterparty: string;
  revenueUsd: number;
  costUsd: number;
  profitUsd: number;
  decision: string;
  deliveredVerdict: string;
  tap: { via: string; keyid: string; idempotencyKey: string };
  clearance: EvidencePack;
  verification: VerificationReport;
};

export type PnL = {
  jobs: Job[];
  totals: { jobs: number; revenueUsd: number; costUsd: number; profitUsd: number; marginPct: number; profitable: boolean };
};

const round = (n: number) => Number(n.toFixed(6));

async function doJob(counterparty: string, priceUsd: number, website?: string | null): Promise<Job> {
  // The customer commissions a due-diligence report at a fixed price (revenue).
  // Authorise the intelligence spend under TAP within an authorised budget.
  const tap = authorizePayment({ merchant: counterparty, amountUsd: priceUsd, purpose: 'due-diligence report' });
  // Buy the intelligence needed to complete the task (cost).
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty, website: website ?? null });
  const costUsd = clearance.spend.intelligenceUsd;
  // Verify the work before delivering it.
  const verification = await verify({
    task: `due-diligence on ${counterparty}`,
    requiredChecks: ['identity', 'sanctions'],
    claims: [
      { kind: 'identity', subject: counterparty, expect: 'registered', statement: 'a registered entity' },
      { kind: 'sanctions', subject: counterparty, expect: clearance.decision === 'STOP' ? 'sanctioned' : 'clear', statement: 'sanctions position as reported' },
    ],
  } as Submission);
  const revenueUsd = priceUsd;
  return {
    counterparty,
    revenueUsd,
    costUsd,
    profitUsd: round(revenueUsd - costUsd),
    decision: clearance.decision,
    deliveredVerdict: verification.verdict,
    tap: { via: tap.via, keyid: tap.keyid, idempotencyKey: tap.idempotencyKey },
    clearance,
    verification,
  };
}

export async function runService(orders: { counterparty: string; website?: string | null }[], priceUsd: number): Promise<PnL> {
  const jobs: Job[] = [];
  for (const o of orders) jobs.push(await doJob(o.counterparty, priceUsd, o.website));
  const revenueUsd = round(jobs.reduce((n, j) => n + j.revenueUsd, 0));
  const costUsd = round(jobs.reduce((n, j) => n + j.costUsd, 0));
  const profitUsd = round(revenueUsd - costUsd);
  return { jobs, totals: { jobs: jobs.length, revenueUsd, costUsd, profitUsd, marginPct: revenueUsd ? round((profitUsd / revenueUsd) * 100) : 0, profitable: profitUsd > 0 } };
}

export function renderPnL(p: PnL): string {
  const L: string[] = [];
  L.push('Autonomous paid commercial work — counterparty due-diligence service');
  for (const j of p.jobs) {
    L.push(`  • ${j.counterparty}: decision ${j.decision}, delivered ${j.deliveredVerdict}`);
    L.push(`      revenue $${j.revenueUsd.toFixed(2)} − intelligence $${j.costUsd.toFixed(2)} = profit $${j.profitUsd.toFixed(2)}  ·  TAP ${j.tap.via} idem ${j.tap.idempotencyKey.slice(0, 8)}`);
  }
  const t = p.totals;
  L.push('');
  L.push(`P&L over ${t.jobs} jobs: revenue $${t.revenueUsd.toFixed(2)} · cost $${t.costUsd.toFixed(2)} · profit $${t.profitUsd.toFixed(2)} (${t.marginPct.toFixed(1)}% margin) — ${t.profitable ? 'profitable' : 'not profitable'}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const pi = args.indexOf('--price');
  const price = pi >= 0 ? Number(args[pi + 1]) : 0.5;
  if (pi >= 0) args.splice(pi, 2);
  const names = args.filter((a) => !a.startsWith('--'));
  const orders = names.length
    ? names.map((counterparty) => ({ counterparty }))
    : [{ counterparty: 'Siemens AG', website: 'siemens.com' }, { counterparty: 'Rosoboronexport' }];
  console.log(renderPnL(await runService(orders, price)));
}
