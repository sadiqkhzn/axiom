// Source for api/ask.js — the verified-answer endpoint (ask Telegraph anything, get a cited answer + receipt).
//   npx esbuild apisrc/ask.ts --bundle --platform=node --format=esm --packages=external --outfile=api/ask.js
//
//   POST { "task": "Is binance.com safe right now?" }
// Classifies the task to an intent, buys the answer from the specialist (direct-by-id) or the top-ranked miner,
// and returns the answer with the provider, the price paid, and a node-verified receipt + signal hash.

import { runDirect } from '../src/direct.ts';
import { checkAnswer } from '../src/answer_check.ts';

export const config = { maxDuration: 60 };

const PER_IP_PER_DAY = 20;
const hits = new Map<string, { day: string; n: number }>();
function overLimit(ip: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const h = hits.get(ip);
  if (!h || h.day !== day) { hits.set(ip, { day, n: 1 }); return false; }
  if (h.n >= PER_IP_PER_DAY) return true;
  h.n += 1;
  return false;
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST' }); return; }
  const task = String(req.body?.task ?? '').slice(0, 300).trim();
  if (!task) { res.status(400).json({ error: 'give a task' }); return; }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }

  const r = await runDirect(task);
  if (r.error || r.answer == null) {
    res.status(200).json({ error: `the answer did not complete: ${r.error ?? 'no answer returned'}` });
    return;
  }
  const a: any = r.answer;
  const answer = typeof a === 'string' ? a : (a?.summary || a?.answer || JSON.stringify(a));
  // Guard the answer before returning it: unreceipted, markup, empty or off-topic answers are flagged/rejected.
  const check = checkAnswer(r, task);
  res.status(200).json({
    answer,
    specialist: r.specialist ?? 'ranked specialist',
    route: r.route ?? 'ranked',
    intent: r.intent,
    costUsd: r.costUsd ?? 0.01,
    receiptHash: r.receiptHash ?? '',
    signalHash: r.signalHash ?? '',
    verified: r.verified ?? false,
    check,
  });
}
