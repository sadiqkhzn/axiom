// Multilingual counterparty screening (Tencent #32 multilingual business intelligence; strengthens every clearance).
//
// A sanctions screen that only matches Latin script will FALSELY CLEAR a sanctioned entity submitted in its native
// script — e.g. "Рособоронэкспорт" (Rosoboronexport in Russian) comes back clear. That is a real compliance hole:
// an adversary just types the name in Cyrillic. This layer romanizes a non-Latin name to its Latin form first, then
// screens BOTH the original and the romanized candidate and keeps the more restrictive result — so a sanctioned
// entity is caught in Cyrillic, Arabic or (best-effort) CJK, not only in English.
//
// Romanization is deterministic (script transliteration tables), not a translation service — no key, offline.
//
// Usage:
//   node src/multilingual.ts "Рособоронэкспорт"
//   node src/multilingual.ts                      # demo: the same sanctioned entities in several scripts

import { ClearanceAgent, type Decision, type EvidencePack } from './agent.ts';

// Russian Cyrillic → Latin (BGN/PCGN-leaning, tuned so common sanctioned names land on their listed spelling).
const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};
// Arabic → Latin (common consonants/long vowels; approximate, enough for fuzzy name matching).
const ARABIC: Record<string, string> = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh',
  ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h',
  و: 'w', ي: 'y', ء: '', ة: 'a', ى: 'a', 'آ': 'a', أ: 'a', إ: 'i', ؤ: 'w', ئ: 'y',
};

export type Script = 'latin' | 'cyrillic' | 'arabic' | 'cjk' | 'other';

export function detectScript(s: string): Script {
  if (/[Ѐ-ӿ]/.test(s)) return 'cyrillic';
  if (/[؀-ۿ]/.test(s)) return 'arabic';
  if (/[一-鿿぀-ヿ가-힯]/.test(s)) return 'cjk';
  if (/[^\u0000-ɏ]/.test(s)) return 'other';
  return 'latin';
}

// Romanize a non-Latin name to a Latin candidate. Returns null when the script is Latin (nothing to do) or CJK
// (character transliteration ≠ the entity's English name, so we don't fabricate one — handled honestly as a gap).
export function romanize(name: string): string | null {
  const script = detectScript(name);
  const table = script === 'cyrillic' ? CYRILLIC : script === 'arabic' ? ARABIC : null;
  if (!table) return null;
  const out = [...name.toLowerCase()].map((ch) => (ch in table ? table[ch] : /[a-z0-9\s'.,&-]/i.test(ch) ? ch : ' ')).join('');
  const cleaned = out.replace(/\s+/g, ' ').trim();
  return cleaned && cleaned !== name.toLowerCase() ? cleaned : null;
}

export type MultilingualScreen = {
  input: string;
  script: Script;
  romanized: string | null;
  decision: Decision;
  caughtVia: 'original' | 'romanized' | null; // which form produced the restrictive decision
  packs: { form: string; decision: Decision }[];
  note: string;
};

const RANK: Record<Decision, number> = { GO: 0, REVIEW: 1, STOP: 2 };

export async function screenMultilingual(name: string): Promise<MultilingualScreen> {
  const script = detectScript(name);
  const romanized = romanize(name);
  const agent = new ClearanceAgent({ settle: false });

  // Russian "кс" romanizes to "ks" but many listed spellings use "x" (Garante-x, Roso...e-x-port). Screen that
  // variant too, so a name that only differs by this transliteration choice still lands on its listed form.
  const variant = romanized && /ks/.test(romanized) ? romanized.replace(/ks/g, 'x') : null;
  const forms: string[] = [...new Set([name, ...(romanized ? [romanized] : []), ...(variant ? [variant] : [])])];
  const results = await Promise.all(forms.map(async (form) => ({ form, pack: await agent.clear({ counterparty: form }) as EvidencePack })));

  // Keep the most restrictive decision across the forms — a hit in any form is a hit.
  let best = results[0]!;
  for (const r of results) if (RANK[r.pack.decision] > RANK[best.pack.decision]) best = r;

  const caughtVia = best.pack.decision === 'GO' ? null : best.form === name ? 'original' : 'romanized';
  const note =
    script === 'cjk'
      ? 'CJK name: character transliteration does not yield an entity’s English name; screened as-is (resolve via the entity’s registered Latin name / LEI for full coverage).'
      : romanized
        ? `Romanized "${name}" → "${romanized}" and screened both; kept the more restrictive result.`
        : 'Latin input; screened directly.';

  return { input: name, script, romanized, decision: best.pack.decision, caughtVia, packs: results.map((r) => ({ form: r.form, decision: r.pack.decision })), note };
}

export function renderMultilingual(m: MultilingualScreen): string {
  const mark = m.decision === 'GO' ? 'CLEAR ✅' : m.decision === 'STOP' ? 'BLOCK ⛔' : 'REVIEW ⚠️';
  const L = [`Multilingual screen — "${m.input}" [${m.script}]`, `  ${mark}${m.caughtVia ? ` (caught via ${m.caughtVia} form)` : ''}`];
  if (m.romanized) L.push(`  romanized: "${m.romanized}"`);
  L.push(`  forms screened: ${m.packs.map((p) => `${p.form}=${p.decision}`).join(' · ')}`);
  L.push(`  ${m.note}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = process.argv.slice(2).join(' ').trim();
  const names = arg ? [arg] : ['Рособоронэкспорт', 'Гарантекс', 'روسوبورونإكسبورت', 'Siemens AG'];
  for (const n of names) {
    console.log('\n' + '='.repeat(60));
    console.log(renderMultilingual(await screenMultilingual(n)));
  }
}
