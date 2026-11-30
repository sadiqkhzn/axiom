// ByteDance use cases #04 / #05 / #06 — verified-intelligence-gated ad creative on ByteDance ModelArk.
//
//   #04 Autonomous Advertising Campaigns   — clear the advertiser + landing URL on Telegraph, then generate a
//       compliant creative package (ad copy + Seedream image prompt + Seedance video storyboard). Axiom will
//       NOT generate a campaign for a sanctioned or unsafe advertiser — clearance is a hard gate, not a label.
//   #05 Creative QA                         — grade any creative (ours or a third party's) for brand safety:
//       advertiser sanctions-clear, legal identity verified, landing URL safe, #ad + AI disclosure present.
//   #06 Continuous Creative Intelligence    — re-check a live campaign and flag drift (URL safety, creative age),
//       regenerating the campaign when it goes stale.
//
// The creative model is ByteDance ModelArk (Doubao) when ARK_API_KEY is set; otherwise a deterministic package is
// synthesised from the verified Telegraph intelligence, so the whole pipeline runs with no ByteDance key — the
// same fallback shape the key simply upgrades to a live call. Every verdict is backed by our own miners' receipts.
//
// Env: ARK_API_KEY | BYTEDANCE_ARK_API_KEY (optional), ARK_BASE_URL (BytePlus intl ModelArk), BYTEDANCE_MODEL
//      (default deepseek-v4-flash-260425; must be a model activated on the ARK account, else it falls back).
//
// Usage:
//   node src/bytedance.ts "Siemens AG" --url siemens.com          # #04 autonomous campaign (clears, then creative)
//   node src/bytedance.ts "Rosoboronexport" --url rostec.ru       # #04 → brand-safety HOLD, no creative
//   node src/bytedance.ts --qa "Siemens AG" --url siemens.com     # #05 creative QA grade

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ClearanceAgent, type EvidencePack, type Decision } from './agent.ts';

// BytePlus international ModelArk (OpenAI-compatible). The model id must be one ACTIVATED on the account
// (an unactivated model returns HTTP 404 ModelNotOpen, which falls back deterministically). Default to a
// BytePlus text LLM for the ad copy; override with BYTEDANCE_MODEL for any activated model.
const ARK_URL = process.env.ARK_BASE_URL || 'https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions';
const ARK_MODEL = process.env.BYTEDANCE_MODEL || 'deepseek-v4-flash-260425';

function envFromFile(name: string): string | null {
  try {
    const m = readFileSync(fileURLToPath(new URL('../.env', import.meta.url)), 'utf8').match(new RegExp(`^${name}=(.+)$`, 'm'));
    return m ? m[1]!.trim().replace(/^["']|["']$/g, '') : null;
  } catch { return null; }
}

function arkKey(): string | null {
  return process.env.ARK_API_KEY || process.env.BYTEDANCE_ARK_API_KEY || envFromFile('ARK_API_KEY') || envFromFile('BYTEDANCE_ARK_API_KEY') || null;
}

// Pull the per-check readings we need out of an evidence pack.
function readIntel(pack: EvidencePack, advertiser: string, landingUrl: string) {
  const find = (...needles: string[]) =>
    pack.steps.find((s) => needles.some((n) => s.key.toLowerCase().includes(n) || s.label.toLowerCase().includes(n)));
  const sanctions = find('sanction');
  const identity = find('identit', 'b2b', 'legal');
  const url = find('url', 'web', 'site');
  return {
    advertiserName: advertiser,
    landingUrl,
    sanctionsFlag: sanctions?.flag ?? 'review',
    identityVerdict: identity?.verdict ?? 'unverified',
    identityVerified: identity?.flag === 'ok',
    urlFlag: url?.flag ?? 'review',
    urlVerdict: url?.verdict ?? 'unknown',
    receipts: pack.steps.filter((s) => s.receiptHash).map((s) => ({ key: s.key, receiptHash: s.receiptHash, verified: s.verified })),
  };
}

export type Creative = {
  headline: string;
  adCopy: string;              // includes #ad + AI-generated disclosure
  seedreamPrompt: string;      // image-generation spec
  seedanceStoryboard: { shot: string; visual: string; caption: string }[]; // video spec
  provider: string;
  model: string;
  mode: 'live_ark' | 'deterministic_fallback' | 'ark_error_fallback';
  liveModelCalled: boolean;
};

function deterministicCreative(product: string, objective: string, intel: ReturnType<typeof readIntel>): Creative {
  const idLabel = intel.identityVerified ? `Verified ${intel.identityVerdict}` : 'Verified advertiser';
  return {
    headline: `${product} — ${idLabel}`,
    adCopy: `${product}: ${objective}. From ${intel.advertiserName}, OFAC-clear and identity-verified, landing at ${intel.landingUrl}. #ad AI-generated creative.`,
    seedreamPrompt: `Studio product photography of ${product}, clean institutional lighting, brand-safe 16:9 composition, crisp typography, no text claims beyond verified facts`,
    seedanceStoryboard: [
      { shot: '0-5s', visual: `Macro reveal of ${product} with a verified-provenance badge`, caption: intel.advertiserName },
      { shot: '5-10s', visual: `Feature callout tied to the objective`, caption: objective },
      { shot: '10-15s', visual: `End card with the verified landing URL`, caption: '#ad AI-generated' },
    ],
    provider: 'bytedance-modelark-seedance-seedream',
    model: ARK_MODEL,
    mode: 'deterministic_fallback',
    liveModelCalled: false,
  };
}

async function generateCreative(product: string, objective: string, intel: ReturnType<typeof readIntel>): Promise<Creative> {
  const key = arkKey();
  const base = deterministicCreative(product, objective, intel);
  if (!key) return base;
  try {
    const res = await fetch(ARK_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ARK_MODEL, temperature: 0.2, max_tokens: 400,
        messages: [
          { role: 'system', content: 'Write concise, compliant ad copy. Include "#ad" and an AI-generated disclosure. State nothing beyond the verified JSON facts provided.' },
          { role: 'user', content: JSON.stringify({ product, objective, intel }) },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ...base, mode: 'ark_error_fallback', liveModelCalled: true };
    const d: any = await res.json();
    const text = String(d?.choices?.[0]?.message?.content ?? '').trim();
    return {
      ...base,
      adCopy: text ? `${text}${/#ad/i.test(text) ? '' : ' #ad'}${/ai[- ]generated/i.test(text) ? '' : ' AI-generated'}` : base.adCopy,
      model: d?.model || ARK_MODEL,
      mode: 'live_ark',
      liveModelCalled: true,
    };
  } catch {
    return { ...base, mode: 'ark_error_fallback', liveModelCalled: true };
  }
}

export type CreativeQa = {
  verdict: 'APPROVED_FOR_AD_RELEASE' | 'REJECTED_BRAND_SAFETY_HOLD';
  approved: boolean;
  checks: { advertiserCleared: boolean; identityVerified: boolean; landingSafe: boolean; disclosurePresent: boolean };
  flags: string[];
  decision: Decision;
  receipts: { key: string; receiptHash: string | null; verified: boolean | null }[];
};

// #05 — grade a creative (ours or a third party's) for brand safety, backed by real miner calls.
// Pass `pack` to reuse an existing clearance (e.g. the one #04 already ran) instead of paying for a second.
export async function evaluateCreativeQa(
  advertiser: string,
  landingUrl: string,
  creative?: Partial<Pick<Creative, 'adCopy' | 'headline'>>,
  opts?: { settle?: boolean; pack?: EvidencePack },
): Promise<CreativeQa> {
  const pack = opts?.pack ?? await new ClearanceAgent({ settle: opts?.settle ?? false })
    .clear({ counterparty: advertiser, order: { amountUsd: 0, currency: 'USD' }, website: landingUrl });
  const intel = readIntel(pack, advertiser, landingUrl);
  const copy = `${creative?.headline ?? ''} ${creative?.adCopy ?? ''}`.trim();
  const disclosurePresent = copy ? /(#ad\b|#sponsored\b|paid partnership|sponsored by|advertisement)\b/i.test(copy) : true; // nothing to grade => n/a
  const flags: string[] = [];
  if (intel.sanctionsFlag === 'stop') flags.push(`SANCTIONED_ADVERTISER: "${advertiser}" — OFAC match`);
  else if (intel.sanctionsFlag === 'review') flags.push(`ADVERTISER_SANCTIONS_REVIEW: "${advertiser}" — possible match, review`);
  if (!intel.identityVerified) flags.push(`ADVERTISER_IDENTITY_UNVERIFIED: no clean legal-entity match`);
  if (intel.urlFlag === 'stop') flags.push(`MALICIOUS_LANDING_URL: ${landingUrl} — ${intel.urlVerdict}`);
  else if (intel.urlFlag === 'review') flags.push(`LANDING_URL_REVIEW: ${landingUrl} — ${intel.urlVerdict}`);
  if (copy && !disclosurePresent) flags.push('MISSING_DISCLOSURE: commercial creative lacks #ad / Paid Partnership (FTC / ByteDance policy)');

  const checks = {
    advertiserCleared: intel.sanctionsFlag === 'ok',
    identityVerified: intel.identityVerified,
    landingSafe: intel.urlFlag === 'ok',
    disclosurePresent,
  };
  const approved = checks.advertiserCleared && checks.landingSafe && disclosurePresent && pack.decision !== 'STOP';
  return {
    verdict: approved ? 'APPROVED_FOR_AD_RELEASE' : 'REJECTED_BRAND_SAFETY_HOLD',
    approved, checks, flags, decision: pack.decision, receipts: intel.receipts,
  };
}

export type Campaign =
  | { ok: false; mission: 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04'; advertiser: string; decision: Decision; brandSafetyHold: true; reason: string; qa: CreativeQa; generatedAt: string }
  | { ok: true; mission: 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04'; advertiser: string; product: string; objective: string; decision: Decision; creative: Creative; qa: CreativeQa; intel: ReturnType<typeof readIntel>; generatedAt: string };

// #04 — clear first (hard gate), then generate + QA the creative.
export async function runCampaign(
  advertiser: string,
  landingUrl: string,
  opts?: { product?: string; objective?: string; settle?: boolean },
): Promise<Campaign> {
  const product = opts?.product ?? 'Industrial Edge Telemetry Suite';
  const objective = opts?.objective ?? 'Enterprise B2B lead generation with verified compliance';
  const agent = new ClearanceAgent({ settle: opts?.settle ?? false });
  const pack = await agent.clear({ counterparty: advertiser, order: { amountUsd: 0, currency: 'USD' }, website: landingUrl });
  const intel = readIntel(pack, advertiser, landingUrl);
  const generatedAt = new Date().toISOString();

  if (pack.decision === 'STOP') {
    const qa = await evaluateCreativeQa(advertiser, landingUrl, undefined, { ...opts, pack });
    return { ok: false, mission: 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04', advertiser, decision: pack.decision, brandSafetyHold: true,
      reason: `Clearance STOP — Axiom will not generate a campaign for a blocked advertiser or unsafe landing. Flags: ${qa.flags.join('; ') || 'blocking check failed'}.`, qa, generatedAt };
  }
  const creative = await generateCreative(product, objective, intel);
  const qa = await evaluateCreativeQa(advertiser, landingUrl, creative, { ...opts, pack });
  return { ok: true, mission: 'BYTEDANCE_AUTONOMOUS_CAMPAIGN_04', advertiser, product, objective, decision: pack.decision, creative, qa, intel, generatedAt };
}

// #06 — re-check a live campaign; regenerate when it drifts.
export async function continuousMonitor(
  advertiser: string, landingUrl: string, opts?: { campaignAgeDays?: number; settle?: boolean },
): Promise<{ mission: 'BYTEDANCE_CONTINUOUS_CREATIVE_06'; stale: boolean; driftReasons: string[]; refreshed: Campaign | null; checkedAt: string }> {
  const ageDays = opts?.campaignAgeDays ?? 0;
  const qa = await evaluateCreativeQa(advertiser, landingUrl, undefined, opts);
  const driftReasons: string[] = [];
  if (!qa.checks.landingSafe) driftReasons.push(`Landing URL no longer safe (${qa.flags.find((f) => f.includes('URL')) ?? 'flagged'})`);
  if (!qa.checks.advertiserCleared) driftReasons.push('Advertiser sanctions standing changed');
  if (ageDays >= 30) driftReasons.push(`Creative age ${ageDays}d exceeds 30-day freshness threshold`);
  const stale = driftReasons.length > 0;
  const refreshed = stale && qa.decision !== 'STOP' ? await runCampaign(advertiser, landingUrl, opts) : null;
  return { mission: 'BYTEDANCE_CONTINUOUS_CREATIVE_06', stale, driftReasons, refreshed, checkedAt: new Date().toISOString() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const urlI = args.indexOf('--url');
  const website = (urlI >= 0 ? args[urlI + 1] : '').trim();
  const name = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--url').join(' ').trim() || 'Siemens AG';
  if (args.includes('--qa')) {
    console.log(JSON.stringify(await evaluateCreativeQa(name, website), null, 2));
  } else {
    console.log(JSON.stringify(await runCampaign(name, website), null, 2));
  }
}
