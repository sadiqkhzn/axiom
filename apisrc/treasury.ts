// Source for api/treasury.js — Ethereum #51 Institutional Stablecoin Treasury Intelligence.
//   npx esbuild apisrc/treasury.ts --bundle --platform=node --format=esm --packages=external --outfile=api/treasury.js
//
//   POST { "positions": [ { "stablecoin": "USDC", "amountUsd": 2500000, "custody": ["0x..."] }, ... ] }
// Screens each position's issuer via verified Telegraph clearance (receipts) + every custody address against the
// OFAC SDN list → HOLD / REVIEW / EXIT with at-risk exposure. Empty body runs a demo portfolio.

import { assessTreasury, renderTreasury, type Position } from '../src/treasury.ts';

export const config = { maxDuration: 60 };

const PER_IP_PER_DAY = 10;
const hits = new Map<string, { day: string; n: number }>();
function overLimit(ip: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const h = hits.get(ip);
  if (!h || h.day !== day) { hits.set(ip, { day, n: 1 }); return false; }
  if (h.n >= PER_IP_PER_DAY) return true;
  h.n += 1;
  return false;
}

const DEMO: Position[] = [
  { stablecoin: 'USDC', amountUsd: 2_500_000, custody: ['0x28C6c06298d514Db089934071355E5743bf21d60'] },
  { stablecoin: 'PYUSD', amountUsd: 750_000 },
  { stablecoin: 'USDT', amountUsd: 1_000_000, custody: ['0x098B716B8Aaf21512996dC57EB0615e2383E2f96'] },
];

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST' }); return; }
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }
  try {
    const positions: Position[] = Array.isArray(body.positions) && body.positions.length
      ? body.positions.slice(0, 12).map((p: any) => ({
          stablecoin: String(p.stablecoin ?? '').slice(0, 20),
          amountUsd: Number(p.amountUsd) || 0,
          custody: Array.isArray(p.custody) ? p.custody.slice(0, 10).map((a: any) => String(a).slice(0, 80)) : null,
          issuer: p.issuer ? String(p.issuer).slice(0, 120) : null,
        }))
      : DEMO;
    const report = await assessTreasury(positions);
    res.status(200).json({ ...report, text: renderTreasury(report) });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${(e as Error).message}` });
  }
}
