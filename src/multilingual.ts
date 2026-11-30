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

// Greek → Latin and Hebrew → Latin (approximate, for name matching).
const GREEK: Record<string, string> = {
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n',
  ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
};
const HEBREW: Record<string, string> = {
  א: 'a', ב: 'b', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'ch', ט: 't', י: 'y', כ: 'k', ך: 'k', ל: 'l',
  מ: 'm', ם: 'm', נ: 'n', ן: 'n', ס: 's', ע: 'a', פ: 'p', ף: 'f', צ: 'ts', ץ: 'ts', ק: 'k', ר: 'r', ש: 'sh', ת: 't',
};

// Known-entity map: a native-script name → its canonical listed (English) name. For CJK especially, character
// transliteration does NOT yield the entity's English name, so a curated map is how a Chinese/Japanese/Korean name
// resolves to what the sanctions lists actually carry. Covers entities this hackathon's screens have dealt with.
const ENTITY_MAP: Record<string, string> = {
  杭州海康威视: 'Hangzhou Hikvision', 杭州海康威视数字技术: 'Hangzhou Hikvision Digital Technology', 海康威视: 'Hikvision',
  华为: 'Huawei', 华为技术: 'Huawei Technologies', 中兴: 'ZTE', 中芯国际: 'SMIC',
  // Russian majors in Cyrillic (romanization is close, but the map pins the exact listed spelling):
  лукойл: 'Lukoil', роснефть: 'Rosneft', совкомфлот: 'Sovcomflot', газпром: 'Gazprom', сбербанк: 'Sberbank',
  рособоронэкспорт: 'Rosoboronexport', гарантекс: 'Garantex', вэб: 'VEB',
};

export type Script = 'latin' | 'cyrillic' | 'arabic' | 'cjk' | 'greek' | 'hebrew' | 'other';

export function detectScript(s: string): Script {
  if (/[Ѐ-ӿ]/.test(s)) return 'cyrillic';
  if (/[؀-ۿ]/.test(s)) return 'arabic';
  if (/[Ͱ-Ͽ]/.test(s)) return 'greek';
  if (/[֐-׿]/.test(s)) return 'hebrew';
  if (/[一-鿿぀-ヿ가-힯]/.test(s)) return 'cjk';
  if (/[^\u0000-ɏ]/.test(s)) return 'other';
  return 'latin';
}

// Resolve a native-script name to its canonical listed English name via the curated map (exact or contained match).
export function translateEntity(name: string): string | null {
  const key = name.toLowerCase().replace(/[\s.,'"-]+/g, '');
  let best: { english: string; len: number } | null = null;
  for (const [native, english] of Object.entries(ENTITY_MAP)) {
    const nk = native.toLowerCase().replace(/[\s.,'"-]+/g, '');
    // Match when the input IS or CONTAINS a known entity name; prefer the longest (most specific) such key.
    if ((key === nk || key.includes(nk)) && (!best || nk.length > best.len)) best = { english, len: nk.length };
  }
  return best?.english ?? null;
}

// Romanize a non-Latin name to a Latin candidate. Returns null when the script is Latin (nothing to do) or CJK
// (character transliteration ≠ the entity's English name, so we don't fabricate one — handled honestly as a gap).
export function romanize(name: string): string | null {
  const script = detectScript(name);
  const table = script === 'cyrillic' ? CYRILLIC : script === 'arabic' ? ARABIC : script === 'greek' ? GREEK : script === 'hebrew' ? HEBREW : null;
  if (!table) return null;
  const out = [...name.toLowerCase()].map((ch) => (ch in table ? table[ch] : /[a-z0-9\s'.,&-]/i.test(ch) ? ch : ' ')).join('');
  const cleaned = out.replace(/\s+/g, ' ').trim();
  return cleaned && cleaned !== name.toLowerCase() ? cleaned : null;
}

// The single best Latin form to screen a (possibly non-Latin) name against the lists: a curated entity translation
// wins, else the ks→x romanization variant, else the plain romanization, else the name unchanged. Returns the name
// itself for Latin input. Lets any caller make one screen language-safe without the full multi-form flow.
export function bestScreeningName(name: string): string {
  const translated = translateEntity(name);
  if (translated) return translated;
  const r = romanize(name);
  if (!r) return name;
  return /ks/.test(r) ? r.replace(/ks/g, 'x') : r;
}

export type MultilingualScreen = {
  input: string;
  script: Script;
  romanized: string | null;
  decision: Decision;
  caughtVia: 'original' | 'romanized' | 'translated' | null; // which form produced the restrictive decision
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
  // Curated entity translation — the reliable path for CJK (and a high-confidence pin for others).
  const translated = translateEntity(name);
  const forms: string[] = [...new Set([name, ...(romanized ? [romanized] : []), ...(variant ? [variant] : []), ...(translated ? [translated] : [])])];
  const results = await Promise.all(forms.map(async (form) => ({ form, pack: await agent.clear({ counterparty: form }) as EvidencePack })));

  // Keep the most restrictive decision across the forms — a hit in any form is a hit.
  let best = results[0]!;
  for (const r of results) if (RANK[r.pack.decision] > RANK[best.pack.decision]) best = r;

  const caughtVia = best.pack.decision === 'GO' ? null : best.form === name ? 'original' : best.form === translated ? 'translated' : 'romanized';
  const note = translated
    ? `Resolved "${name}" → "${translated}" (known entity) and screened every form; kept the more restrictive result.`
    : romanized
      ? `Romanized "${name}" → "${romanized}" and screened every form; kept the more restrictive result.`
      : script === 'cjk'
        ? 'CJK name with no entity-map match: character transliteration does not yield an entity’s English name; screened as-is — resolve via the registered Latin name / LEI for full coverage.'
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
  const names = arg ? [arg] : ['Рособоронэкспорт', 'Гарантекс', 'Лукойл', '杭州海康威视数字技术', '华为技术', 'Siemens AG'];
  for (const n of names) {
    console.log('\n' + '='.repeat(60));
    console.log(renderMultilingual(await screenMultilingual(n)));
  }
}
