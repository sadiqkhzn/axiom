// Ethereum use case #54 — Cross-Chain Commercial Settlement Intelligence.
//
// Before a business settles a commercial payment, two things decide whether and where it should move: can the
// counterparty be paid at all, and which rail settles it best. This engine establishes the counterparty with
// independently verified Telegraph intelligence (identity + sanctions, real paid calls with node-verified
// receipts), checks that the agreed delivery condition is met, then ranks the settlement rails we actually run
// — by gas model, finality and stablecoin — and recommends one. It never invents live bridge liquidity; the rail
// facts are the real terms of the rails Axiom settles on today.
//
//   SETTLE  — counterparty clears and delivery is confirmed → use the recommended rail
//   HOLD    — counterparty is blocked, or delivery is not yet confirmed
//   REVIEW  — counterparty needs human review before settlement
//
// Usage:
//   node src/crosschain.ts                       # demo: a clean settlement and a blocked one
//   node src/crosschain.ts "Siemens AG" 250000

import { ClearanceAgent, type EvidencePack, type Decision } from './agent.ts';
import { BASE_SEPOLIA, ETHEREUM_SEPOLIA, TEST_USDC } from './telegraph.ts';
import { MONAD_NETWORK } from './monad.ts';

// The settlement rails Axiom actually runs, with their real terms. `gasless` means the payer needs only USDC (the
// facilitator/relayer covers native gas); `finality` is the practical settlement speed; `score` is lower = better,
// used only to pick a default route — the full table is always returned so a treasury can choose on its own policy.
type Rail = {
  id: string;
  label: string;
  network: string;
  usdc: string | null;
  scheme: string;
  gasless: boolean;
  finality: string;
  note: string;
  score: number;
};

const RAILS: Rail[] = [
  {
    id: 'base-sepolia', label: 'Base Sepolia (L2)', network: BASE_SEPOLIA, usdc: TEST_USDC[BASE_SEPOLIA] ?? null,
    scheme: 'exact / EIP-3009', gasless: true, finality: '~2s, low fee',
    note: 'Gasless EIP-3009: payer needs only USDC. Axiom’s default rail; the node charges exact here.', score: 1,
  },
  {
    id: 'monad-testnet', label: 'Monad testnet', network: MONAD_NETWORK, usdc: 'Circle USDC',
    scheme: 'exact / EIP-3009', gasless: true, finality: 'sub-second',
    note: 'Public Monad facilitator settles the payment and covers gas; payer needs only testnet USDC.', score: 2,
  },
  {
    id: 'eth-sepolia', label: 'Ethereum Sepolia (L1)', network: ETHEREUM_SEPOLIA, usdc: TEST_USDC[ETHEREUM_SEPOLIA] ?? null,
    scheme: 'escrow', gasless: false, finality: '~12s, higher fee',
    note: 'L1 escrow path; payer needs native ETH for gas. Use when L1 finality/escrow is required.', score: 3,
  },
  {
    id: 'solana-devnet', label: 'Solana devnet (Pay.sh)', network: 'solana:devnet', usdc: 'SPL USDC',
    scheme: 'Pay.sh / MPP', gasless: true, finality: 'sub-second',
    note: 'Pay.sh charge with an optional sponsored fee payer; non-EVM destination.', score: 2,
  },
];

export type SettlementInput = {
  payee: string; // counterparty to be paid
  amountUsd: number;
  website?: string | null;
  delivered?: boolean; // has the agreed delivery condition been satisfied? default true
  allowRails?: string[]; // restrict to a subset of rail ids
};

export type SettlementPlan = {
  payee: string;
  amountUsd: number;
  action: 'SETTLE' | 'HOLD' | 'REVIEW';
  counterparty: Decision;
  delivered: boolean;
  recommended: Rail | null;
  rails: Rail[];
  rationale: string;
  clearance: EvidencePack;
  receipts: number;
};

export async function planSettlement(input: SettlementInput): Promise<SettlementPlan> {
  const delivered = input.delivered ?? true;
  const clearance = await new ClearanceAgent({ settle: false }).clear({
    counterparty: input.payee,
    website: input.website ?? null,
    order: { amountUsd: input.amountUsd, currency: 'USD', description: 'cross-chain settlement' },
  });
  const counterparty = clearance.decision;

  const rails = RAILS.filter((r) => !input.allowRails || input.allowRails.includes(r.id)).slice().sort((a, b) => a.score - b.score);
  const recommended = rails[0] ?? null;

  let action: SettlementPlan['action'];
  let rationale: string;
  if (counterparty === 'STOP') {
    action = 'HOLD';
    const why = clearance.rationale.find((r) => /sanction|blocked|do not/i.test(r)) ?? 'a blocking check failed';
    rationale = `Do not settle: the counterparty is blocked — ${why}`;
  } else if (!delivered) {
    action = 'HOLD';
    rationale = 'Counterparty is acceptable, but the agreed delivery condition is not yet confirmed — hold settlement until it is.';
  } else if (counterparty === 'REVIEW') {
    action = 'REVIEW';
    rationale = `Counterparty needs human review before settling. If cleared, settle on ${recommended?.label} (${recommended?.finality}).`;
  } else {
    action = 'SETTLE';
    rationale = `Clear to settle. Recommended rail: ${recommended?.label} — ${recommended?.scheme}, ${recommended?.finality}${recommended?.gasless ? ', gasless (USDC only)' : ', needs native gas'}.`;
  }

  const receipts = clearance.steps.filter((s) => s.receiptHash).length;
  return { payee: input.payee, amountUsd: input.amountUsd, action, counterparty, delivered, recommended, rails, rationale, clearance, receipts };
}

export function renderSettlement(p: SettlementPlan): string {
  const L: string[] = [];
  const mark = p.action === 'SETTLE' ? 'SETTLE ✅' : p.action === 'HOLD' ? 'HOLD ⛔' : 'REVIEW ⚠️';
  L.push(`Cross-chain settlement — ${p.payee} ($${p.amountUsd.toLocaleString('en-US')})`);
  L.push(`${mark}   counterparty: ${p.counterparty} · delivery: ${p.delivered ? 'confirmed' : 'pending'} · ${p.receipts} receipts`);
  L.push(`  ${p.rationale}`);
  L.push('  Rails considered (best first):');
  for (const r of p.rails) {
    const tag = p.recommended?.id === r.id && p.action === 'SETTLE' ? ' ◄ recommended' : '';
    L.push(`    ${r.label} — ${r.scheme}, ${r.finality}${r.gasless ? ', gasless' : ', needs gas'}${tag}`);
  }
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [name, amt] = process.argv.slice(2);
  if (name) {
    console.log(renderSettlement(await planSettlement({ payee: name, amountUsd: Number(amt) || 100000, website: null })));
  } else {
    console.log(renderSettlement(await planSettlement({ payee: 'Siemens AG', amountUsd: 250000, website: 'siemens.com' })));
    console.log('\n' + '='.repeat(72));
    console.log(renderSettlement(await planSettlement({ payee: 'Rosoboronexport', amountUsd: 85000 })));
  }
}
