// Source for api/agri.js — Mission 06 Resources & Agriculture.
//   npx esbuild apisrc/agri.ts --bundle --platform=node --format=esm --packages=external --outfile=api/agri.js
//   POST { "operation":"spray the orchard", "location":"Calgary", "frostThresholdC":0, "supplier":"..." }

import { assessOperation, renderAgri } from '../src/agri.ts';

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
    const location = String(body.location ?? '').slice(0, 120).trim();
    if (!operation || !location) { res.status(400).json({ error: 'give an operation and a location' }); return; }
    const result = await assessOperation({
      operation, location,
      frostThresholdC: body.frostThresholdC != null ? Number(body.frostThresholdC) : 0,
      supplier: body.supplier ? String(body.supplier).slice(0, 200) : null,
      website: body.website ? String(body.website).slice(0, 200) : null,
    });
    res.status(200).json({ ...result, text: renderAgri(result) });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${(e as Error).message}` });
  }
}
