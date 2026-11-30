// Source for the api/investigate.js serverless endpoint. Bundle with:
//   npx esbuild apisrc/investigate.ts --bundle --platform=node --format=esm --packages=external --outfile=api/investigate.js
//
// Tencent use cases #30 / #31 / #33 on the web — one Hunyuan-powered engine, three enterprise workloads. Each is a
// real paid Telegraph clearance (identity + sanctions + website) with node-verified receipts, then Hunyuan decides
// ON the evidence, clamped so it can never clear a case the evidence blocks.
//   POST { "kind": "complaint", "subject": "Siemens AG", "description": "double charged on invoice 4471", "amountUsd": 1200 }
//   POST { "kind": "claim",     "subject": "...", "description": "..." }
//   POST { "kind": "incident",  "subject": "...", "description": "..." }

import { investigate, renderInvestigation, type CaseKind } from '../src/investigate.ts';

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

const KINDS: CaseKind[] = ['complaint', 'claim', 'incident'];

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'use POST' }); return; }

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0]!.trim() || 'anon';
  if (overLimit(ip)) { res.status(429).json({ error: 'daily limit reached for this IP, try again tomorrow' }); return; }
  if (!process.env.EVM_PRIVATE_KEY) { res.status(500).json({ error: 'server wallet not configured' }); return; }

  try {
    const kind = (KINDS.includes(body.kind) ? body.kind : 'complaint') as CaseKind;
    const subject = String(body.subject ?? body.counterparty ?? '').slice(0, 200).trim();
    if (!subject) { res.status(400).json({ error: 'give a subject (the counterparty / claimant / reported entity)' }); return; }
    const description = String(body.description ?? 'review this case').slice(0, 2000);
    const website = body.website ? String(body.website).slice(0, 200) : null;
    const amountUsd = body.amountUsd != null ? Number(body.amountUsd) : null;
    const result = await investigate({ kind, subject, description, website, amountUsd });
    res.status(200).json({ ...result, text: renderInvestigation(result) });
  } catch (e) {
    res.status(200).json({ error: `the investigation did not complete: ${(e as Error).message}` });
  }
}
