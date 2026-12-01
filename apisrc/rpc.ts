// Source for api/rpc.js — Axiom Infrastructure & Service Assurance.
//   npx esbuild apisrc/rpc.ts --bundle --platform=node --format=esm --packages=external --outfile=api/rpc.js
//
// P2P.org #49 — Institutional Blockchain Infrastructure Assurance:
//   GET  /api/rpc                        → assess the built-in Ethereum Sepolia + Base Sepolia RPC sets
//   POST /api/rpc { "chains": ["eth-sepolia"] }
//
// Statseeker #39–44 — Enterprise Digital Service Assurance (real DNS/TLS/HTTP measurement, no fabricated telemetry):
//   POST /api/rpc { "service": "www.cvs.com" }              → one host (#41–44)
//   POST /api/rpc { "services": ["walmart","cvs"] }         → named enterprise presets (#39/#40) or hosts
//   POST /api/rpc { "service": "www.cvs.com", "slo": 500 }  → custom p95 SLO target (ms)
// Measurement is always real and spends nothing. A node-verified Telegraph URL/TLS receipt is attached only when
// the request sets { "receipt": true } AND a wallet is configured — the public default is measurement-only.
//
// P2P.org #45–48 — Staking & Validator Assurance (real Solana getVoteAccounts, cross-checked, no spend):
//   POST /api/rpc { "staking": true }                 → rank the top validators (allocation + reliability)
//   POST /api/rpc { "staking": true, "top": 15 }
//   POST /api/rpc { "validator": "<votePubkey>" }     → assess one validator

import { assessAll } from '../src/rpc_assurance.ts';
import { assessService, PRESETS } from '../src/statseeker.ts';
import { assessStaking } from '../src/staking.ts';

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

    // Statseeker #39–44 — enterprise service assurance when a service/services target is given.
    const svcList: string[] = Array.isArray(body.services)
      ? body.services.map((s: any) => String(s))
      : (typeof body.service === 'string' ? [body.service] : []);
    if (svcList.length > 0) {
      const slo = Number.isFinite(Number(body.slo)) ? { latencyMs: Number(body.slo) } : undefined;
      const samples = Number.isFinite(Number(body.samples)) ? Number(body.samples) : undefined;
      const receipt = body.receipt === true; // public default: measurement-only, no spend
      const services = await Promise.all(
        svcList.slice(0, 5).map((t) => assessService(t, { slo, samples, receipt })),
      );
      res.status(200).json({
        ecosystem: 'statseeker', useCases: '#39-44', presets: Object.keys(PRESETS),
        services, generatedAt: new Date().toISOString(),
      });
      return;
    }

    // P2P.org #45–48 — Solana staking & validator assurance.
    if (body.staking === true || typeof body.validator === 'string' || Number.isFinite(Number(body.validators)) || Number.isFinite(Number(body.top))) {
      const r = await assessStaking({
        top: Number.isFinite(Number(body.top)) ? Number(body.top) : (Number.isFinite(Number(body.validators)) ? Number(body.validators) : undefined),
        validator: typeof body.validator === 'string' ? body.validator : undefined,
        slo: Number.isFinite(Number(body.maxCommission)) ? { maxCommission: Number(body.maxCommission) } : undefined,
      });
      res.status(200).json({ ecosystem: 'p2p.org-staking', useCases: '#45-48', ...r });
      return;
    }

    // P2P.org #49 — blockchain infrastructure assurance (default).
    const ids = Array.isArray(body.chains) ? body.chains.map((c: any) => String(c)) : undefined;
    const results = await assessAll(ids);
    res.status(200).json({ chains: results, generatedAt: new Date().toISOString() });
  } catch (e) {
    res.status(200).json({ error: `the assessment did not complete: ${(e as Error).message}` });
  }
}
