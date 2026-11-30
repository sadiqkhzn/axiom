// Continuous Enterprise Intelligence (Tencent use case #02): an ongoing watch over a business's suppliers
// and counterparties. Each cycle re-investigates every name through Axiom's clearance agent (legal identity +
// sanctions + website safety, real paid Telegraph calls with a node-verified receipt and signal hash per
// check), compares the decision against the last cycle, and raises an alert only when something MATERIAL
// changes: a counterparty newly carries risk, its standing worsens, or it clears. State is persisted between
// runs so change is detected across cycles. It reuses the exact clearance engine — nothing new to trust.
//
// Usage:
//   node src/monitor.ts                         # one cycle over a default supplier watch
//   node src/monitor.ts "Siemens AG" "Acme Ltd" # one cycle over the named counterparties
//   (run it again, e.g. on a cron, to detect change — only changes raise alerts)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClearanceAgent, type Decision, type EvidencePack } from './agent.ts';
import { screenControl, type ScreenControl } from './screen_control.ts';

export type WatchItem = { counterparty: string; website?: string };
type Standing = { decision: Decision; at: string };
export type WatchState = Record<string, Standing>;

const RANK: Record<Decision, number> = { GO: 0, REVIEW: 1, STOP: 2 };

export type Alert = {
  counterparty: string;
  decision: Decision;
  previous: Decision | null;
  kind: 'new-risk' | 'worsened' | 'cleared' | 'control-fail';
  headline: string;
  receipts: string[];
};

export type CycleReport = {
  ranAt: string;
  watch: number;
  results: { counterparty: string; decision: Decision; was: Decision | null; receipts: number }[];
  alerts: Alert[];
  control: ScreenControl;
};

// Pick the line of the clearance rationale that best explains the risk, for the alert headline. A sanctions
// or list hit is the material driver, so it is preferred over a softer identity/website note.
function riskReason(pack: EvidencePack): string {
  const lines = pack.rationale;
  return (
    lines.find((r) => /sanction|sdn|\bblock|listed|cmic|match|restrict/i.test(r)) ??
    lines.find((r) => /identit|website|lei|confirm|review|flag|unavailable/i.test(r)) ??
    lines[0] ??
    ''
  );
}

export class ContinuousIntelligence {
  private readonly agent: ClearanceAgent;

  constructor(opts?: { settle?: boolean; agent?: ClearanceAgent }) {
    // A monitor reads and alerts; it does not move money, so settlement is off by default.
    this.agent = opts?.agent ?? new ClearanceAgent({ settle: opts?.settle ?? false });
  }

  async cycle(watch: WatchItem[], prev: WatchState): Promise<{ report: CycleReport; state: WatchState }> {
    const state: WatchState = { ...prev };
    const results: CycleReport['results'] = [];
    const alerts: Alert[] = [];
    const ranAt = new Date().toISOString();

    // Before trusting any result, confirm the sanctions screen itself is working: it must catch a known SDN and
    // clear a known-clean control. If it fails, the whole run is unreliable — escalate and trust no CLEAR.
    const control = await screenControl();
    if (!control.reliable) {
      alerts.push({ counterparty: 'SANCTIONS SCREEN', decision: 'STOP', previous: null, kind: 'control-fail', headline: control.note, receipts: [] });
    }

    for (const item of watch) {
      const pack: EvidencePack = await this.agent.clear({ counterparty: item.counterparty, website: item.website ?? null });
      const now = pack.decision;
      const was = prev[item.counterparty]?.decision ?? null;
      const receipts = pack.steps.map((s) => s.receiptHash).filter((h): h is string => !!h);
      results.push({ counterparty: item.counterparty, decision: now, was, receipts: receipts.length });
      state[item.counterparty] = { decision: now, at: ranAt };

      const raise = (kind: Alert['kind'], headline: string) =>
        alerts.push({ counterparty: item.counterparty, decision: now, previous: was, kind, headline, receipts });

      if (was === null) {
        // First time seen: only worth an alert if it enters carrying risk.
        if (now !== 'GO') raise('new-risk', `${item.counterparty} enters the watch at ${now} — ${riskReason(pack)}`);
      } else if (RANK[now] > RANK[was]) {
        raise(was === 'GO' ? 'new-risk' : 'worsened', `${item.counterparty} moved ${was} → ${now} — ${riskReason(pack)}`);
      } else if (RANK[now] < RANK[was]) {
        raise('cleared', `${item.counterparty} improved ${was} → ${now}`);
      }
      // Unchanged standing (including unchanged risk) raises no new alert — it is still shown in results.
    }

    return { report: { ranAt, watch: watch.length, results, alerts, control }, state };
  }
}

export function renderCycle(r: CycleReport): string {
  const L: string[] = [];
  L.push(`Continuous enterprise intelligence — ${r.watch} counterparties watched · cycle ${r.ranAt}`);
  L.push(`  Sanctions screen control: ${r.control.reliable ? `verified ✅ (catches ${r.control.positive.name}, clears ${r.control.negative.name})` : `UNRELIABLE ⛔ — ${r.control.note}`}`);
  for (const x of r.results) {
    const mark = x.decision === 'GO' ? '✓' : x.decision === 'STOP' ? '⛔' : '⚠️';
    const moved = x.was && x.was !== x.decision ? ` (was ${x.was})` : '';
    L.push(`  ${mark} ${x.counterparty}: ${x.decision}${moved} · ${x.receipts} node-verified receipts`);
  }
  if (r.alerts.length === 0) {
    L.push('  No material change this cycle — nothing to escalate.');
  } else {
    L.push('', `ALERTS (${r.alerts.length}) — escalate to a human:`);
    for (const a of r.alerts) L.push(`  • [${a.kind}] ${a.headline}`);
  }
  return L.join('\n');
}

// State persistence + CLI. State lives beside the repo so a scheduled run detects change across cycles.
const STATE_FILE = fileURLToPath(new URL('../.watch-state.json', import.meta.url));
function loadState(): WatchState {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as WatchState; } catch { return {}; }
}
function saveState(s: WatchState): void {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const watch: WatchItem[] = names.length
    ? names.map((counterparty) => ({ counterparty }))
    : [
        { counterparty: 'Siemens AG', website: 'siemens.com' },
        { counterparty: 'Hangzhou Hikvision Digital Technology' },
        { counterparty: 'Rosoboronexport' },
      ];
  const prev = loadState();
  const { report, state } = await new ContinuousIntelligence().cycle(watch, prev);
  saveState(state);
  console.log(renderCycle(report));
}
