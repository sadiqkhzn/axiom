// Ethereum use case #51 — Institutional Stablecoin Treasury Intelligence.
//
// A continuous watch over a stablecoin treasury. For each position it establishes the issuer's standing with
// independently verified Telegraph intelligence (legal identity + sanctions, each a real paid call with a
// node-verified receipt), screens every custody / counterparty address against the OFAC digital-currency SDN list,
// and rolls the positions into a portfolio view with the exposure that needs action. The verdict is grounded in
// evidence we can check — the issuer's verified standing and sanctioned-address exposure — not in asserted reserve
// quality: the issuer reference below only names the legal entity (public) so the clearance screens the right one.
//
//   HOLD   — issuer clears and no custody address is sanctioned
//   REVIEW — issuer needs review, or an issuer could not be resolved to a verified entity
//   EXIT   — issuer is blocked, or a custody / counterparty address is on the OFAC SDN list
//
// Usage:
//   node src/treasury.ts            # demo portfolio: a clean book and one with a sanctioned custody address

import { ClearanceAgent, type EvidencePack, type Decision } from './agent.ts';
import { screenAddress, looksLikeAddress } from './ofac_addresses.ts';

// Public legal entity behind each major stablecoin, so the clearance screens the issuer, not the ticker. Jurisdiction
// is context only; the decision comes from the live clearance + address screen, never from this table.
const ISSUERS: Record<string, { issuer: string; jurisdiction: string }> = {
  USDC: { issuer: 'Circle Internet Financial', jurisdiction: 'US (regulated)' },
  USDT: { issuer: 'Tether Holdings Limited', jurisdiction: 'offshore' },
  PYUSD: { issuer: 'Paxos Trust Company', jurisdiction: 'US (NYDFS)' },
  USDP: { issuer: 'Paxos Trust Company', jurisdiction: 'US (NYDFS)' },
  GUSD: { issuer: 'Gemini Trust Company', jurisdiction: 'US (NYDFS)' },
  DAI: { issuer: 'Sky Protocol', jurisdiction: 'decentralised' },
  USDS: { issuer: 'Sky Protocol', jurisdiction: 'decentralised' },
  FDUSD: { issuer: 'First Digital Trust', jurisdiction: 'Hong Kong' },
  TUSD: { issuer: 'Techteryx', jurisdiction: 'offshore' },
};

export type Position = {
  stablecoin: string; // ticker, e.g. USDC
  amountUsd: number;
  custody?: string[] | null; // custody / counterparty addresses to screen
  issuer?: string | null; // override the resolved issuer entity
};

export type PositionAssessment = {
  stablecoin: string;
  issuer: string;
  jurisdiction: string;
  amountUsd: number;
  verdict: 'HOLD' | 'REVIEW' | 'EXIT';
  issuerDecision: Decision | 'unresolved';
  sanctionedCustody: string[];
  rationale: string;
  clearance: EvidencePack | null;
};

export type TreasuryReport = {
  positions: PositionAssessment[];
  totalUsd: number;
  exposure: { hold: number; review: number; exit: number };
  atRiskUsd: number; // REVIEW + EXIT
  receipts: number;
  generatedAt: string;
};

async function assess(agent: ClearanceAgent, p: Position): Promise<PositionAssessment> {
  const ticker = p.stablecoin.toUpperCase();
  const ref = ISSUERS[ticker];
  const issuer = p.issuer ?? ref?.issuer ?? '';
  const jurisdiction = ref?.jurisdiction ?? 'unknown';

  // Screen custody / counterparty addresses against the OFAC digital-currency SDN list (local, no spend).
  const sanctionedCustody = (p.custody ?? []).filter((a) => looksLikeAddress(a) && screenAddress(a).sanctioned);

  // Establish the issuer's standing with verified Telegraph intelligence (real receipts). Unresolved issuer → REVIEW.
  let clearance: EvidencePack | null = null;
  let issuerDecision: Decision | 'unresolved' = 'unresolved';
  if (issuer) {
    clearance = await agent.clear({ counterparty: issuer });
    issuerDecision = clearance.decision;
  }

  let verdict: PositionAssessment['verdict'];
  let rationale: string;
  if (sanctionedCustody.length > 0) {
    verdict = 'EXIT';
    rationale = `A custody/counterparty address is on the OFAC SDN list (${sanctionedCustody[0]}). Move the position to an unsanctioned address.`;
  } else if (issuerDecision === 'STOP') {
    verdict = 'EXIT';
    rationale = `Issuer ${issuer} is blocked by the verified checks — exit the position.`;
  } else if (issuerDecision === 'unresolved') {
    verdict = 'REVIEW';
    rationale = `Could not resolve ${ticker} to a verified issuer entity; review the holding manually.`;
  } else if (issuerDecision === 'REVIEW') {
    verdict = 'REVIEW';
    rationale = `Issuer ${issuer} needs human review before this exposure is relied on.`;
  } else {
    verdict = 'HOLD';
    rationale = `Issuer ${issuer} clears (${jurisdiction}) and no custody address is sanctioned.`;
  }
  return { stablecoin: ticker, issuer: issuer || '(unresolved)', jurisdiction, amountUsd: p.amountUsd, verdict, issuerDecision, sanctionedCustody, rationale, clearance };
}

export async function assessTreasury(positions: Position[]): Promise<TreasuryReport> {
  const agent = new ClearanceAgent({ settle: false });
  const assessments: PositionAssessment[] = [];
  for (const p of positions) assessments.push(await assess(agent, p));

  const exposure = { hold: 0, review: 0, exit: 0 };
  let receipts = 0;
  for (const a of assessments) {
    exposure[a.verdict.toLowerCase() as 'hold' | 'review' | 'exit'] += a.amountUsd;
    receipts += a.clearance?.steps.filter((s) => s.receiptHash).length ?? 0;
  }
  const totalUsd = assessments.reduce((s, a) => s + a.amountUsd, 0);
  return { positions: assessments, totalUsd, exposure, atRiskUsd: exposure.review + exposure.exit, receipts, generatedAt: new Date().toISOString() };
}

export function renderTreasury(r: TreasuryReport): string {
  const L: string[] = [];
  const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
  L.push(`Stablecoin treasury assurance — ${usd(r.totalUsd)} across ${r.positions.length} positions`);
  for (const a of r.positions) {
    const mark = a.verdict === 'HOLD' ? 'HOLD ✅' : a.verdict === 'EXIT' ? 'EXIT ⛔' : 'REVIEW ⚠️';
    L.push(`  ${mark}  ${a.stablecoin} ${usd(a.amountUsd)} — ${a.issuer}`);
    L.push(`         ${a.rationale}`);
  }
  L.push(`At-risk exposure: ${usd(r.atRiskUsd)} (review ${usd(r.exposure.review)} + exit ${usd(r.exposure.exit)}) · ${r.receipts} verified receipts`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // A currently OFAC-SDN-listed EVM address, to prove the screen flips a position to EXIT.
  const SANCTIONED = '0x098B716B8Aaf21512996dC57EB0615e2383E2f96';
  const demo: Position[] = [
    { stablecoin: 'USDC', amountUsd: 2_500_000, custody: ['0x28C6c06298d514Db089934071355E5743bf21d60'] },
    { stablecoin: 'PYUSD', amountUsd: 750_000 },
    { stablecoin: 'USDT', amountUsd: 1_000_000, custody: [SANCTIONED] },
  ];
  console.log(renderTreasury(await assessTreasury(demo)));
}
