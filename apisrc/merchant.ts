// Source for api/merchant.js — ByteDance #35 International Merchant & Product Intelligence.
//   npx esbuild apisrc/merchant.ts --bundle --platform=node --format=esm --packages=external --outfile=api/merchant.js
//
//   POST { "merchant": "Anker Innovations", "product": "power bank", "markets": ["US","DE","JP"] }
// Clears the merchant (receipts, HARD gate) then — only if not blocked — generates a market-ready listing via
// ByteDance ModelArk with per-market access rules + a Seedream image prompt → LIST / REVIEW / BLOCK.

import { listProduct, renderMerchant } from '../src/merchant.ts';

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
    const merchant = String(body.merchant ?? '').slice(0, 200).trim();
    const product = String(body.product ?? '').slice(0, 200).trim();
    if (!merchant || !product) { res.status(400).json({ error: 'give a merchant and a product' }); return; }
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const markets = Array.isArray(body.markets) ? body.markets.slice(0, 8).map((m: any) => String(m).slice(0, 4)) : undefined;
    const result = await listProduct({ merchant, product, website, markets });
    res.status(200).json({ ...result, text: renderMerchant(result) });
  } catch (e) {
    res.status(200).json({ error: `the listing did not complete: ${(e as Error).message}` });
  }
}
