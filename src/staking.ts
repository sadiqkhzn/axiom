// P2P.org use cases #45–#48 — Staking & Validator Assurance, verified from public chain data.
//
// The named Telegraph staking intents route to a general LLM that disclaims ("I cannot provide real-time validator
// data"), which our answer-quality bar rejects — so, as with our RPC and service assurance, this engine MEASURES
// the real thing instead: it reads Solana validator state straight off public RPCs (getVoteAccounts) and
// cross-checks two independent endpoints. Every number is observed on-chain; nothing is an LLM guess.
//
//   #47 Validator Reliability     — delinquency, vote lag behind the tip and commission → RELIABLE / WATCH / AVOID
//   #46 Staking Allocation        — rank candidates by liveness, commission and stake concentration → ALLOCATE / HOLD
//   #45 Staking Reward Assurance  — commission drag + liveness → ON_TRACK / ERODED / AT_RISK for a delegator's rewards
//   #48 Commercialisation         — this assurance is itself a reachable provider (MCP tool + /api/rpc + npm SDK)
//
// Signals are the comparable ones getVoteAccounts actually exposes: the `delinquent` flag, how far each validator's
// last vote lags the network tip (max lastVote), commission, whether it earned credits this epoch, and its share of
// total stake. (Raw epochCredits totals are cumulative and vary ~60x between validators, so they are used only as an
// "is it still earning credits this epoch" liveness check, never as a cross-validator score.)
//
// Keyless and free: public Solana RPC reads, no wallet, no Telegraph spend. Two endpoints are queried and their
// counts cross-checked so one bad RPC cannot skew the picture. classifyValidator is a pure function, unit-tested.
//
// Usage:
//   node src/staking.ts                      # assess + rank the top validators by stake
//   node src/staking.ts --top 15
//   node src/staking.ts <votePubkey>         # assess one specific validator

import { fileURLToPath } from 'node:url';

const RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
const LAMPORTS = 1e9;

export type Slo = { maxCommission: number; watchSlotsBehind: number; avoidSlotsBehind: number; maxConcentrationPct: number };
export const DEFAULT_SLO: Slo = { maxCommission: 10, watchSlotsBehind: 32, avoidSlotsBehind: 150, maxConcentrationPct: 5 };

export type ValidatorRaw = {
  votePubkey: string; nodePubkey: string; commission: number;
  activatedStake: number; epochCredits: [number, number, number][]; lastVote: number;
};
export type Validator = {
  votePubkey: string; nodePubkey: string; commission: number;
  stakeSol: number; earningCredits: boolean; lastVote: number; slotsBehind: number; delinquent: boolean;
};
export type NetworkCtx = { tipSlot: number; totalStakeSol: number; validators: number; delinquents: number };

export type Reliability = 'RELIABLE' | 'WATCH' | 'AVOID';
export type RewardStatus = 'ON_TRACK' | 'ERODED' | 'AT_RISK';

export type ValidatorAssessment = {
  votePubkey: string;
  reliability: Reliability;
  rewardStatus: RewardStatus;
  score: number;             // allocation score in [0,1], higher is better
  slotsBehind: number;
  concentrationPct: number;
  reasons: string[];
  useCases: Record<string, string>;
};

// ---- live reads -----------------------------------------------------------------------------------------------
async function getVoteAccounts(rpc: string): Promise<{ current: ValidatorRaw[]; delinquent: ValidatorRaw[] }> {
  const res = await fetch(rpc, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getVoteAccounts', params: [{ keepUnstakedDelinquents: false }] }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${rpc}: HTTP ${res.status}`);
  const j = await res.json() as any;
  if (!j.result) throw new Error(`${rpc}: no result`);
  return j.result;
}

function earningCreditsThisEpoch(epochCredits: [number, number, number][]): boolean {
  if (!epochCredits || epochCredits.length === 0) return false;
  const last = epochCredits[epochCredits.length - 1]!;
  return (last[1] ?? 0) - (last[2] ?? 0) > 0; // earned credits in the most recent epoch
}

function normalize(v: ValidatorRaw, delinquent: boolean): Validator {
  return {
    votePubkey: v.votePubkey, nodePubkey: v.nodePubkey, commission: v.commission,
    stakeSol: v.activatedStake / LAMPORTS, earningCredits: earningCreditsThisEpoch(v.epochCredits),
    lastVote: v.lastVote, slotsBehind: 0, delinquent,
  };
}

// ---- pure verdict logic (unit-tested, network-free) -----------------------------------------------------------
export function classifyValidator(v: Validator, ctx: NetworkCtx, slo: Slo = DEFAULT_SLO): ValidatorAssessment {
  const reasons: string[] = [];
  const concentrationPct = ctx.totalStakeSol > 0 ? Math.round((v.stakeSol / ctx.totalStakeSol) * 10000) / 100 : 0;
  const behind = v.slotsBehind;

  // #47 Validator Reliability
  let reliability: Reliability = 'RELIABLE';
  if (v.delinquent) { reliability = 'AVOID'; reasons.push('validator is DELINQUENT (not voting)'); }
  else if (v.commission >= 100) { reliability = 'AVOID'; reasons.push('commission is 100% — delegator earns nothing'); }
  else if (behind > slo.avoidSlotsBehind) { reliability = 'AVOID'; reasons.push(`${behind} slots behind the tip — not keeping up`); }
  else if (!v.earningCredits) { reliability = 'AVOID'; reasons.push('earned no vote credits this epoch'); }
  else {
    if (v.commission > slo.maxCommission) { reliability = 'WATCH'; reasons.push(`commission ${v.commission}% exceeds the ${slo.maxCommission}% target`); }
    if (behind > slo.watchSlotsBehind) { reliability = 'WATCH'; reasons.push(`${behind} slots behind the tip`); }
    if (concentrationPct > slo.maxConcentrationPct) { reliability = 'WATCH'; reasons.push(`holds ${concentrationPct}% of stake — concentration raises systemic risk`); }
  }

  // #45 Staking Reward Assurance
  let rewardStatus: RewardStatus;
  if (v.delinquent || !v.earningCredits || behind > slo.avoidSlotsBehind) rewardStatus = 'AT_RISK';
  else if (v.commission > slo.maxCommission) rewardStatus = 'ERODED';
  else rewardStatus = 'ON_TRACK';

  // #46 Staking Allocation score in [0,1] (higher = better delegation target)
  const liveness = Math.max(0, 1 - behind / slo.avoidSlotsBehind);
  const concPenalty = concentrationPct > slo.maxConcentrationPct * 2 ? 0.5 : 1;
  const score = v.delinquent ? 0
    : Math.round((1 - v.commission / 100) * liveness * concPenalty * 1000) / 1000;

  if (reasons.length === 0) reasons.push(`commission ${v.commission}%, ${behind} slots behind, ${concentrationPct}% of stake`);

  const useCases: Record<string, string> = {
    '#47 Validator Reliability': `${reliability} — ${reasons[0]}`,
    '#46 Staking Allocation': `score ${score} (commission ${v.commission}% · ${behind} slots behind · ${concentrationPct}% of stake)`,
    '#45 Staking Reward Assurance': rewardStatus === 'ON_TRACK'
      ? `ON_TRACK — commission takes ${v.commission}% of rewards, validator is current and earning`
      : rewardStatus === 'ERODED'
        ? `ERODED — ${v.commission}% commission meaningfully reduces delegator yield`
        : `AT_RISK — ${v.delinquent ? 'delinquent' : !v.earningCredits ? 'not earning credits' : `${behind} slots behind`}, rewards are not accruing`,
  };

  return { votePubkey: v.votePubkey, reliability, rewardStatus, score, slotsBehind: behind, concentrationPct, reasons, useCases };
}

// ---- orchestration --------------------------------------------------------------------------------------------
export type StakingResult = {
  network: NetworkCtx & { rpcConsensus: string };
  allocation: { verdict: 'ALLOCATE' | 'HOLD'; top: ValidatorAssessment[] };
  assessed: ValidatorAssessment[];
  generatedAt: string;
};

export async function assessStaking(opts: { top?: number; validator?: string; slo?: Partial<Slo> } = {}): Promise<StakingResult> {
  const top = Math.max(1, Math.min(50, opts.top ?? 10));
  const slo: Slo = { ...DEFAULT_SLO, ...(opts.slo ?? {}) };

  // Primary data + an independent cross-check (correctness, like our RPC assurance).
  const [primary, secondary] = await Promise.allSettled(RPCS.map(getVoteAccounts));
  if (primary.status !== 'fulfilled') throw new Error(`no Solana RPC responded: ${(primary as PromiseRejectedResult).reason}`);
  const data = primary.value;
  const current = data.current.map((v) => normalize(v, false));
  const delinquent = data.delinquent.map((v) => normalize(v, true));
  const all = [...current, ...delinquent];

  // Network tip = the furthest lastVote any validator has reached; everyone's lag is measured against it.
  const tipSlot = all.reduce((mx, v) => Math.max(mx, v.lastVote), 0);
  for (const v of all) v.slotsBehind = Math.max(0, tipSlot - v.lastVote);

  let rpcConsensus = 'single-rpc (cross-check endpoint unavailable)';
  if (secondary.status === 'fulfilled') {
    const a = data.current.length + data.delinquent.length;
    const b = secondary.value.current.length + secondary.value.delinquent.length;
    const diff = Math.abs(a - b);
    rpcConsensus = diff <= Math.max(3, a * 0.02) ? `consistent (±${diff} across 2 RPCs)` : `DIVERGENT (${a} vs ${b} across 2 RPCs)`;
  }

  const totalStakeSol = all.reduce((s, v) => s + v.stakeSol, 0);
  const ctx: NetworkCtx = { tipSlot, totalStakeSol, validators: current.length, delinquents: delinquent.length };

  let pool: Validator[];
  if (opts.validator) {
    const found = all.find((v) => v.votePubkey === opts.validator || v.nodePubkey === opts.validator);
    if (!found) throw new Error(`validator ${opts.validator} not found in the current or delinquent set`);
    pool = [found];
  } else {
    pool = current.slice().sort((a, b) => b.stakeSol - a.stakeSol).slice(0, top);
  }

  const assessed = pool.map((v) => classifyValidator(v, ctx, slo));
  const ranked = assessed.slice().sort((a, b) => b.score - a.score);
  const eligible = ranked.filter((a) => a.reliability === 'RELIABLE');
  const allocation = {
    verdict: (eligible.length > 0 ? 'ALLOCATE' : 'HOLD') as 'ALLOCATE' | 'HOLD',
    top: (eligible.length > 0 ? eligible : ranked).slice(0, 3),
  };

  return { network: { ...ctx, rpcConsensus }, allocation, assessed, generatedAt: new Date().toISOString() };
}

export function renderStaking(r: StakingResult): string {
  const L: string[] = [];
  L.push(`STAKING & VALIDATOR ASSURANCE — Solana (P2P.org #45-48)`);
  L.push(`  network: ${r.network.validators} active + ${r.network.delinquents} delinquent · tip slot ${r.network.tipSlot} · RPC ${r.network.rpcConsensus}`);
  L.push(`  #46 Allocation: ${r.allocation.verdict}`);
  for (const a of r.allocation.top) L.push(`      → ${a.votePubkey.slice(0, 8)}… score ${a.score} (${a.reliability})`);
  L.push(`  assessed ${r.assessed.length} validator(s):`);
  for (const a of r.assessed.slice(0, 12)) {
    L.push(`    ${a.votePubkey.slice(0, 8)}…  ${a.reliability} · reward ${a.rewardStatus} · score ${a.score} · ${a.slotsBehind} behind`);
    L.push(`        ${a.reasons[0]}`);
  }
  L.push('  #48 Commercialisation: reachable as a provider via MCP (staking_validator_assurance), /api/rpc {staking}, and the npm SDK.');
  return L.join('\n');
}

// ---- CLI -------------------------------------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const topIdx = args.indexOf('--top');
  const top = topIdx >= 0 ? Number(args[topIdx + 1]) : undefined;
  const validator = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--top');
  const r = await assessStaking({ top, validator });
  console.log(renderStaking(r));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
