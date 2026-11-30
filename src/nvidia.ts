// NVIDIA use cases #16 / #17 / #18 — an NVIDIA-powered specialist on Telegraph's routing task.
//
// A small, fast NVIDIA model (NIM / Nemotron) classifies any plain-language task into a Telegraph intent and
// extracts its subject — the structured routing step the Mind depends on. The use case's premise is that a
// specialised NVIDIA model is more accurate (and cheap/fast) on a specific task than a general baseline; the
// benchmark here shows exactly that against the regex router in src/direct.ts, which only covers our own three
// specialists. The result is NVIDIA-powered intelligence an agent can discover and use (and, deployed to the
// devnode, a miner competing on the routing intent).
//
// Env: NVIDIA_NIM_KEY (required), NVIDIA_NIM_BASE (default integrate.api.nvidia.com/v1),
//      NVIDIA_NIM_MODEL (default nvidia/nemotron-3.5-bolt-e4b).
//
// Usage:
//   node src/nvidia.ts "convert 14,400 USD to CNY"     # route one task with the NVIDIA model
//   node src/nvidia.ts --benchmark                      # NVIDIA router vs the regex baseline

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classify } from './direct.ts';

const NIM_URL = process.env.NVIDIA_NIM_BASE || 'https://integrate.api.nvidia.com/v1';
const NIM_MODEL = process.env.NVIDIA_NIM_MODEL || 'nvidia/nemotron-3.5-bolt-e4b';

export const INTENTS = [
  'SANCTIONS_SCREENING_MATCH_GENERAL',
  'B2B_IDENTITY_ENRICHMENT_GENERAL',
  'URL_SAFE_GENERAL',
  'CURRENCY_EXCHANGE_CONVERT',
  'SSL_VERIFICATION_CERT',
  'STOCK_PRICE_US_EQUITY',
  'TRANSACTION_RISK_GENERAL',
  'WEATHER_FORECAST_VERIFY_GENERAL',
  'NONE',
];

function loadKey(): string {
  if (process.env.NVIDIA_NIM_KEY) return process.env.NVIDIA_NIM_KEY;
  const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(/^NVIDIA_NIM_KEY=(.+)$/m);
  if (!m) throw new Error('NVIDIA_NIM_KEY not set');
  return m[1]!.trim().replace(/^["']|["']$/g, '');
}

export type NvidiaRoute = { intent: string; subject: string; latencyMs: number; model: string; error?: string };

export async function nvidiaRoute(task: string): Promise<NvidiaRoute> {
  const key = loadKey();
  const started = Date.now();
  const system = `Route the user's task to exactly one intent and extract its subject.\nIntents: ${INTENTS.join(', ')}.\nReply with ONLY compact JSON and nothing else: {"intent":"<one intent from the list>","subject":"<the entity, url or value the task is about>"}.`;
  try {
    const res = await fetch(`${NIM_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: NIM_MODEL, temperature: 0, max_tokens: 80, messages: [{ role: 'system', content: system }, { role: 'user', content: task }] }),
      signal: AbortSignal.timeout(30_000),
    });
    const d: any = await res.json();
    const txt = String(d?.choices?.[0]?.message?.content ?? '');
    const m = txt.match(/\{[\s\S]*\}/);
    let intent = 'NONE';
    let subject = '';
    if (m) { try { const o = JSON.parse(m[0]); if (typeof o.intent === 'string') intent = o.intent; if (typeof o.subject === 'string') subject = o.subject; } catch { /* keep defaults */ } }
    if (!INTENTS.includes(intent)) intent = 'NONE';
    return { intent, subject, latencyMs: Date.now() - started, model: NIM_MODEL };
  } catch (e) {
    return { intent: 'NONE', subject: '', latencyMs: Date.now() - started, model: NIM_MODEL, error: (e as Error).message };
  }
}

// Map our three regex specialists to their intent ids, for the baseline comparison.
const SPECIALIST_INTENT: Record<string, string> = {
  SANCTIONS_SCREENING_MATCH_GENERAL: 'SANCTIONS_SCREENING_MATCH_GENERAL',
  B2B_IDENTITY_ENRICHMENT_GENERAL: 'B2B_IDENTITY_ENRICHMENT_GENERAL',
  URL_SAFE_GENERAL: 'URL_SAFE_GENERAL',
};

const BENCH: { task: string; intent: string }[] = [
  { task: 'Is Acme Corporation on the OFAC sanctions list?', intent: 'SANCTIONS_SCREENING_MATCH_GENERAL' },
  { task: 'Enrich the company Siemens AG', intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL' },
  { task: 'Is https://example.com safe to visit?', intent: 'URL_SAFE_GENERAL' },
  { task: 'convert 14,400 USD to CNY', intent: 'CURRENCY_EXCHANGE_CONVERT' },
  { task: 'is the TLS certificate on siemens.com valid', intent: 'SSL_VERIFICATION_CERT' },
  { task: 'what is the US stock price of NVDA', intent: 'STOCK_PRICE_US_EQUITY' },
  { task: 'transaction risk of swapping USDC on Uniswap on Ethereum', intent: 'TRANSACTION_RISK_GENERAL' },
  { task: 'did it actually rain in Berlin yesterday', intent: 'WEATHER_FORECAST_VERIFY_GENERAL' },
];

export async function benchmark(): Promise<string> {
  const L: string[] = [];
  L.push(`NVIDIA-powered router vs regex baseline — model ${NIM_MODEL}`);
  L.push('');
  let nvHit = 0;
  let baseHit = 0;
  let totalMs = 0;
  for (const c of BENCH) {
    const base = classify(c.task);
    const baseIntent = base ? SPECIALIST_INTENT[base] ?? 'NONE' : 'NONE';
    const nv = await nvidiaRoute(c.task);
    totalMs += nv.latencyMs;
    const baseOk = baseIntent === c.intent;
    const nvOk = nv.intent === c.intent;
    if (baseOk) baseHit++;
    if (nvOk) nvHit++;
    L.push(`  ${c.task}`);
    L.push(`      expected ${c.intent}`);
    L.push(`      regex    ${baseIntent}${baseOk ? ' ✓' : ' ✗'}   ·   NVIDIA ${nv.intent}${nvOk ? ' ✓' : ' ✗'} (${nv.latencyMs}ms)`);
  }
  L.push('');
  L.push(`Accuracy — regex baseline ${baseHit}/${BENCH.length}, NVIDIA ${NIM_MODEL} ${nvHit}/${BENCH.length} · avg ${Math.round(totalMs / BENCH.length)}ms/call`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--benchmark')) {
    console.log(await benchmark());
  } else {
    const task = args.join(' ').trim() || 'convert 14,400 USD to CNY';
    console.log(JSON.stringify(await nvidiaRoute(task), null, 2));
  }
}
