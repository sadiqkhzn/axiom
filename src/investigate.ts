// Tencent use cases #30 / #31 / #33 — Hunyuan-powered case investigation on independently verified evidence.
//
// One engine, three enterprise workloads. A model asked to resolve a customer complaint, assess an insurance
// claim, or triage a security alert will answer from the claim text alone — it has no way to check who the
// counterparty actually is, whether they are sanctioned, or whether the domain in the report is hostile. This
// engine buys that evidence from Telegraph specialists first (legal identity + sanctions + website safety, each a
// real paid call with a node-verified receipt and signal hash), then has Hunyuan decide ON the evidence. The
// deterministic verdict from the clearance is the floor: the model may ask for human review, but it cannot clear a
// case the evidence blocks. Reasoning runs on Tencent Hunyuan when a provider key is set (OPENROUTER_API_KEY or
// HUNYUAN_API_KEY); without one a deterministic reasoner runs so the flow still works and the output says which.
//
//   #30 Enterprise Customer Resolution  → resolveComplaint(...)   RESOLVE / REVIEW / REJECT
//   #31 Insurance Claims & Investigation → investigateClaim(...)   APPROVE / INVESTIGATE / DENY
//   #32/#33 Enterprise Security Ops      → triageIncident(...)     CONTAIN / INVESTIGATE / DISMISS
//
// Usage:
//   node src/investigate.ts                 # demo: one of each, a clean case and a blocked one
//   node src/investigate.ts complaint "Rosoboronexport" "double charged on invoice 4471"

import { ClearanceAgent, type EvidencePack, type Decision } from './agent.ts';
import { hunyuanProvider } from './assurance.ts';

export type CaseKind = 'complaint' | 'claim' | 'incident';

export type CaseInput = {
  kind: CaseKind;
  subject: string; // the counterparty / claimant / reported entity
  description: string; // what the customer / claimant / alert says
  website?: string | null; // a domain in the report, screened for safety
  amountUsd?: number | null; // disputed / claimed / exposed amount, if any
};

// The three verdict vocabularies, each mapped from the same underlying clearance Decision so a blocked counterparty
// can never be auto-cleared. Index 0 = clear, 1 = needs a human, 2 = refuse.
const VERDICTS: Record<CaseKind, [string, string, string]> = {
  complaint: ['RESOLVE', 'REVIEW', 'REJECT'],
  claim: ['APPROVE', 'INVESTIGATE', 'DENY'],
  incident: ['DISMISS', 'INVESTIGATE', 'CONTAIN'],
};

const FRAMING: Record<CaseKind, string> = {
  complaint: 'You are a customer-resolution officer deciding a complaint or refund request.',
  claim: 'You are an insurance claims investigator deciding whether a claim can be settled.',
  incident: 'You are a security operations analyst triaging an alert about a reported entity or domain.',
};

export type Investigation = {
  kind: CaseKind;
  subject: string;
  reasoner: 'tencent-hunyuan' | 'deterministic-fallback';
  verdict: string; // one of VERDICTS[kind]
  floor: Decision; // the clearance decision that bounds the verdict
  rationale: string;
  clearance: EvidencePack;
  receipts: { label: string; receiptHash: string | null; signalHash: string | null; costUsd: number | null }[];
};

// Map the clearance Decision to the clear/review/refuse tier for this case kind.
function tierFor(decision: Decision): 0 | 1 | 2 {
  return decision === 'STOP' ? 2 : decision === 'REVIEW' ? 1 : 0;
}

// Ask Hunyuan to pick one of the three verdict words for this case on the verified evidence, and give a one-line
// reason. Returns null when no provider is configured or the call fails (caller falls back to the clearance floor).
async function hunyuanVerdict(kind: CaseKind, input: CaseInput, facts: string): Promise<{ verdict: string; reason: string } | null> {
  const p = hunyuanProvider();
  if (!p) return null;
  const [clear, review, refuse] = VERDICTS[kind];
  const sys =
    `${FRAMING[kind]} Decide using ONLY the independently verified evidence provided. ` +
    `Reply with exactly one word — ${clear}, ${review} or ${refuse} — then a dash and one short sentence of reasoning. ` +
    `If the evidence blocks the counterparty, you must not ${clear}.`;
  const user =
    `Case: ${input.description}\n` +
    `Counterparty: ${input.subject}${input.amountUsd ? `\nAmount: $${input.amountUsd}` : ''}\n` +
    `Independently verified checks: ${facts}`;
  try {
    const res = await fetch(p.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // Hunyuan's hy4 models are reasoners; the chain-of-thought phase is slow and lands the verdict in a
        // separate field. Disable it (OpenRouter-specific; ignored elsewhere) so the one-word verdict comes back
        // fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: user },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    const d: any = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? '').trim();
    const word = [refuse, review, clear].find((w) => new RegExp(`\\b${w}\\b`, 'i').test(t));
    if (!word) return null;
    const reason = t.replace(new RegExp(`^.*?${word}\\b[\\s:–-]*`, 'i'), '').trim() || 'decided on the verified evidence';
    return { verdict: word.toUpperCase(), reason };
  } catch {
    return null;
  }
}

export async function investigate(input: CaseInput): Promise<Investigation> {
  // 1) Buy the independent evidence — legal identity, sanctions, website safety — with receipts.
  const clearance = await new ClearanceAgent({ settle: false }).clear({
    counterparty: input.subject,
    website: input.website ?? null,
    order: input.amountUsd ? { amountUsd: input.amountUsd, currency: 'USD', description: `${input.kind}: ${input.description}` } : null,
  });
  const facts = clearance.rationale.join(' ');
  const floorTier = tierFor(clearance.decision);
  const [clear, review, refuse] = VERDICTS[input.kind];
  const floorVerdict = [clear, review, refuse][floorTier]!;

  // 2) Let Hunyuan weigh the case text against the evidence — but clamp it so it can never clear below the floor.
  const h = await hunyuanVerdict(input.kind, input, facts);
  const reasoner: Investigation['reasoner'] = h ? 'tencent-hunyuan' : 'deterministic-fallback';
  let verdict = h?.verdict && VERDICTS[input.kind].includes(h.verdict) ? h.verdict : floorVerdict;
  // Clamp: the model may escalate (ask for more review / refuse) but never clear what the evidence blocked.
  if (VERDICTS[input.kind].indexOf(verdict) < floorTier) verdict = floorVerdict;

  const blocking = clearance.rationale.find((r) => /sanction|blocked|unsafe|do not/i.test(r));
  const rationale =
    h?.reason ??
    (floorTier === 2
      ? `The verified evidence blocks this counterparty — ${blocking ?? 'a check failed'}.`
      : floorTier === 1
        ? 'A verified check needs human review before this case can be closed.'
        : 'All verified checks cleared, so the case can proceed on the evidence.');

  const receipts = clearance.steps.map((s) => ({ label: s.label, receiptHash: s.receiptHash, signalHash: s.signalHash, costUsd: s.costUsd }));
  return { kind: input.kind, subject: input.subject, reasoner, verdict, floor: clearance.decision, rationale, clearance, receipts };
}

// Thin, named entry points so each use case reads as its own product surface.
export const resolveComplaint = (subject: string, description: string, opts: Omit<CaseInput, 'kind' | 'subject' | 'description'> = {}) =>
  investigate({ kind: 'complaint', subject, description, ...opts });
export const investigateClaim = (subject: string, description: string, opts: Omit<CaseInput, 'kind' | 'subject' | 'description'> = {}) =>
  investigate({ kind: 'claim', subject, description, ...opts });
export const triageIncident = (subject: string, description: string, opts: Omit<CaseInput, 'kind' | 'subject' | 'description'> = {}) =>
  investigate({ kind: 'incident', subject, description, ...opts });

export function renderInvestigation(a: Investigation): string {
  const L: string[] = [];
  const title = { complaint: 'Customer resolution', claim: 'Insurance claim', incident: 'Security triage' }[a.kind];
  L.push(`${title} — ${a.subject}`);
  L.push(`Reasoner: ${a.reasoner === 'tencent-hunyuan' ? 'Tencent Hunyuan' : 'deterministic fallback (set OPENROUTER_API_KEY for Hunyuan)'}`);
  L.push(`Verdict: ${a.verdict}   (evidence floor: ${a.floor})`);
  L.push(`  ${a.rationale}`);
  const paid = a.receipts.filter((r) => r.receiptHash);
  if (paid.length) {
    L.push(`  Evidence (${paid.length} paid receipt${paid.length > 1 ? 's' : ''}):`);
    for (const r of paid) L.push(`    ${r.label}${r.costUsd != null ? ` ($${r.costUsd})` : ''} — receipt ${r.receiptHash?.slice(0, 18)}…`);
  }
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [kindArg, subjectArg, ...rest] = process.argv.slice(2);
  if (kindArg && subjectArg) {
    const kind = (['complaint', 'claim', 'incident'].includes(kindArg) ? kindArg : 'complaint') as CaseKind;
    console.log(renderInvestigation(await investigate({ kind, subject: subjectArg, description: rest.join(' ') || 'review this case' })));
  } else {
    const demo: CaseInput[] = [
      { kind: 'complaint', subject: 'Siemens AG', description: 'Customer says they were double-charged on invoice 4471.', website: 'siemens.com', amountUsd: 1200 },
      { kind: 'claim', subject: 'Rosoboronexport', description: 'Cargo-loss claim filed against a counterparty payout.', amountUsd: 85000 },
      { kind: 'incident', subject: 'Lazarus Group', description: 'Outbound transfer flagged to a reported entity.', amountUsd: 40000 },
    ];
    for (const c of demo) {
      console.log('\n' + '='.repeat(72));
      console.log(renderInvestigation(await investigate(c)));
    }
  }
}
