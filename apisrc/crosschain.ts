// Source for api/crosschain.js — Ethereum #54 Cross-Chain Commercial Settlement Intelligence.
//   npx esbuild apisrc/crosschain.ts --bundle --platform=node --format=esm --packages=external --outfile=api/crosschain.js
//
//   POST { "payee": "Siemens AG", "amountUsd": 250000, "website": "siemens.com", "delivered": true }
// Clears the payee (receipts) + checks delivery, ranks the settlement rails Axiom runs → SETTLE / HOLD / REVIEW.

import { planSettlement, renderSettlement } from '../src/crosschain.ts';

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

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST' }); return; }
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }
  try {
    const payee = String(body.payee ?? body.counterparty ?? '').slice(0, 200).trim();
    if (!payee) { res.status(400).json({ error: 'give a payee' }); return; }
    const amountUsd = Number(body.amountUsd) || 100000;
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const delivered = body.delivered === undefined ? true : Boolean(body.delivered);
    const allowRails = Array.isArray(body.allowRails) ? body.allowRails.map((r: any) => String(r)) : undefined;
    const plan = await planSettlement({ payee, amountUsd, website, delivered, allowRails });
    res.status(200).json({ ...plan, text: renderSettlement(plan) });
  } catch (e) {
    res.status(200).json({ error: `the settlement plan did not complete: ${(e as Error).message}` });
  }
}
