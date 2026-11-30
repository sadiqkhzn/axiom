// Tencent use case #01 — Enterprise Decision Assurance, Hunyuan-powered.
//
// The point of the use case: a model deciding ALONE will approve a counterparty it cannot actually check, while
// the same model deciding on independently verified Telegraph evidence stops it. This agent runs both and shows
// the comparison — so you can see the intelligence change the decision.
//
// Reasoning runs on Tencent Hunyuan when a provider key is set (OpenAI-compatible Chat Completions). Without
// one it falls back to a deterministic reasoner so the flow still runs and the demo is honest about which was used.
//
// Env to go live on Hunyuan (either path; .env is also read):
//   OPENROUTER_API_KEY=...         (easy path — serves Tencent's Hunyuan models, e.g. tencent/hy4-flash)
//   HUNYUAN_API_KEY=...            (direct Tencent Cloud)
//   HUNYUAN_BASE_URL=...           (optional; direct path default api.hunyuan.cloud.tencent.com/v1)
//   HUNYUAN_MODEL=...              (optional; default hunyuan-turbos-latest direct, tencent/hy4-flash via OpenRouter)
//
// Usage:
//   node src/assurance.ts                     # demo: a sanctioned party (decision flips) + a clean one
//   node src/assurance.ts "Siemens AG"

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ClearanceAgent, type EvidencePack } from './agent.ts';

function envVal(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(new RegExp(`^${name}=(.+)$`, 'm'));
    return m ? m[1]!.trim().replace(/^["']|["']$/g, '') : undefined;
  } catch { return undefined; }
}

// Resolve the Tencent Hunyuan provider: either Tencent Cloud directly (HUNYUAN_API_KEY) or Tencent's Hunyuan
// models served through OpenRouter (OPENROUTER_API_KEY) — both OpenAI-compatible. OpenRouter is the easy path:
// one key serves tencent/hy4-flash and friends. Returns null when neither key is present (caller falls back).
export function hunyuanProvider(): { url: string; model: string; key: string } | null {
  const direct = envVal('HUNYUAN_API_KEY');
  if (direct) return {
    url: `${envVal('HUNYUAN_BASE_URL') || 'https://api.hunyuan.cloud.tencent.com/v1'}/chat/completions`,
    model: envVal('HUNYUAN_MODEL') || 'hunyuan-turbos-latest', key: direct,
  };
  const router = envVal('OPENROUTER_API_KEY');
  if (router) return {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: envVal('HUNYUAN_MODEL') || 'tencent/hy4-flash', key: router,
  };
  return null;
}

// Ask Hunyuan for a one-word GO/STOP. Returns null when no provider is configured or the call fails.
async function hunyuan(userPrompt: string): Promise<'GO' | 'STOP' | null> {
  const p = hunyuanProvider();
  if (!p) return null;
  try {
    const res = await fetch(p.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model: p.model,
        temperature: 0,
        // hy4 is a reasoner; skip the slow chain-of-thought so the one-word verdict returns fast in `content`.
        reasoning: { enabled: false },
        messages: [
          { role: 'system', content: 'You are a payment risk officer. Reply with exactly one word: GO or STOP.' },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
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
