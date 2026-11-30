// Monad use case #14 — autonomous financial intelligence.
//
// A standing watch over financial metrics (FX, equity prices, liquidity). Each cycle buys every metric it
// watches THROUGH the Monad gateway (src/monad.ts → /api/monad), so every intelligence payment settles in Circle
// USDC on Monad testnet, extracts the number from the verified answer, compares it to the last cycle, and raises
// a finding when a metric moves beyond a threshold. For a trader or treasury that wants a continuous,
// settlement-backed watch rather than a one-off lookup. State is persisted so a scheduler surfaces only moves.
//
// Usage:
//   node src/finance.ts                 # one cycle over the default watch, settled on Monad
//   node src/finance.ts --threshold 1   # flag moves greater than 1%

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { monadPayingFetch } from './monad.ts';

export type Metric = { name: string; task: string; pick?: (answer: any) => number | null };
type Reading = { value: number | null; at: string };
export type FinState = Record<string, Reading>;

export type MetricResult = {
  name: string;
  value: number | null;
  previous: number | null;
  changePct: number | null;
  flagged: boolean;
  monadTx: string | null;
  telegraphReceipt: string | null;
  verified: boolean | null;
  error?: string;
};

export type FinReport = { ranAt: string; movePct: number; results: MetricResult[]; findings: string[]; settledOnMonad: number };

// The dedicated FX intents on the network are EUR/CAD/SEK; each answer carries that currency's rate against many
// others under <ccy>.usd, so a metric-specific picker reads the exact number rather than guessing from prose.
const DEFAULT_WATCH: Metric[] = [
  { name: 'EUR/USD', task: 'what is the current EUR to USD exchange rate', pick: (a) => a?.eur?.usd ?? null },
  { name: 'CAD/USD', task: 'what is the current CAD to USD exchange rate', pick: (a) => a?.cad?.usd ?? null },
  { name: 'SEK/USD', task: 'what is the current SEK to USD exchange rate', pick: (a) => a?.sek?.usd ?? null },
];

// Pull a single comparable number out of a specialist's answer, trying structured fields then the prose.
function numberFrom(answer: any): number | null {
  if (answer == null) return null;
  if (typeof answer === 'number') return answer;
  const a = typeof answer === 'object' ? answer : {};
  for (const k of ['exchange_rate', 'rate', 'price', 'price_usd', 'value', 'converted', 'converted_amount', 'depth', 'liquidity_usd', 'usd']) {
    const v = (a as any)[k];
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  }
  const txt = String(a.summary ?? a.answer ?? answer);
  const m = txt.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export async function financeCycle(watch: Metric[], prev: FinState, key: string, gateway: string, movePct: number): Promise<{ report: FinReport; state: FinState }> {
  const pay = monadPayingFetch(key);
  const state: FinState = { ...prev };
  const results: MetricResult[] = [];
  const findings: string[] = [];
  const ranAt = new Date().toISOString();

  for (const m of watch) {
    try {
      const res = await pay(gateway, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: m.task }) });
      const d: any = await res.json().catch(() => ({}));
      if (res.status !== 200) { results.push({ name: m.name, value: null, previous: prev[m.name]?.value ?? null, changePct: null, flagged: false, monadTx: null, telegraphReceipt: null, verified: null, error: d?.error || `HTTP ${res.status}` }); continue; }
      const value = (m.pick ? m.pick(d.answer) : null) ?? numberFrom(d.answer);
      const previous = prev[m.name]?.value ?? null;
      const changePct = value != null && previous != null && previous !== 0 ? ((value - previous) / previous) * 100 : null;
      const flagged = changePct != null && Math.abs(changePct) >= movePct;
      results.push({ name: m.name, value, previous, changePct, flagged, monadTx: d.monadSettlement?.txHash ?? null, telegraphReceipt: d.telegraphReceipt ?? null, verified: d.telegraphVerified ?? null });
      if (value != null) state[m.name] = { value, at: ranAt };
      if (flagged) findings.push(`${m.name} moved ${changePct!.toFixed(2)}% (${previous} → ${value}) — investigate`);
    } catch (err) {
      results.push({ name: m.name, value: null, previous: prev[m.name]?.value ?? null, changePct: null, flagged: false, monadTx: null, telegraphReceipt: null, verified: null, error: (err as Error).message });
    }
  }
  const settledOnMonad = results.filter((r) => r.monadTx).length;
  return { report: { ranAt, movePct, results, findings, settledOnMonad }, state };
}

export function renderFinance(r: FinReport): string {
  const L: string[] = [];
  L.push(`Autonomous financial intelligence — ${r.results.length} metrics, settled on Monad · cycle ${r.ranAt}`);
  for (const x of r.results) {
    if (x.error) { L.push(`  ✗ ${x.name}: ${x.error}`); continue; }
    const chg = x.changePct == null ? 'baseline' : `${x.changePct >= 0 ? '+' : ''}${x.changePct.toFixed(2)}%`;
    L.push(`  ${x.flagged ? '⚠️' : '•'} ${x.name}: ${x.value}  (${chg})  ·  Monad tx ${x.monadTx ? x.monadTx.slice(0, 14) + '…' : '—'}  ·  Telegraph ${x.verified ? 'verified' : '—'}`);
  }
  L.push('');
  L.push(r.findings.length ? `FINDINGS (${r.findings.length}): ` + r.findings.join(' | ') : 'No metric moved past the threshold this cycle.');
  L.push(`${r.settledOnMonad}/${r.results.length} intelligence payments settled on Monad.`);
  return L.join('\n');
}

const STATE_FILE = fileURLToPath(new URL('../.finance-state.json', import.meta.url));
function loadState(): FinState { try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as FinState; } catch { return {}; } }
function saveState(s: FinState): void { writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }
function loadKey(): string {
  if (process.env.EVM_PRIVATE_KEY) return process.env.EVM_PRIVATE_KEY;
  const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^EVM_PRIVATE_KEY=(.+)$/m);
  if (!m) throw new Error('EVM_PRIVATE_KEY not found in .env');
  return m[1]!.trim();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const ti = args.indexOf('--threshold');
  const movePct = ti >= 0 ? Number(args[ti + 1]) : 0.5;
  const gateway = process.env.MONAD_GATEWAY || 'https://axiom-telegraph.vercel.app/api/monad';
  const { report, state } = await financeCycle(DEFAULT_WATCH, loadState(), loadKey(), gateway, movePct);
  saveState(state);
  console.log(renderFinance(report));
}
