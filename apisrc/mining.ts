// Source for api/mining.js — Mission 12 Mining & Power.
//   npx esbuild apisrc/mining.ts --bundle --platform=node --format=esm --packages=external --outfile=api/mining.js
//   POST { "operation":"BTC farm", "asset":"BTC", "dailyOutput":0.05, "dailyCostUsd":2200, "counterparty":"..." }

import { assessMining, renderMining } from '../src/mining.ts';

export const config = { maxDuration: 60 };
const hits = new Map<string, { day: string; n: number }>();
function overLimit(ip: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const h = hits.get(ip);
  if (!h || h.day !== day) { hits.set(ip, { day, n: 1 }); return false; }
  if (h.n >= 10) return true; h.n += 1; return false;
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST' }); return; }
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }
  try {
    const operation = String(body.operation ?? '').slice(0, 200).trim();
    const asset = String(body.asset ?? '').slice(0, 20).trim();
    const dailyOutput = Number(body.dailyOutput);
    if (!operation || !asset || !Number.isFinite(dailyOutput)) { res.status(400).json({ error: 'give an operation, asset and dailyOutput' }); return; }
    const result = await assessMining({
      operation, asset, dailyOutput,
      dailyCostUsd: body.dailyCostUsd != null ? Number(body.dailyCostUsd) : undefined,
      counterparty: body.counterparty ? String(body.counterparty).slice(0, 200) : null,
      website: body.website ? String(body.website).slice(0, 200) : null,
    });
    res.status(200).json({ ...result, text: renderMining(result) });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${(e as Error).message}` });
  }
}
