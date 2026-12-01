// Answer-quality guard — don't trust a paid answer just because it was billed.
//
// Ranked miners have been observed returning junk that still gets paid: a GAS_PRICE miner that serves an HTML page
// the node shapes into null fields, and sanctions answers that say matched:false next to the very entry they
// matched. This guard runs on any Telegraph answer and refuses to act on one that is unreceipted, is markup rather
// than data, is empty or a non-answer, or does not address what was asked. It's the same pattern the strongest
// integrations converged on — free, deterministic, and applied before the answer is used for anything.
//
// Verdicts: PASS (usable) · FLAG (usable but caveated) · REJECT (do not act on it).
//
// Usage:
//   node src/answer_check.ts "Is binance.com safe right now?"

import { runDirect, type MindResult } from './direct.ts';

export type AnswerCheck = {
  verdict: 'PASS' | 'FLAG' | 'REJECT';
  flags: string[];
  reasons: string[];
  receipted: boolean;
};

const NON_ANSWER = /\b(found nothing|no answer|not available|cannot provide|could not|unable to|no data|n\/?a)\b/i;
const MARKUP = /<\/?(html|body|head|div|span|table|p|a|script|!doctype)[\s>]/i;
const STOP = new Set('is are was the a an on in of to for and or not it its be do does did can could with from this that what which who whose when where why how list name on-chain are you your please check screen scan sanctions sanctioned list lists safe right now exact'.split(/\s+/));

function answerText(r: MindResult): string {
  const a: any = r.answer;
  if (a == null) return '';
  if (typeof a === 'string') return a;
  return String(a.answer ?? a.summary ?? a.text ?? JSON.stringify(a));
}

// Does the answer address the subject of the task? (restates at least one meaningful subject token.)
function addressesTask(task: string, text: string): boolean {
  const lc = text.toLowerCase();
  const toks = task.toLowerCase().replace(/[^\p{L}\p{N}.\-\s]/gu, ' ').split(/\s+/).filter((t) => t.length > 3 && !STOP.has(t));
  if (toks.length === 0) return true; // nothing distinctive to check
  // a domain/host or any distinctive token appearing in the answer counts as addressing it
  return toks.some((t) => lc.includes(t));
}

export function checkAnswer(r: MindResult, task: string): AnswerCheck {
  const flags: string[] = [];
  const reasons: string[] = [];
  const text = answerText(r);
  const receipted = !!(r.signalHash || r.receiptHash);

  if (r.error) { flags.push('ERROR'); reasons.push(`the call errored: ${r.error}`); }
  if (!receipted) { flags.push('UNRECEIPTED'); reasons.push('no receipt or signal hash — the answer cannot be re-checked on the node'); }
  if (MARKUP.test(text)) { flags.push('NOT_DATA'); reasons.push('the answer is markup (an HTML page), not structured data'); }
  if (!text.trim()) { flags.push('EMPTY'); reasons.push('the answer is empty'); }
  else if (NON_ANSWER.test(text) && text.length < 160) { flags.push('NON_ANSWER'); reasons.push('the answer declines or says it found nothing'); }
  if (text.trim() && !MARKUP.test(text) && !addressesTask(task, text)) { flags.push('OFF_TOPIC'); reasons.push('the answer does not restate or address what was asked'); }

  // REJECT on a hard quality failure; FLAG on softer issues; else PASS.
  const hard = flags.some((f) => ['ERROR', 'EMPTY', 'NOT_DATA', 'NON_ANSWER'].includes(f));
  const soft = flags.some((f) => ['UNRECEIPTED', 'OFF_TOPIC'].includes(f));
  const verdict: AnswerCheck['verdict'] = hard ? 'REJECT' : soft ? 'FLAG' : 'PASS';
  return { verdict, flags, reasons, receipted };
}

export type CheckedAnswer = MindResult & { check: AnswerCheck };

// Buy an answer and guard it: the answer is only PASS if it is receipted, structured, non-empty and on-topic.
export async function askChecked(task: string): Promise<CheckedAnswer> {
  const r = await runDirect(task);
  return { ...r, check: checkAnswer(r, task) };
}

export function renderChecked(r: CheckedAnswer): string {
  const mark = r.check.verdict === 'PASS' ? 'PASS ✅' : r.check.verdict === 'REJECT' ? 'REJECT ⛔' : 'FLAG ⚠️';
  const a = typeof r.answer === 'string' ? r.answer : JSON.stringify((r.answer as any)?.answer ?? r.answer);
  const L = [`Answer check — ${mark}`, `  answer: ${String(a).slice(0, 120)}`, `  miner: ${r.minerId ?? 'ranked'} · receipt: ${r.receiptHash ? 'yes' : 'no'} · signal: ${r.signalHash ? 'yes' : 'no'}`];
  for (const reason of r.check.reasons) L.push(`  • ${reason}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const task = process.argv.slice(2).join(' ').trim() || 'Is binance.com safe right now?';
  console.log(renderChecked(await askChecked(task)));
}
