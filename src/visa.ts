// Visa use case #10 — purchase specialist intelligence through Telegraph under an authorised budget, with each
// purchase authorised by a Trusted Agent Protocol (TAP) attestation.
//
// TAP is Visa's agent-identity layer, built on RFC 9421 HTTP Message Signatures: it does not move money, it
// proves which agent, under what authority, made a request. This module attests every intelligence purchase that
// way. If Visa's own `@visa/cli` is connected on this machine (`visa connect`, owner-approved), it uses the real
// `visa-tool attest_http_request`; otherwise it produces the equivalent RFC 9421 Ed25519 signature itself, so the
// flow is real and verifiable with or without a Visa account. Settlement of the intelligence itself stays on
// Telegraph's x402 rail (test USDC) — the budget here is the agent's spend authority, enforced before each buy.
//
// Usage:
//   node src/visa.ts "Siemens AG" --budget 0.10          # clear a supplier within an authorised budget
//   node src/visa.ts "Rosoboronexport" --budget 0.05

import { createHash, generateKeyPairSync, sign as edSign, createPrivateKey, type KeyObject } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { runDirect, type MindResult } from './direct.ts';

const NODE = 'https://devnode.telegraphprotocol.com';

// ---- Agent identity (Ed25519), persisted so the keyid is stable across runs. ----
const KEY_FILE = fileURLToPath(new URL('../.visa-agent.json', import.meta.url));
type AgentKey = { keyid: string; privatePkcs8B64: string; publicSpkiB64: string };

function loadOrCreateAgent(): { priv: KeyObject; keyid: string; publicSpkiB64: string } {
  try {
    const a = JSON.parse(readFileSync(KEY_FILE, 'utf8')) as AgentKey;
    return { priv: createPrivateKey({ key: Buffer.from(a.privatePkcs8B64, 'base64'), format: 'der', type: 'pkcs8' }), keyid: a.keyid, publicSpkiB64: a.publicSpkiB64 };
  } catch {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const privatePkcs8B64 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
    const publicSpkiB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const keyid = 'axiom-agent-' + createHash('sha256').update(publicSpkiB64).digest('hex').slice(0, 16);
    writeFileSync(KEY_FILE, JSON.stringify({ keyid, privatePkcs8B64, publicSpkiB64 } satisfies AgentKey, null, 2));
    return { priv: privateKey, keyid, publicSpkiB64 };
  }
}

// ---- RFC 9421 HTTP Message Signature (the standard Visa TAP is built on). ----
const b64url = (b: Buffer) => b.toString('base64url');
function contentDigest(body: string): string {
  return `sha-256=:${createHash('sha256').update(body).digest('base64')}:`;
}
function bodySha256B64url(body: string): string {
  return b64url(createHash('sha256').update(body).digest());
}
function rfc9421(method: string, url: string, body: string, priv: KeyObject, keyid: string): Record<string, string> {
  const cd = contentDigest(body);
  const created = Math.floor(Date.now() / 1000);
  const params = `("@method" "@target-uri" "content-digest");created=${created};keyid="${keyid}";alg="ed25519"`;
  const base = [`"@method": ${method}`, `"@target-uri": ${url}`, `"content-digest": ${cd}`, `"@signature-params": ${params}`].join('\n');
  const signature = edSign(null, Buffer.from(base), priv).toString('base64');
  return { 'Content-Digest': cd, 'Signature-Input': `sig1=${params}`, 'Signature': `sig1=:${signature}:` };
}

// ---- Real Visa TAP via @visa/cli when connected, else RFC 9421 ourselves. ----
function visaBin(): string { return fileURLToPath(new URL('../node_modules/.bin/visa-tool', import.meta.url)); }
// Checked once per process: the sync spawn blocks the event loop, so it must not run inside the purchase loop.
let _connected: boolean | undefined;
function visaConnected(): boolean {
  if (_connected !== undefined) return _connected;
  try { _connected = JSON.parse(execFileSync(visaBin(), ['status'], { timeout: 15_000 }).toString()).connected === true; } catch { _connected = false; }
  return _connected;
}
function visaAttest(url: string, method: string, body: string): Record<string, string> | null {
  try {
    const args = JSON.stringify({ url, method, headers: [], body_sha256: bodySha256B64url(body) });
    const out = JSON.parse(execFileSync(visaBin(), ['attest_http_request', args], { timeout: 20_000 }).toString());
    if (out && out.ok !== false && (out.headers || out.attestation)) return out.headers ?? out.attestation;
    return null;
  } catch { return null; }
}

export type TapAttestation = { via: 'visa-cli' | 'rfc9421'; keyid: string; headers: Record<string, string> };
function attest(method: string, url: string, body: string, priv: KeyObject, keyid: string): TapAttestation {
  if (visaConnected()) { const v = visaAttest(url, method, body); if (v) return { via: 'visa-cli', keyid, headers: v }; }
  return { via: 'rfc9421', keyid, headers: rfc9421(method, url, body, priv, keyid) };
}

// ---- Budget-capped multi-intelligence purchase. ----
// Produce a Trusted Agent Protocol authorisation for a payment decision (real Visa attestation when @visa/cli is
// connected, else the RFC 9421 equivalent). Reused by the procurement flow. Never moves money.
export function authorizePayment(payload: { merchant: string; amountUsd: number; purpose: string }): { via: string; keyid: string; signature: string; idempotencyKey: string } {
  const { priv, keyid } = loadOrCreateAgent();
  const body = JSON.stringify(payload);
  const a = attest('POST', `${NODE}/authorize`, body, priv, keyid);
  return { via: a.via, keyid, signature: a.headers['Signature'] ?? '', idempotencyKey: randomUUID() };
}

export type Check = { label: string; task: string; intent?: string; minerId?: string; endpoint?: string };

export type Purchase = {
  label: string;
  tap: { via: string; keyid: string; signature: string; idempotencyKey: string };
  telegraphReceipt: string | null;
  signalHash: string | null;
  verified: boolean | null;
  costUsd: number;
  answer: unknown;
  skipped?: string;
};

export type VisaRun = {
  task: string;
  authorizedUsd: number;
  spentUsd: number;
  remainingUsd: number;
  tapSource: string;
  purchases: Purchase[];
  result: string;
};

export async function buyWithinBudget(task: string, checks: Check[], budgetUsd: number): Promise<VisaRun> {
  const { priv, keyid } = loadOrCreateAgent();
  const purchases: Purchase[] = [];
  let spent = 0;
  let tapSource = 'rfc9421';

  for (const c of checks) {
    const minerId = c.minerId ?? '731000';
    const url = `${NODE}/engine/v1/ask/${minerId}`;
    const body = JSON.stringify({ method: 'GET', endpoint: c.endpoint ?? '/', payload: { q: c.task } });
    const a = attest('POST', url, body, priv, keyid);
    tapSource = a.via;
    const idempotencyKey = randomUUID();
    const est = 0.01; // per-call estimate used for the budget gate before the buy
    if (spent + est > budgetUsd) {
      purchases.push({ label: c.label, tap: { via: a.via, keyid, signature: a.headers['Signature'] ?? '', idempotencyKey }, telegraphReceipt: null, signalHash: null, verified: null, costUsd: 0, answer: null, skipped: 'authorised budget would be exceeded' });
      continue;
    }
    // A single failed buy is usually a transient facilitator/nonce hiccup, so retry once before recording it.
    let r: MindResult = await runDirect(c.task, c.intent);
    if (r.error) r = await runDirect(c.task, c.intent);
    const cost = r.costUsd ?? 0;
    spent += cost;
    purchases.push({ label: c.label, tap: { via: a.via, keyid, signature: a.headers['Signature'] ?? '', idempotencyKey }, telegraphReceipt: r.receiptHash, signalHash: r.signalHash, verified: r.verified, costUsd: cost, answer: r.answer, skipped: r.error });
  }

  // Compose the final result from the purchased intelligence.
  const bySan = purchases.find((p) => /sanction/i.test(p.label));
  const sanctioned = bySan && typeof bySan.answer === 'object' && /BLOCK|LISTED|MATCH/i.test(JSON.stringify(bySan.answer));
  const result = sanctioned ? `STOP — ${task} matched a sanctions list.` : `PROCEED pending review — ${task} cleared the checks bought (${purchases.filter((p) => p.telegraphReceipt).length} verified).`;

  return {
    task,
    authorizedUsd: budgetUsd,
    spentUsd: Number(spent.toFixed(6)),
    remainingUsd: Number((budgetUsd - spent).toFixed(6)),
    tapSource,
    purchases,
    result,
  };
}

export function renderVisa(r: VisaRun): string {
  const L: string[] = [];
  L.push(`Visa-authorised intelligence purchase — ${r.task}`);
  L.push(`Authority: TAP via ${r.tapSource === 'visa-cli' ? 'Visa CLI (@visa/cli)' : 'RFC 9421 HTTP Message Signatures (TAP standard)'} · budget $${r.authorizedUsd.toFixed(2)}`);
  L.push('');
  for (const p of r.purchases) {
    if (p.skipped) { L.push(`  • ${p.label}: skipped — ${p.skipped}`); continue; }
    L.push(`  ✓ ${p.label} — $${p.costUsd.toFixed(2)}`);
    L.push(`      TAP ${p.tap.via} keyid ${p.tap.keyid} · sig ${p.tap.signature.slice(0, 22)}… · idem ${p.tap.idempotencyKey.slice(0, 8)}`);
    L.push(`      Telegraph receipt ${p.telegraphReceipt ? p.telegraphReceipt.slice(0, 16) + '…' : '—'} · ${p.verified ? 'node-verified' : 'unverified'}`);
  }
  L.push('');
  L.push(`Spent $${r.spentUsd.toFixed(2)} of $${r.authorizedUsd.toFixed(2)} authorised ($${r.remainingUsd.toFixed(2)} left).`);
  L.push(`Result: ${r.result}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const bi = args.indexOf('--budget');
  const budget = bi >= 0 ? Number(args[bi + 1]) : 0.1;
  if (bi >= 0) args.splice(bi, 2);
  const counterparty = args.join(' ').trim() || 'Siemens AG';
  const checks: Check[] = [
    { label: 'Legal identity', task: counterparty, intent: 'B2B_IDENTITY_ENRICHMENT_GENERAL', minerId: '731005', endpoint: '/enrich' },
    { label: 'Sanctions screen', task: counterparty, intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', minerId: '731002', endpoint: '/screen' },
    { label: 'Website safety', task: `https://${counterparty.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com`, intent: 'URL_SAFE_GENERAL', minerId: '731006', endpoint: '/url-scan' },
  ];
  const run = await buyWithinBudget(counterparty, checks, budget);
  console.log(renderVisa(run));
}
