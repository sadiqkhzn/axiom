// Source for api/rpc.js — P2P.org #49 Institutional Blockchain Infrastructure Assurance.
//   npx esbuild apisrc/rpc.ts --bundle --platform=node --format=esm --packages=external --outfile=api/rpc.js
//
//   GET  /api/rpc                 → assess the built-in Ethereum Sepolia + Base Sepolia RPC sets
//   POST /api/rpc { "chains": ["eth-sepolia"] }
// Pure public-RPC reads: no wallet, no Telegraph spend. Returns per-RPC OK/DEGRADED/INCONSISTENT/FAIL + consensus.

import { assessAll } from '../src/rpc_assurance.ts';

export const config = { maxDuration: 30 };

const PER_IP_PER_DAY = 60;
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
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  try {
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const ids = Array.isArray(body.chains) ? body.chains.map((c: any) => String(c)) : undefined;
    const results = await assessAll(ids);
    res.status(200).json({ chains: results, generatedAt: new Date().toISOString() });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${(e as Error).message}` });
  }
}
