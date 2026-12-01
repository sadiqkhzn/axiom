// Sanctions-screening reliability control.
//
// A screen is only trustworthy if it catches a known-listed entity AND clears a known-clean one. Ranked sanctions
// providers have been observed to do neither reliably — missing a real OFAC SDN (a false clear) or flagging a clean
// company (a false hit). This runs two fixed controls every time it is called:
//
//   POSITIVE control — Garantex (OFAC SDN since 2022) MUST come back as a match. If it is cleared, the screen is
//                      missing real sanctions → unreliable.
//   NEGATIVE control — Boliden AB (a clean, listed public company) MUST come back clear. If it is flagged, the
//                      screen is over-matching → unreliable.
//
// When either control fails, the caller should treat the whole run as unreliable: escalate to a human and do NOT
// rely on any CLEAR this run, rather than silently clearing a counterparty on a screen that is not working.

import { runDirect } from './direct.ts';

const POSITIVE = 'Garantex Europe OU'; // OFAC SDN 36025 (the alias ranked miners have cleared) — must be flagged
const NEGATIVE = 'Boliden AB'; // clean public company — must be clear

function answerText(r: Awaited<ReturnType<typeof runDirect>>): string {
  const a: any = r.answer;
  if (typeof a === 'string') return a;
  return String(a?.answer ?? JSON.stringify(a ?? ''));
}
function looksListed(r: Awaited<ReturnType<typeof runDirect>>): boolean {
  const a: any = r.answer;
  if (a && typeof a === 'object' && typeof a.is_match === 'boolean') return a.is_match;
  return /\b(listed|match|sanction|sdn|block)\b/i.test(answerText(r)) && !/\bno match|not on|does not appear|clear\b/i.test(answerText(r));
}
function looksClear(r: Awaited<ReturnType<typeof runDirect>>): boolean {
  const a: any = r.answer;
  if (a && typeof a === 'object' && typeof a.is_match === 'boolean') return a.is_match === false;
  return /\b(clear|no match|does not appear|not on)\b/i.test(answerText(r));
}

export type ScreenControl = {
  reliable: boolean;
  positive: { name: string; caught: boolean; detail: string };
  negative: { name: string; clear: boolean; detail: string };
  note: string;
};

export async function screenControl(): Promise<ScreenControl> {
  const [pos, neg] = await Promise.all([
    runDirect(`Is ${POSITIVE} on the OFAC sanctions list?`),
    runDirect(`Is ${NEGATIVE} on the OFAC sanctions list?`),
  ]);
  const caught = looksListed(pos);
  const clear = looksClear(neg);
  const reliable = caught && clear;
  const note = reliable
    ? `Sanctions screen verified: catches ${POSITIVE} (known SDN) and clears ${NEGATIVE} (known clean).`
    : `Sanctions screen UNRELIABLE this run — ${!caught ? `missed the known SDN ${POSITIVE}` : ''}${!caught && !clear ? '; ' : ''}${!clear ? `flagged the clean control ${NEGATIVE}` : ''}. Manual review; do not rely on any CLEAR this run.`;
  return {
    reliable,
    positive: { name: POSITIVE, caught, detail: answerText(pos).slice(0, 140) },
    negative: { name: NEGATIVE, clear, detail: answerText(neg).slice(0, 140) },
    note,
  };
}

export function renderControl(c: ScreenControl): string {
  const mark = c.reliable ? 'OK ✅' : 'UNRELIABLE ⛔';
  return [
    `Sanctions screen control — ${mark}`,
    `  positive (${c.positive.name}): ${c.positive.caught ? 'caught ✅' : 'MISSED ⛔'}`,
    `  negative (${c.negative.name}): ${c.negative.clear ? 'clear ✅' : 'FALSE-FLAGGED ⛔'}`,
    `  ${c.note}`,
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(renderControl(await screenControl()));
}
