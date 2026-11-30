// Monad use case #15 — a machine-operated intelligence business.
//
// It sells Telegraph-backed answers over the Monad gateway (/api/monad): each customer request is settled in
// Circle USDC on Monad testnet, the business buys the answer from a Telegraph specialist, keeps the margin, and
// books the job in a ledger. This runs a batch of recurring jobs and reports revenue, cost and operating margin
// — real paid intelligence consumption and real on-chain settlement on every job. In this demo the customer and
// operator are the same test wallet, so net USDC is unchanged; the settlements, the Telegraph purchases and the
// per-job accounting are all real and the economics hold when the customer is a third party.
//
// Usage:
//   node src/business.ts                     # run the default batch against the live Monad gateway
//   MONAD_GATEWAY=http://localhost:3000/api/monad node src/business.ts "task one" "task two"

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { monadPayingFetch } from './monad.ts';

export type Sale = {
  task: string;
  product: string;
  monadTx: string | null;
  telegraphReceipt: string | null;
  verified: boolean | null;
  priceUsd: number;
  costUsd: number;
  marginUsd: number;
  error?: string;
};

export type BusinessReport = {
  sales: Sale[];
  totals: { jobs: number; settled: number; revenueUsd: number; costUsd: number; marginUsd: number; marginPct: number };
};

const round = (n: number) => Number(n.toFixed(6));

export async function runBusiness(jobs: string[], gateway: string, key: string): Promise<BusinessReport> {
  const pay = monadPayingFetch(key);
  const sales: Sale[] = [];
  for (const task of jobs) {
    try {
      const res = await pay(gateway, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task }) });
      const d: any = await res.json().catch(() => ({}));
      if (res.status !== 200) {
        sales.push({ task, product: '', monadTx: null, telegraphReceipt: null, verified: null, priceUsd: 0, costUsd: 0, marginUsd: 0, error: d?.error || `HTTP ${res.status}` });
        continue;
      }
      const a = d.answer;
      const product = typeof a === 'object' && a ? String(a.summary || a.answer || JSON.stringify(a)) : String(a ?? '');
      const e = d.economics || {};
      sales.push({
        task,
        product: product.slice(0, 100),
        monadTx: d.monadSettlement?.txHash ?? null,
        telegraphReceipt: d.telegraphReceipt ?? null,
        verified: d.telegraphVerified ?? null,
        priceUsd: Number(e.priceUsd ?? 0),
        costUsd: Number(e.telegraphCostUsd ?? 0),
        marginUsd: Number(e.marginUsd ?? 0),
      });
    } catch (err) {
      sales.push({ task, product: '', monadTx: null, telegraphReceipt: null, verified: null, priceUsd: 0, costUsd: 0, marginUsd: 0, error: (err as Error).message });
    }
  }
  const settled = sales.filter((s) => !s.error);
  const revenueUsd = round(settled.reduce((n, s) => n + s.priceUsd, 0));
  const costUsd = round(settled.reduce((n, s) => n + s.costUsd, 0));
  const marginUsd = round(settled.reduce((n, s) => n + s.marginUsd, 0));
  return {
    sales,
    totals: { jobs: jobs.length, settled: settled.length, revenueUsd, costUsd, marginUsd, marginPct: revenueUsd ? round((marginUsd / revenueUsd) * 100) : 0 },
  };
}

export function renderBusiness(r: BusinessReport): string {
  const L: string[] = [];
  L.push('Machine-operated intelligence business — Telegraph answers sold, settled on Monad');
  for (const s of r.sales) {
    if (s.error) { L.push(`  ✗ ${s.task} — ${s.error}`); continue; }
    L.push(`  ✓ ${s.task}`);
    L.push(`      product: ${s.product}`);
    L.push(`      revenue $${s.priceUsd.toFixed(2)} − cost $${s.costUsd.toFixed(2)} = margin $${s.marginUsd.toFixed(2)}  ·  Monad tx ${s.monadTx ? s.monadTx.slice(0, 14) + '…' : '—'}  ·  Telegraph ${s.verified ? 'verified' : '—'}`);
  }
  const t = r.totals;
  L.push('');
  L.push(`Ledger: ${t.settled}/${t.jobs} jobs settled · revenue $${t.revenueUsd.toFixed(2)} · cost $${t.costUsd.toFixed(2)} · operating margin $${t.marginUsd.toFixed(2)} (${t.marginPct.toFixed(1)}%)`);
  return L.join('\n');
}

function loadKey(): string {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error('EVM_PRIVATE_KEY not found in .env');
  return m[1]!.trim();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const custom = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const jobs = custom.length ? custom : [
    'Is Rosoboronexport on the OFAC sanctions list?',
    'Enrich the company Siemens AG',
    'Is "Hangzhou Hikvision Digital Technology" on a sanctions list?',
  ];
  const gateway = process.env.MONAD_GATEWAY || 'https://axiom-telegraph.vercel.app/api/monad';
  const report = await runBusiness(jobs, gateway, loadKey());
  console.log(renderBusiness(report));
}
