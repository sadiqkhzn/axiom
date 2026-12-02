// Source for the api/agent.js serverless endpoint. Bundle with:
//   npx esbuild apisrc/agent.ts --bundle --platform=node --format=esm --packages=external --outfile=api/agent.js
// (same shape as api/ask.js: our src is inlined, the npm deps — viem, @x402 — resolve from node_modules at runtime.)
//
// One endpoint, two live agents, each a real paid Telegraph run with node-verified receipts:
//   POST { "mode": "clear", "counterparty": "Rosoboronexport", "website": "siemens.com", "orderUsd": 250000 }
//   POST { "mode": "verify", "submission": { "task": "...", "requiredChecks": ["sanctions"],
//           "claims": [ { "kind": "sanctions", "subject": "Rosoboronexport", "expect": "clear" } ] } }

import { ClearanceAgent, renderReport } from '../src/agent.ts';
import { verify, renderVerification, type Submission } from '../src/verify.ts';

export const config = { maxDuration: 60 };

// Best-effort per-IP daily cap on top of the agent's own hard $2/day testnet spend ceiling (SpendLimiter),
// so a public endpoint can neither drain the wallet nor be trivially spammed. In-memory: resets on cold start,
// which is fine as a courtesy limit because the spend ceiling is the real guarantee.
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

  const mode = String(body.mode ?? 'clear');
  try {
    if (mode === 'verify') {
      const submission = body.submission as Submission | undefined;
      if (!submission || !Array.isArray(submission.claims) || submission.claims.length === 0) {
        res.status(400).json({ error: 'give a submission with at least one claim' });
        return;
      }
      const report = await verify(submission);
      res.status(200).json({ ...report, text: renderVerification(report) });
      return;
    }

    // default mode: counterparty clearance
    const counterparty = String(body.counterparty ?? '').slice(0, 200).trim();
    if (!counterparty) { res.status(400).json({ error: 'give a counterparty' }); return; }
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const wallet = body.wallet ? String(body.wallet).slice(0, 120).trim() : null;
    const order = body.orderUsd ? { amountUsd: Number(body.orderUsd), currency: 'USD' } : null;
    // Settlement off on the web path: it reads/decides and returns receipts; it does not move money per click.
    const agent = new ClearanceAgent({ settle: false });
    const pack = await agent.clear({ counterparty, website, wallet, order });
    res.status(200).json({ ...pack, text: renderReport(pack) });
  } catch (e) {
    res.status(200).json({ error: `the agent did not complete: ${(e as Error).message}` });
  }
}
