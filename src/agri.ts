// Mission 06 — Resources & Agriculture. A go/no-go for a weather-sensitive field or resource operation.
//
// Buys a location-specific weather forecast through Telegraph (a real paid call with a signed attestation + node
// receipt), reads the forecast low, and — if a supplier/counterparty is given — clears it (sanctions + identity).
// Returns PROCEED / RESCHEDULE / HOLD: a frost (or forecast-breach) risk reschedules the operation, a blocked
// counterparty holds it, otherwise it proceeds. One genuine Telegraph purchase (weather), a meaningful decision.
//
// Usage:
//   node src/agri.ts "spray the orchard" Calgary 0
//   node src/agri.ts "pay the produce supplier" Honolulu 0 "Dole Food Company"

import { runDirect } from './direct.ts';
import { ClearanceAgent, type Decision } from './agent.ts';

type Weather = { tempC: number | null; precipMm: number | null; risk: number | null; breach: boolean | null; signal: string | null; receipt: string | null; sha256: string | null };

function readWeather(answer: unknown, signal: string | null, receipt: string | null): Weather {
  let canon: any = null;
  try {
    const a: any = answer;
    const raw = a?.attestation?.canonical;
    canon = raw ? JSON.parse(raw) : (typeof a === 'object' ? a : null);
  } catch { canon = null; }
  const sha = (answer as any)?.attestation?.sha256 ?? null;
  return {
    tempC: typeof canon?.temp_c === 'number' ? canon.temp_c : null,
    precipMm: typeof canon?.precip_mm === 'number' ? canon.precip_mm : null,
    risk: typeof canon?.risk === 'number' ? canon.risk : null,
    breach: typeof canon?.breach === 'boolean' ? canon.breach : null,
    signal, receipt, sha256: sha,
  };
}

export type AgriDecision = {
  operation: string;
  location: string;
  frostThresholdC: number;
  weather: Weather;
  supplier: string | null;
  supplierDecision: Decision | null;
  decision: 'PROCEED' | 'RESCHEDULE' | 'HOLD';
  rationale: string;
};

export async function assessOperation(input: { operation: string; location: string; frostThresholdC?: number; supplier?: string | null; website?: string | null }): Promise<AgriDecision> {
  const frostThresholdC = input.frostThresholdC ?? 0;
  const wx = await runDirect(`What is the weather forecast for ${input.location}?`);
  const weather = readWeather(wx.answer, wx.signalHash, wx.receiptHash);

  let supplierDecision: Decision | null = null;
  if (input.supplier) supplierDecision = (await new ClearanceAgent({ settle: false }).clear({ counterparty: input.supplier, website: input.website ?? null })).decision;

  let decision: AgriDecision['decision'];
  let rationale: string;
  if (supplierDecision === 'STOP') {
    decision = 'HOLD';
    rationale = `Counterparty "${input.supplier}" is blocked by the verified checks — hold the operation and payment.`;
  } else if (weather.breach === true || (weather.tempC != null && weather.tempC <= frostThresholdC)) {
    decision = 'RESCHEDULE';
    rationale = `Forecast low ${weather.tempC ?? '?'}°C at/below the ${frostThresholdC}°C threshold${weather.breach ? ' (forecast flags a breach)' : ''} — reschedule to avoid frost/weather loss.`;
  } else if (supplierDecision === 'REVIEW') {
    decision = 'HOLD';
    rationale = `Weather is within limits, but the counterparty needs human review before proceeding.`;
  } else {
    decision = 'PROCEED';
    rationale = `Forecast low ${weather.tempC ?? '?'}°C is above the ${frostThresholdC}°C threshold${input.supplier ? ' and the counterparty clears' : ''} — proceed.`;
  }
  return { operation: input.operation, location: input.location, frostThresholdC, weather, supplier: input.supplier ?? null, supplierDecision, decision, rationale };
}

export function renderAgri(a: AgriDecision): string {
  const mark = a.decision === 'PROCEED' ? 'PROCEED ✅' : a.decision === 'HOLD' ? 'HOLD ⛔' : 'RESCHEDULE ⚠️';
  const L = [`Resource & agriculture operation — ${a.operation} @ ${a.location}`, `${mark}`, `  ${a.rationale}`];
  L.push(`  forecast: ${a.weather.tempC ?? '?'}°C, precip ${a.weather.precipMm ?? '?'}mm, risk ${a.weather.risk ?? '?'}`);
  if (a.weather.signal) L.push(`  weather signal: ${a.weather.signal.slice(0, 20)}… (re-check on the node)`);
  if (a.supplier) L.push(`  supplier ${a.supplier}: ${a.supplierDecision}`);
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [operation, location, thr, supplier] = process.argv.slice(2);
  if (operation && location) {
    console.log(renderAgri(await assessOperation({ operation, location, frostThresholdC: thr ? Number(thr) : 0, supplier: supplier ?? null })));
  } else {
    console.log(renderAgri(await assessOperation({ operation: 'spray the orchard', location: 'Calgary', frostThresholdC: 0 })));
    console.log('\n' + '='.repeat(60));
    console.log(renderAgri(await assessOperation({ operation: 'pay the produce supplier', location: 'Honolulu', frostThresholdC: 0, supplier: 'Rosoboronexport' })));
  }
}
