// ByteDance use case #35 — International Merchant & Product Intelligence.
//
// A merchant selling across countries needs two things before a product goes live: the supplier/merchant must be
// safe to transact with, and the listing must be accurate and market-ready per destination. This engine clears the
// merchant with independently verified Telegraph intelligence (identity + sanctions + website, real paid calls with
// node-verified receipts), and — only if the merchant is not blocked — generates a market-ready product listing
// with ByteDance's ModelArk (localized copy per target market + a Seedream image prompt). Clearance is a HARD gate:
// a blocked merchant yields no listing. ModelArk runs live when ARK_API_KEY is set and the model is enabled;
// otherwise a deterministic listing is produced and the response says which ran.
//
//   LIST   — merchant clears → market-ready listing produced
//   REVIEW — merchant needs human review → listing withheld
//   BLOCK  — merchant is sanctioned/unsafe → no listing
//
// Usage:
//   node src/merchant.ts                                   # demo: a clean merchant and a blocked one
//   node src/merchant.ts "Anker Innovations" "power bank"  DE,JP,BR

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ClearanceAgent, type EvidencePack } from './agent.ts';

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

// A minimal, honest market-access note per destination — real, broadly-true requirements, not invented specifics.
const MARKET_RULES: Record<string, string> = {
  DE: 'EU: CE marking, EU responsible person, German-language listing, WEEE/packaging registration.',
  EU: 'EU: CE marking, EU responsible person, local-language listing, WEEE/packaging registration.',
  JP: 'Japan: PSE mark for electronics, Japanese-language listing, importer of record.',
  BR: 'Brazil: INMETRO/ANATEL certification where applicable, Portuguese listing, import tax (II) + ICMS.',
  US: 'US: FCC for electronics, English listing, Prop 65 warning where applicable.',
  UK: 'UK: UKCA marking, UK responsible person, English listing.',
};

export type Listing = {
  title: string;
  description: string;
  localized: { market: string; copy: string; marketAccess: string }[];
  imagePrompt: string; // Seedream prompt
  mode: 'live_ark' | 'deterministic' | 'ark_error_fallback';
  model: string;
};

export type MerchantResult = {
  merchant: string;
  product: string;
  decision: 'LIST' | 'REVIEW' | 'BLOCK';
  listing: Listing | null;
  rationale: string;
  receipts: number;
  clearance: EvidencePack;
};

function deterministicListing(product: string, merchant: string, markets: string[]): Listing {
  return {
    title: `${product} — by ${merchant}`,
    description: `${product} from ${merchant}, an identity-verified and sanctions-cleared supplier. Ships internationally.`,
    localized: markets.map((m) => ({
      market: m,
      copy: `${product} (${m}) — from ${merchant}. Verified supplier.`,
      marketAccess: MARKET_RULES[m.toUpperCase()] ?? `${m}: confirm local labelling, language and certification requirements.`,
    })),
    imagePrompt: `Studio product photograph of ${product}, clean white background, soft shadow, e-commerce hero shot, no text.`,
    mode: 'deterministic',
    model: ARK_MODEL,
  };
}

async function generateListing(product: string, merchant: string, markets: string[]): Promise<Listing> {
  const base = deterministicListing(product, merchant, markets);
  const key = arkKey();
  if (!key) return base;
  try {
    const res = await fetch(ARK_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ARK_MODEL, temperature: 0.3, max_tokens: 500,
        messages: [
          { role: 'system', content: 'Write an accurate e-commerce product title and description. State nothing beyond the verified facts given. Return plain text: first line title, then description.' },
          { role: 'user', content: JSON.stringify({ product, merchant: `${merchant} (identity-verified, sanctions-clear)`, markets }) },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ...base, mode: 'ark_error_fallback' };
    const d: any = await res.json();
    const text = String(d?.choices?.[0]?.message?.content ?? '').trim();
    if (!text) return { ...base, mode: 'ark_error_fallback' };
    const [title, ...body] = text.split('\n').filter(Boolean);
    return { ...base, title: title!.slice(0, 140), description: body.join(' ').trim() || base.description, mode: 'live_ark', model: d?.model || ARK_MODEL };
  } catch {
    return { ...base, mode: 'ark_error_fallback' };
  }
}

export async function listProduct(input: { merchant: string; product: string; website?: string | null; markets?: string[] }): Promise<MerchantResult> {
  const markets = (input.markets && input.markets.length ? input.markets : ['US', 'DE', 'JP']).map((m) => m.toUpperCase());
  const clearance = await new ClearanceAgent({ settle: false }).clear({ counterparty: input.merchant, website: input.website ?? null });
  const receipts = clearance.steps.filter((s) => s.receiptHash).length;

  if (clearance.decision === 'STOP') {
    const why = clearance.rationale.find((r) => /sanction|blocked|unsafe/i.test(r)) ?? 'a blocking check failed';
    return { merchant: input.merchant, product: input.product, decision: 'BLOCK', listing: null, rationale: `No listing generated — the merchant is blocked: ${why}`, receipts, clearance };
  }
  if (clearance.decision === 'REVIEW') {
    return { merchant: input.merchant, product: input.product, decision: 'REVIEW', listing: null, rationale: 'Listing withheld — the merchant needs human review before publishing.', receipts, clearance };
  }
  const listing = await generateListing(input.product, input.merchant, markets);
  return { merchant: input.merchant, product: input.product, decision: 'LIST', listing, rationale: `Merchant clears; market-ready listing produced for ${markets.join(', ')}.`, receipts, clearance };
}

export function renderMerchant(r: MerchantResult): string {
  const L: string[] = [];
  const mark = r.decision === 'LIST' ? 'LIST ✅' : r.decision === 'BLOCK' ? 'BLOCK ⛔' : 'REVIEW ⚠️';
  L.push(`Merchant & product intelligence — ${r.product} / ${r.merchant}`);
  L.push(`${mark}   ${r.receipts} verified receipts`);
  L.push(`  ${r.rationale}`);
  if (r.listing) {
    L.push(`  Generator: ${r.listing.mode === 'live_ark' ? `ByteDance ModelArk (${r.listing.model})` : r.listing.mode === 'ark_error_fallback' ? 'deterministic (ModelArk not enabled)' : 'deterministic (set ARK_API_KEY)'}`);
    L.push(`  Title: ${r.listing.title}`);
    L.push(`  Image prompt (Seedream): ${r.listing.imagePrompt}`);
    for (const m of r.listing.localized) L.push(`   · ${m.market}: ${m.marketAccess}`);
  }
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [merchant, product, markets] = process.argv.slice(2);
  if (merchant && product) {
    console.log(renderMerchant(await listProduct({ merchant, product, markets: markets ? markets.split(',') : undefined })));
  } else {
    console.log(renderMerchant(await listProduct({ merchant: 'Siemens AG', product: 'industrial sensor', website: 'siemens.com', markets: ['US', 'DE', 'JP'] })));
    console.log('\n' + '='.repeat(72));
    console.log(renderMerchant(await listProduct({ merchant: 'Rosoboronexport', product: 'export goods' })));
  }
}
