// Mission 12 — Mining & Power. A viability decision for a crypto-mining or power operation.
//
// Buys the live asset price through Telegraph (a real paid call with a node-verified receipt + signal hash), values
// the operation's declared daily output against its power/running cost, and — if a counterparty is given — clears
// it (sanctions + identity). Returns VIABLE / MARGINAL / HALT: a blocked counterparty or a loss halts it, a thin
// margin flags it, otherwise it is viable. One genuine Telegraph purchase (price), a meaningful decision.
//
// Usage:
//   node src/mining.ts "BTC farm, west Texas" BTC 0.05 2200
//   node src/mining.ts "ETH operation" ETH 1.5 1200 "Rosoboronexport"

import { runDirect } from './direct.ts';
import { ClearanceAgent, type Decision } from './agent.ts';

export type MiningDecision = {
  operation: string;
  asset: string;
  dailyOutput: number; // coins/day the operation claims
  priceUsd: number | null;
  dailyRevenueUsd: number | null;
  dailyCostUsd: number | null;
  dailyMarginUsd: number | null;
  counterparty: string | null;
  counterpartyDecision: Decision | null;
  decision: 'VIABLE' | 'MARGINAL' | 'HALT';
  rationale: string;
  priceSignal: string | null;
  priceReceipt: string | null;
};

export async function assessMining(input: { operation: string; asset: string; dailyOutput: number; dailyCostUsd?: number; counterparty?: string | null; website?: string | null }): Promise<MiningDecision> {
  const px = await runDirect(`What is the current price of ${input.asset} in USD?`);
  const a: any = px.answer;
  const priceUsd = typeof a?.price_usd === 'number' ? a.price_usd : null;
  const dailyRevenueUsd = priceUsd != null ? Number((priceUsd * input.dailyOutput).toFixed(2)) : null;
  const dailyCostUsd = input.dailyCostUsd ?? null;
  const dailyMarginUsd = dailyRevenueUsd != null && dailyCostUsd != null ? Number((dailyRevenueUsd - dailyCostUsd).toFixed(2)) : null;

  let counterpartyDecision: Decision | null = null;
  if (input.counterparty) counterpartyDecision = (await new ClearanceAgent({ settle: false }).clear({ counterparty: input.counterparty, website: input.website ?? null })).decision;

  let decision: MiningDecision['decision'];
  let rationale: string;
  if (counterpartyDecision === 'STOP') {
    decision = 'HALT';
    rationale = `Counterparty "${input.counterparty}" is blocked by the verified checks — halt financing/payment.`;
  } else if (dailyMarginUsd != null && dailyMarginUsd < 0) {
    decision = 'HALT';
    rationale = `Unprofitable at the live price: revenue $${dailyRevenueUsd}/day − cost $${dailyCostUsd}/day = $${dailyMarginUsd}/day. Halt until price or cost changes.`;
  } else if (counterpartyDecision === 'REVIEW' || (dailyMarginUsd != null && dailyMarginUsd >= 0 && dailyRevenueUsd != null && dailyMarginUsd < dailyRevenueUsd * 0.1)) {
    decision = 'MARGINAL';
    rationale = counterpartyDecision === 'REVIEW'
      ? `Economics hold, but the counterparty needs human review.`
      : `Thin margin: $${dailyMarginUsd}/day on $${dailyRevenueUsd}/day revenue (<10%). Sensitive to price moves.`;
  } else {
    decision = 'VIABLE';
    rationale = dailyMarginUsd != null
      ? `Viable: revenue $${dailyRevenueUsd}/day − cost $${dailyCostUsd}/day = $${dailyMarginUsd}/day margin at the live ${input.asset} price.`
      : `Live ${input.asset} price values the declared output at $${dailyRevenueUsd}/day${input.counterparty ? ' and the counterparty clears' : ''}. Add a running cost for a full margin.`;
  }
  return {
    operation: input.operation, asset: input.asset.toUpperCase(), dailyOutput: input.dailyOutput, priceUsd,
    dailyRevenueUsd, dailyCostUsd, dailyMarginUsd, counterparty: input.counterparty ?? null, counterpartyDecision,
    decision, rationale, priceSignal: px.signalHash, priceReceipt: px.receiptHash,
  };
}

export function renderMining(m: MiningDecision): string {
  const mark = m.decision === 'VIABLE' ? 'VIABLE ✅' : m.decision === 'HALT' ? 'HALT ⛔' : 'MARGINAL ⚠️';
  const L = [`Mining & power viability — ${m.operation}`, `${mark}  (${m.asset} @ $${m.priceUsd?.toLocaleString('en-US') ?? '?'})`, `  ${m.rationale}`];
  if (m.priceSignal) L.push(`  price signal: ${m.priceSignal.slice(0, 20)}… (re-check on the node)`);
  if (m.counterparty) L.push(`  counterparty ${m.counterparty}: ${m.counterpartyDecision}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [operation, asset, out, cost, counterparty] = process.argv.slice(2);
  if (operation && asset && out) {
    console.log(renderMining(await assessMining({ operation, asset, dailyOutput: Number(out), dailyCostUsd: cost ? Number(cost) : undefined, counterparty: counterparty ?? null })));
  } else {
    console.log(renderMining(await assessMining({ operation: 'BTC farm, west Texas', asset: 'BTC', dailyOutput: 0.05, dailyCostUsd: 2200 })));
    console.log('\n' + '='.repeat(60));
    console.log(renderMining(await assessMining({ operation: 'ETH operation', asset: 'ETH', dailyOutput: 1.5, dailyCostUsd: 1200, counterparty: 'Rosoboronexport' })));
  }
}
