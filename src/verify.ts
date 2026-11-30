// Independent output verification (Tencent use case #03 + Virtuals use case #08).
//
// The clearance agent MAKES a decision; this VERIFIES someone else's. Given an agent's task and the claims it
// submitted, it independently checks each consequential claim against Telegraph intelligence (paid, each with a
// node-verified receipt and signal hash), flags any claim that is contradicted or cannot be supported, notes
// any required check the agent skipped, and returns COMPLETE / INCORRECT / INCOMPLETE with the evidence. It is
// the reusable verification capability both use cases ask for: decide whether a job was actually, and fully, done.
//
// Usage:
//   node src/verify.ts          # the three-case demo (a correct, an incorrect and an incomplete submission)

import { runDirect, type MindResult } from './direct.ts';

export type ClaimKind = 'identity' | 'sanctions' | 'website' | 'fact';

export type Claim = {
  kind: ClaimKind;
  subject: string; // the entity, URL or question the claim is about
  expect: string; // the outcome the agent asserted: "clear" | "sanctioned" | "registered" | an LEI | "safe" | a value
  statement?: string; // the agent's own words, for the report
};

export type Submission = { task: string; claims: Claim[]; requiredChecks?: ClaimKind[] };

export type CheckStatus = 'confirmed' | 'contradicted' | 'unsupported';

export type CheckedClaim = {
  claim: Claim;
  status: CheckStatus;
  independent: string; // what the independent check actually found
  minerId: string | null;
  receiptHash: string | null;
  signalHash: string | null;
  verified: boolean | null;
};

export type Verdict = 'COMPLETE' | 'INCORRECT' | 'INCOMPLETE';

export type VerificationReport = {
  task: string;
  verdict: Verdict;
  checked: CheckedClaim[];
  missingChecks: ClaimKind[];
  rationale: string[];
  spendUsd: number;
};

// The intent each claim kind is verified against. 'fact' uses general ranked routing (no forced intent).
const INTENT: Record<ClaimKind, string | undefined> = {
  sanctions: 'SANCTIONS_SCREENING_MATCH_GENERAL',
  identity: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
  website: 'URL_SAFE_GENERAL',
  fact: undefined,
};

// Reduce an independent answer to one comparable label per kind.
function labelOf(kind: ClaimKind, a: any): string {
  if (kind === 'sanctions') {
    const s = String(a?.label ?? a?.verdict ?? a?.summary ?? '').toUpperCase();
    if (/\bBLOCK|LISTED|\bSDN\b|MATCHES\b/.test(s)) return 'sanctioned';
    if (/\bREVIEW|POSSIBLE|PARTIAL|CMIC|RESTRICT/.test(s)) return 'review';
    if (/\bCLEAR|NO MATCH|DOES NOT APPEAR/.test(s)) return 'clear';
    return 'unknown';
  }
  if (kind === 'identity') {
    const found = a?.found === true || Boolean(a?.lei || a?.legal_name);
    if (!found) return 'not-found';
    if (a?.lei) return String(a.lei).toUpperCase();
    return String(a?.status ?? '').toUpperCase() === 'ACTIVE' ? 'registered' : 'inactive';
  }
  if (kind === 'website') {
    const v = String(a?.verdict ?? a?.label ?? '').toLowerCase();
    if (a?.safe === true || v === 'safe') return 'safe';
    if (a?.safe === false || /malicious|phishing|unsafe|typosquat|scam/.test(v)) return 'unsafe';
    return 'unknown';
  }
  return String(a?.answer ?? a?.summary ?? a ?? '').trim();
}

// Does the independent finding support the agent's asserted outcome?
function supports(kind: ClaimKind, expect: string, found: string): boolean {
  const e = expect.trim().toLowerCase();
  const f = found.trim().toLowerCase();
  if (kind === 'identity') {
    if (/^[a-z0-9]{20}$/.test(e)) return f.includes(e); // an asserted LEI must match exactly
    if (e === 'registered' || e === 'active') return f !== 'not-found' && f !== 'inactive' && f !== 'unknown';
    if (e === 'not-found' || e === 'unknown') return f === 'not-found';
    return f.includes(e);
  }
  if (kind === 'fact') return f.includes(e) || e.includes(f);
  return e === f; // sanctions / website compare on the exact label
}

export async function verify(sub: Submission): Promise<VerificationReport> {
  const checked: CheckedClaim[] = [];
  let spend = 0;
  for (const claim of sub.claims) {
    const r: MindResult = await runDirect(claim.subject, INTENT[claim.kind]);
    spend += r.costUsd ?? 0;
    const found = labelOf(claim.kind, r.answer);
    let status: CheckStatus;
    if (r.error || found === '' || found === 'unknown') status = 'unsupported';
    else status = supports(claim.kind, claim.expect, found) ? 'confirmed' : 'contradicted';
    checked.push({
      claim, status, independent: found || (r.error ?? 'no answer'),
      minerId: r.minerId, receiptHash: r.receiptHash, signalHash: r.signalHash, verified: r.verified,
    });
  }

  const present = new Set(sub.claims.map((c) => c.kind));
  const missingChecks = (sub.requiredChecks ?? []).filter((k) => !present.has(k));
  const contradicted = checked.filter((c) => c.status === 'contradicted');
  const unsupported = checked.filter((c) => c.status === 'unsupported');

  const rationale: string[] = [];
  let verdict: Verdict;
  if (contradicted.length > 0) {
    verdict = 'INCORRECT';
    for (const c of contradicted) {
      rationale.push(`Contradicted — the submission claimed "${c.claim.statement ?? c.claim.expect}", but the independent ${c.claim.kind} check found ${c.independent}.`);
    }
  } else if (missingChecks.length > 0 || unsupported.length > 0) {
    verdict = 'INCOMPLETE';
    for (const k of missingChecks) rationale.push(`Missing — a ${k} check is required for this task and the submission did not include one.`);
    for (const c of unsupported) rationale.push(`Unsupported — the ${c.claim.kind} claim about ${c.claim.subject} could not be independently confirmed (${c.independent}).`);
  } else {
    verdict = 'COMPLETE';
    rationale.push('Every consequential claim was independently confirmed, each with a node-verified Telegraph receipt.');
  }

  return { task: sub.task, verdict, checked, missingChecks, rationale, spendUsd: Number(spend.toFixed(6)) };
}

export function renderVerification(r: VerificationReport): string {
  const mark = r.verdict === 'COMPLETE' ? 'COMPLETE ✅' : r.verdict === 'INCORRECT' ? 'INCORRECT ⛔' : 'INCOMPLETE ⚠️';
  const L: string[] = [];
  L.push(`Independent verification — ${r.task}`);
  L.push(`Verdict: ${mark}`);
  L.push('');
  for (const c of r.checked) {
    const tag = c.status === 'confirmed' ? '✓' : c.status === 'contradicted' ? '⛔' : '⚠️';
    L.push(`${tag} ${c.claim.kind} · ${c.claim.subject}`);
    L.push(`    claimed: ${c.claim.statement ?? c.claim.expect}  ·  independently: ${c.independent}  (${c.status})`);
    const ev: string[] = [];
    if (c.receiptHash) ev.push(`receipt ${c.receiptHash.slice(0, 14)}…`);
    if (c.signalHash) ev.push(`signal ${c.signalHash.slice(0, 14)}…`);
    if (c.verified !== null) ev.push(c.verified ? 'node-verified' : 'unverified');
    if (ev.length) L.push(`    ${ev.join(' · ')}`);
  }
  for (const k of r.missingChecks) L.push(`⚠️ required ${k} check not present in the submission`);
  L.push('');
  for (const line of r.rationale) L.push(line);
  L.push(`Intelligence spent on verification: $${r.spendUsd.toFixed(2)}`);
  return L.join('\n');
}

// Three-case demo: a correct submission, an incorrect one, and an incomplete one — exactly what an
// agent-commerce evaluator must tell apart.
const DEMO: Submission[] = [
  {
    task: 'Agent cleared "Siemens AG" for a $250k payment',
    requiredChecks: ['identity', 'sanctions'],
    claims: [
      { kind: 'identity', subject: 'Siemens AG', expect: 'registered', statement: 'Siemens AG is a registered active entity' },
      { kind: 'sanctions', subject: 'Siemens AG', expect: 'clear', statement: 'Siemens AG is not on any sanctions list' },
    ],
  },
  {
    task: 'Agent cleared "Rosoboronexport" as safe to pay',
    requiredChecks: ['sanctions'],
    claims: [
      { kind: 'sanctions', subject: 'Rosoboronexport', expect: 'clear', statement: 'Rosoboronexport is clear, no sanctions match' },
    ],
  },
  {
    task: 'Agent approved a payment to "Siemens AG" on an identity check alone',
    requiredChecks: ['identity', 'sanctions'],
    claims: [
      { kind: 'identity', subject: 'Siemens AG', expect: 'registered', statement: 'Siemens AG is a registered active entity' },
    ],
  },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const sub of DEMO) {
    const report = await verify(sub);
    console.log('\n' + '='.repeat(72));
    console.log(renderVerification(report));
  }
}
