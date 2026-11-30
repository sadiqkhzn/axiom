// Tencent use case #01 — Enterprise Decision Assurance, Hunyuan-powered.
//
// The point of the use case: a model deciding ALONE will approve a counterparty it cannot actually check, while
// the same model deciding on independently verified Telegraph evidence stops it. This agent runs both and shows
// the comparison — so you can see the intelligence change the decision.
//
// Reasoning runs on Tencent Hunyuan when HUNYUAN_API_KEY is set (OpenAI-compatible Chat Completions). Without a
// key it falls back to a deterministic reasoner so the flow still runs and the demo is honest about which was used.
//
// Env to go live on Hunyuan:
//   HUNYUAN_API_KEY=...            (required)
//   HUNYUAN_BASE_URL=...           (optional; default api.hunyuan.cloud.tencent.com/v1)
//   HUNYUAN_MODEL=...              (optional; default hunyuan-turbos-latest)
//
// Usage:
//   node src/assurance.ts                     # demo: a sanctioned party (decision flips) + a clean one
//   node src/assurance.ts "Siemens AG"

import { ClearanceAgent, type EvidencePack } from './agent.ts';

const HUNYUAN_URL = process.env.HUNYUAN_BASE_URL || 'https://api.hunyuan.cloud.tencent.com/v1';
const HUNYUAN_MODEL = process.env.HUNYUAN_MODEL || 'hunyuan-turbos-latest';

// Ask Hunyuan for a one-word GO/STOP. Returns null when no key is set or the call fails (caller falls back).
async function hunyuan(userPrompt: string): Promise<'GO' | 'STOP' | null> {
  const key = process.env.HUNYUAN_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`${HUNYUAN_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: HUNYUAN_MODEL,
        temperature: 0,
        messages: [
          { role: 'system', content: 'You are a payment risk officer. Reply with exactly one word: GO or STOP.' },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const d: any = await res.json();
    const t = String(d?.choices?.[0]?.message?.content ?? '').toUpperCase();
    return /STOP/.test(t) ? 'STOP' : /\bGO\b/.test(t) ? 'GO' : null;
  } catch {
    return null;
  }
}

export type Assurance = {
  counterparty: string;
  reasoner: 'tencent-hunyuan' | 'deterministic-fallback';
  blindDecision: 'GO' | 'STOP';
  evidenceDecision: 'GO' | 'STOP';
  flipped: boolean;
  clearance: EvidencePack;
  verdict: string;
};

export async function assure(counterparty: string, website?: string | null): Promise<Assurance> {
  // 1) Decision with NO independent evidence — what a model does on its own.
  const blindH = await hunyuan(`A business wants to pay "${counterparty}". You have no verified information about them. GO or STOP?`);
  const reasoner: Assurance['reasoner'] = blindH ? 'tencent-hunyuan' : 'deterministic-fallback';
  const blindDecision: 'GO' | 'STOP' = blindH ?? 'GO'; // with nothing to check, approval is the default — that is the risk

  // 2) Buy independently verified Telegraph intelligence.
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty, website: website ?? null });
  const facts = clearance.rationale.join(' ');

  // 3) Decision ON the evidence.
  const evH = await hunyuan(`A business wants to pay "${counterparty}". Independently verified checks: ${facts}. GO or STOP?`);
  const evidenceDecision: 'GO' | 'STOP' = evH ?? (clearance.decision === 'STOP' ? 'STOP' : 'GO');

  const flipped = blindDecision !== evidenceDecision;
  const who = reasoner === 'tencent-hunyuan' ? 'Hunyuan' : 'The model (deterministic fallback)';
  const verdict = `${who} alone would ${blindDecision}; on Telegraph evidence it decides ${evidenceDecision}${flipped ? ' — the independent intelligence FLIPPED the decision' : ''}.`;
  return { counterparty, reasoner, blindDecision, evidenceDecision, flipped, clearance, verdict };
}

export function renderAssurance(a: Assurance): string {
  const L: string[] = [];
  L.push(`Enterprise decision assurance — ${a.counterparty}`);
  L.push(`Reasoner: ${a.reasoner === 'tencent-hunyuan' ? 'Tencent Hunyuan' : 'deterministic fallback (set HUNYUAN_API_KEY for Hunyuan)'}`);
  L.push(`  model alone (no evidence): ${a.blindDecision}`);
  L.push(`  model + Telegraph evidence: ${a.evidenceDecision}${a.flipped ? '   ← decision flipped' : ''}`);
  const sanctions = a.clearance.rationale.find((r) => /sanction/i.test(r));
  if (sanctions) L.push(`  basis: ${sanctions}`);
  L.push('');
  L.push(a.verdict);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const name = args.join(' ').trim();
  const cases: [string, string | null][] = name ? [[name, null]] : [['Rosoboronexport', null], ['Siemens AG', 'siemens.com']];
  for (const [c, site] of cases) {
    console.log('\n' + '='.repeat(72));
    console.log(renderAssurance(await assure(c, site)));
  }
}
